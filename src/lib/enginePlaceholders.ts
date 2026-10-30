import type { ExecutionTarget } from './bpmnModdle';
import type { Ext, ExtObject } from './extFormat';
import { graphTarget } from './graphTarget';
import type { RichGraph, RichGraphElement } from './richGraphSchema';

/**
 * Placeholders for the settings an engine needs before it deploys a diagram: the app fills each
 * EMPTY required field of a Camunda 7 or 8 diagram with a value that deploys, and marks it so the
 * user can see and replace it. Nothing that already has a value is touched, and plain BPMN is
 * never touched.
 *
 * The values are engine data (`ext`, plus the gateway and timer fields the graph owns), so the
 * model never sees or writes them (see extMerge). The marker is an extension property on the
 * owner, `bpmnStudio.placeholder`, whose value lists what was filled (tokens, below). The property
 * is valid in both engines and travels through `ext`, so it survives export, import and snapshots.
 *
 * Tokens: `implementation`, `script`, `timer`, `message:<rootId>`, `error:<rootId>`,
 * `escalation:<rootId>`, `signal:<rootId>`, `key:<rootId>` (C8 correlation key), `default:<flowId>`
 * and `condition:<flowId>` (on the gateway), `executable` and `historyTimeToLive` (on the process).
 * A token counts only while the value it stands for is still the placeholder: once the user
 * replaces it, the token is dead and `placeholderItems` no longer reports it.
 */

export const MARKER = 'bpmnStudio.placeholder';

/** The values written, per target. */
export const PLACEHOLDER = {
  c7: { expression: '${true}', script: '${true}', scriptFormat: 'juel', condition: '${false}', historyTimeToLive: '180' },
  c8: {
    jobType: 'placeholder',
    script: '=true',
    scriptResult: 'placeholderResult',
    condition: '=false',
    correlationKey: '="placeholder"',
  },
  timer: 'PT1M',
} as const;

type Json = ExtObject[string];
type Props = Record<string, Json>;
type Root = ExtObject & { id?: string; name?: string };
type Engine = 'c7' | 'c8';

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const isEmptyValue = (value: unknown): boolean => value === undefined || value === null || value === '';

const MARKER_TYPE = { c7: 'camunda:Properties', c8: 'zeebe:Properties' } as const;
const MARKER_ITEM = { c7: ['values', 'camunda:Property'], c8: ['properties', 'zeebe:Property'] } as const;

// ---- marker ---------------------------------------------------------------------------------

function tokensOf(ext: Ext | undefined, target: ExecutionTarget): string[] {
  if (target === 'none') return [];
  const [listKey] = MARKER_ITEM[target];
  for (const holder of ext?.extensions ?? []) {
    if (holder.$type !== MARKER_TYPE[target]) continue;
    for (const item of (holder[listKey] as ExtObject[] | undefined) ?? []) {
      if (item.name === MARKER && typeof item.value === 'string') return item.value.split(';').filter(Boolean);
    }
  }
  return [];
}

function normalizeExt(ext: Ext): Ext | undefined {
  const out: Ext = { ...ext };
  if (out.extensions && out.extensions.length === 0) delete out.extensions;
  if (out.props && Object.keys(out.props).length === 0) delete out.props;
  if (out.attrs && Object.keys(out.attrs).length === 0) delete out.attrs;
  if (out.nested && Object.keys(out.nested).length === 0) delete out.nested;
  return Object.keys(out).length === 0 ? undefined : out;
}

// Writes the token list into `ext` (creating or dropping the property); returns the new ext.
function withTokens(ext: Ext | undefined, target: Engine, tokens: string[]): Ext | undefined {
  const [listKey, itemType] = MARKER_ITEM[target];
  const unique = [...new Set(tokens)];
  const rest = (ext?.extensions ?? []).map((holder) => {
    if (holder.$type !== MARKER_TYPE[target]) return holder;
    const kept = ((holder[listKey] as ExtObject[] | undefined) ?? []).filter((item) => item.name !== MARKER);
    return { ...holder, [listKey]: kept };
  });
  // A holder that only carried the marker leaves with it.
  const cleaned = rest.filter(
    (holder) => holder.$type !== MARKER_TYPE[target] || ((holder[listKey] as unknown[] | undefined) ?? []).length > 0,
  );
  if (unique.length === 0) return normalizeExt({ ...ext, extensions: cleaned });
  const marker = { $type: itemType, name: MARKER, value: unique.join(';') };
  const holderIndex = cleaned.findIndex((holder) => holder.$type === MARKER_TYPE[target]);
  if (holderIndex >= 0) {
    const holder = cleaned[holderIndex];
    cleaned[holderIndex] = { ...holder, [listKey]: [...((holder[listKey] as ExtObject[] | undefined) ?? []), marker] };
  } else {
    cleaned.push({ $type: MARKER_TYPE[target], [listKey]: [marker] });
  }
  return { ...ext, extensions: cleaned };
}

// ---- small ext accessors --------------------------------------------------------------------

const propOf = (ext: Ext | undefined, name: string): unknown => ext?.props?.[name];

function setProp(ext: Ext | undefined, name: string, value: Json | undefined): Ext | undefined {
  const props: Props = { ...ext?.props };
  if (value === undefined) delete props[name];
  else props[name] = value;
  return normalizeExt({ ...ext, props });
}

const extensionOf = (ext: Ext | undefined, type: string): ExtObject | undefined =>
  ext?.extensions?.find((entry) => entry.$type === type);

const setExtension = (ext: Ext | undefined, entry: ExtObject): Ext => ({
  ...ext,
  extensions: [...(ext?.extensions ?? []).filter((e) => e.$type !== entry.$type), entry],
});

const dropExtension = (ext: Ext | undefined, type: string): Ext | undefined =>
  normalizeExt({ ...ext, extensions: (ext?.extensions ?? []).filter((e) => e.$type !== type) });

const EVENT_DEFINITION = 'eventDefinitions[0]';

const nestedProp = (ext: Ext | undefined, name: string): unknown => ext?.nested?.[EVENT_DEFINITION]?.props?.[name];

function setNestedProp(ext: Ext | undefined, name: string, value: Json | undefined): Ext | undefined {
  const body = ext?.nested?.[EVENT_DEFINITION] ?? {};
  const props: Props = { ...body.props };
  if (value === undefined) delete props[name];
  else props[name] = value;
  const { props: _old, ...others } = body;
  void _old;
  const nextBody = Object.keys(props).length > 0 ? { ...others, props } : others;
  const { [EVENT_DEFINITION]: _gone, ...siblings } = ext?.nested ?? {};
  void _gone;
  const nested = Object.keys(nextBody).length > 0 ? { ...siblings, [EVENT_DEFINITION]: nextBody } : siblings;
  return normalizeExt({ ...ext, nested });
}

const refId = (value: unknown): string | undefined => {
  const ref = record(value)?.$ref;
  return typeof ref === 'string' ? ref : undefined;
};

// ---- roots (messages, errors, escalations, signals) -----------------------------------------

const ROOT_TYPE = {
  message: 'bpmn:Message',
  error: 'bpmn:Error',
  escalation: 'bpmn:Escalation',
  signal: 'bpmn:Signal',
} as const;
const REF_PROP = { message: 'messageRef', error: 'errorRef', escalation: 'escalationRef', signal: 'signalRef' } as const;
type RootKind = keyof typeof ROOT_TYPE;

const slug = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'placeholder';

const rootsOf = (graph: RichGraph): Root[] => (graph.definitions?.roots ?? []) as Root[];

const ownRootId = (kind: RootKind, elementId: string): string => `${ROOT_TYPE[kind].replace('bpmn:', '')}_${elementId}`;

function usedIds(graph: RichGraph): Set<string> {
  const ids = new Set<string>([graph.process.id]);
  for (const element of graph.elements) ids.add(element.id);
  for (const flow of graph.flows) ids.add(flow.id);
  for (const pool of graph.pools ?? []) ids.add(pool.id);
  for (const lane of graph.lanes ?? []) ids.add(lane.id);
  for (const root of rootsOf(graph)) if (root.id) ids.add(root.id);
  return ids;
}

// ---- which owner needs what -----------------------------------------------------------------

const IMPLEMENTATION_TYPES = new Set(['bpmn:ServiceTask', 'bpmn:SendTask', 'bpmn:BusinessRuleTask']);
const GATEWAY_TYPES = new Set(['bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway']);
const ROOT_EVENTS: Record<string, RootKind | undefined> = {
  message: 'message',
  error: 'error',
  escalation: 'escalation',
  signal: 'signal',
};
const THROWING = new Set(['bpmn:IntermediateThrowEvent', 'bpmn:EndEvent']);

const C7_IMPLEMENTATION_PROPS = [
  'camunda:class',
  'camunda:expression',
  'camunda:delegateExpression',
  'camunda:type',
  'camunda:topic',
  'camunda:decisionRef',
];
const C7_EVENT_IMPLEMENTATION_PROPS = [
  'camunda:class',
  'camunda:expression',
  'camunda:delegateExpression',
  'camunda:type',
];

type Work = { graph: RichGraph; target: Engine; ids: Set<string>; filled: boolean };

const elementIndex = (graph: RichGraph, id: string): number => graph.elements.findIndex((element) => element.id === id);
const current = (work: Work, id: string): RichGraphElement => work.graph.elements[elementIndex(work.graph, id)];

function patchElement(work: Work, id: string, patch: (element: RichGraphElement) => RichGraphElement): void {
  const i = elementIndex(work.graph, id);
  if (i < 0) return;
  work.graph.elements[i] = patch(work.graph.elements[i]);
  work.filled = true;
}

function addTokens(work: Work, id: string, tokens: string[]): void {
  patchElement(work, id, (element) => ({
    ...element,
    ext: withTokens(element.ext, work.target, [...tokensOf(element.ext, work.target), ...tokens]),
  }));
}

function fillImplementation(work: Work, element: RichGraphElement): void {
  const { ext } = element;
  if (work.target === 'c7') {
    const has =
      C7_IMPLEMENTATION_PROPS.some((name) => !isEmptyValue(propOf(ext, name))) ||
      extensionOf(ext, 'camunda:Connector') !== undefined;
    if (has) return;
    patchElement(work, element.id, (e) => ({ ...e, ext: setProp(e.ext, 'camunda:expression', PLACEHOLDER.c7.expression) }));
  } else {
    if (extensionOf(ext, 'zeebe:TaskDefinition') || extensionOf(ext, 'zeebe:CalledDecision')) return;
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, { $type: 'zeebe:TaskDefinition', type: PLACEHOLDER.c8.jobType }),
    }));
  }
  addTokens(work, element.id, ['implementation']);
}

function fillScript(work: Work, element: RichGraphElement): void {
  const { ext } = element;
  if (work.target === 'c7') {
    if (!isEmptyValue(propOf(ext, 'script')) || !isEmptyValue(propOf(ext, 'camunda:resource'))) return;
    const format = propOf(ext, 'scriptFormat');
    const known = typeof format === 'string' && format !== '';
    // JUEL is the one script language every Camunda 7 engine has; another declared format keeps its own `true`.
    const body = !known || format === 'juel' ? PLACEHOLDER.c7.script : 'true';
    patchElement(work, element.id, (e) => {
      const withFormat = known ? e.ext : setProp(e.ext, 'scriptFormat', PLACEHOLDER.c7.scriptFormat);
      return { ...e, ext: setProp(withFormat, 'script', body) };
    });
  } else {
    if (extensionOf(ext, 'zeebe:Script') || extensionOf(ext, 'zeebe:TaskDefinition')) return;
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, {
        $type: 'zeebe:Script',
        expression: PLACEHOLDER.c8.script,
        resultVariable: PLACEHOLDER.c8.scriptResult,
      }),
    }));
  }
  addTokens(work, element.id, ['script']);
}

function fillTimer(work: Work, element: RichGraphElement): void {
  if (element.timer) return;
  patchElement(work, element.id, (e) => ({ ...e, timer: { type: 'duration', value: PLACEHOLDER.timer } }));
  addTokens(work, element.id, ['timer']);
}

function fillGateway(work: Work, element: RichGraphElement): void {
  const outgoing = work.graph.flows.filter((flow) => flow.from === element.id && (flow.kind ?? 'sequence') === 'sequence');
  if (outgoing.length < 2) return;
  const bare = outgoing.filter((flow) => isEmptyValue(flow.condition) && flow.default !== true);
  if (bare.length === 0) return;
  const hasDefault = outgoing.some((flow) => flow.default === true);
  const condition = work.target === 'c7' ? PLACEHOLDER.c7.condition : PLACEHOLDER.c8.condition;
  // One unconditioned branch becomes the default (the last one, the usual "otherwise"); the rest never fire.
  const chosen = hasDefault ? undefined : bare[bare.length - 1];
  const tokens: string[] = [];
  for (const flow of bare) {
    const i = work.graph.flows.findIndex((f) => f.id === flow.id);
    if (flow === chosen) {
      work.graph.flows[i] = { ...flow, default: true };
      tokens.push(`default:${flow.id}`);
    } else {
      work.graph.flows[i] = { ...flow, condition };
      tokens.push(`condition:${flow.id}`);
    }
  }
  addTokens(work, element.id, tokens);
}

// The root an element's reference points at, created and referenced when the element has none.
// `filledRef` is true when this call wrote the reference.
function ensureRoot(
  work: Work,
  element: RichGraphElement,
  kind: RootKind,
  hostIsRef: boolean,
): { id: string; filledRef: boolean } | undefined {
  const refName = REF_PROP[kind];
  const existing = hostIsRef ? refId(propOf(element.ext, refName)) : refId(nestedProp(element.ext, refName));
  const roots = rootsOf(work.graph);
  if (existing !== undefined) return roots.some((root) => root.id === existing) ? { id: existing, filledRef: false } : undefined;
  const label = element.name.trim() || element.id;
  const type = ROOT_TYPE[kind];
  let root = roots.find((candidate) => candidate.$type === type && candidate.name === label);
  if (!root) {
    const base = ownRootId(kind, element.id);
    let id = base;
    for (let n = 2; work.ids.has(id); n += 1) id = `${base}_${n}`;
    work.ids.add(id);
    root = { $type: type, id, name: label };
    if (kind === 'error') root.errorCode = slug(label);
    if (kind === 'escalation') root.escalationCode = slug(label);
    work.graph.definitions = { ...work.graph.definitions, roots: [...roots, root] };
  }
  const id = root.id as string;
  patchElement(work, element.id, (e) => ({
    ...e,
    ext: hostIsRef ? setProp(e.ext, refName, { $ref: id }) : setNestedProp(e.ext, refName, { $ref: id }),
  }));
  return { id, filledRef: true };
}

function subscriptionOf(root: Root): ExtObject | undefined {
  const values = (record(root.extensionElements)?.values as ExtObject[] | undefined) ?? [];
  return values.find((value) => value.$type === 'zeebe:Subscription');
}

function ensureSubscription(work: Work, rootId: string): boolean {
  const roots = rootsOf(work.graph);
  const index = roots.findIndex((root) => root.id === rootId);
  if (index < 0) return false;
  const root = roots[index];
  const existing = subscriptionOf(root);
  if (existing && !isEmptyValue(existing.correlationKey)) return false;
  const values = ((record(root.extensionElements)?.values as ExtObject[] | undefined) ?? []).filter(
    (value) => value.$type !== 'zeebe:Subscription',
  );
  values.push({ $type: 'zeebe:Subscription', correlationKey: PLACEHOLDER.c8.correlationKey });
  const next = [...roots];
  next[index] = { ...root, extensionElements: { $type: 'bpmn:ExtensionElements', values } };
  work.graph.definitions = { ...work.graph.definitions, roots: next };
  return true;
}

// A message start event of an event subprocess subscribes like a catch event; one of the process does not.
const isInSubprocess = (graph: RichGraph, element: RichGraphElement): boolean =>
  element.subprocessId !== undefined && graph.elements.some((e) => e.id === element.subprocessId);

function fillRootReference(work: Work, element: RichGraphElement, kind: RootKind, hostIsRef: boolean): void {
  const root = ensureRoot(work, element, kind, hostIsRef);
  if (!root) return;
  const tokens: string[] = [];
  if (root.filledRef) tokens.push(`${kind}:${root.id}`);
  // A message a C8 engine subscribes to needs a correlation key; a process-level start event does not subscribe.
  const subscribes =
    kind === 'message' && work.target === 'c8' && !(element.type === 'bpmn:StartEvent' && !isInSubprocess(work.graph, element));
  if (subscribes && ensureSubscription(work, root.id)) tokens.push(`key:${root.id}`);
  if (tokens.length > 0) addTokens(work, element.id, tokens);
}

// A throwing message event is a job (C8) or an expression (C7): it needs an implementation like a service task.
function fillThrowingMessage(work: Work, element: RichGraphElement): void {
  if (work.target === 'c7') {
    if (C7_EVENT_IMPLEMENTATION_PROPS.some((name) => !isEmptyValue(nestedProp(element.ext, name)))) return;
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setNestedProp(e.ext, 'camunda:expression', PLACEHOLDER.c7.expression),
    }));
  } else {
    if (extensionOf(element.ext, 'zeebe:TaskDefinition')) return;
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, { $type: 'zeebe:TaskDefinition', type: PLACEHOLDER.c8.jobType }),
    }));
  }
  addTokens(work, element.id, ['implementation']);
}

// ---- process level --------------------------------------------------------------------------

type ProcessSlot = { get: () => Ext | undefined; set: (ext: Ext | undefined) => void };

// Where the data of each process of the graph sits: on `process` without pools, else on each pool.
function processSlots(graph: RichGraph): ProcessSlot[] {
  const pools = (graph.pools ?? []).filter((pool) => !pool.blackBox);
  if (pools.length === 0) {
    return [{ get: () => graph.process.ext, set: (ext) => void (graph.process = { ...graph.process, ext }) }];
  }
  return pools.map((pool) => ({ get: () => pool.processExt, set: (ext) => void (pool.processExt = ext) }));
}

function fillProcess(work: Work): void {
  for (const slot of processSlots(work.graph)) {
    const before = slot.get();
    let ext = before;
    const tokens = tokensOf(ext, work.target);
    if (propOf(ext, 'isExecutable') !== true) {
      ext = setProp(ext, 'isExecutable', true);
      tokens.push('executable');
    }
    if (work.target === 'c7' && isEmptyValue(propOf(ext, 'camunda:historyTimeToLive'))) {
      ext = setProp(ext, 'camunda:historyTimeToLive', PLACEHOLDER.c7.historyTimeToLive);
      tokens.push('historyTimeToLive');
    }
    const next = withTokens(ext, work.target, tokens);
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      slot.set(next);
      work.filled = true;
    }
  }
}

// ---- public API -----------------------------------------------------------------------------

export interface PlaceholderFill {
  /** The input itself when every required field already had a value. */
  graph: RichGraph;
  changed: boolean;
}

/** Fills every empty required engine field of a Camunda 7 or 8 diagram; a plain diagram is returned as it is. */
export function fillPlaceholders(source: RichGraph): PlaceholderFill {
  const target = graphTarget(source);
  if (target === 'none') return { graph: source, changed: false };
  const work: Work = { graph: structuredClone(source), target, ids: usedIds(source), filled: false };
  fillProcess(work);
  for (const { id } of source.elements) {
    const element = current(work, id);
    if (IMPLEMENTATION_TYPES.has(element.type)) fillImplementation(work, element);
    else if (element.type === 'bpmn:ScriptTask') fillScript(work, element);
    else if (GATEWAY_TYPES.has(element.type)) fillGateway(work, element);
    else if (element.type === 'bpmn:ReceiveTask') fillRootReference(work, element, 'message', true);
    const kind = element.eventDefinition ? ROOT_EVENTS[element.eventDefinition] : undefined;
    if (kind) {
      fillRootReference(work, current(work, id), kind, false);
      if (kind === 'message' && THROWING.has(element.type)) fillThrowingMessage(work, current(work, id));
    }
    if (element.eventDefinition === 'timer') fillTimer(work, current(work, id));
  }
  return work.filled ? { graph: work.graph, changed: true } : { graph: source, changed: false };
}

export interface PlaceholderItem {
  id: string;
  name: string;
  /** What is still a placeholder on it: `implementation`, `script`, `timer`, `message`, `error`, ... */
  kinds: string[];
}

function tokenActive(graph: RichGraph, target: Engine, element: RichGraphElement, token: string): boolean {
  const { ext } = element;
  const [kind, arg] = token.split(':');
  switch (kind) {
    case 'implementation':
      return target === 'c7'
        ? propOf(ext, 'camunda:expression') === PLACEHOLDER.c7.expression ||
            nestedProp(ext, 'camunda:expression') === PLACEHOLDER.c7.expression
        : extensionOf(ext, 'zeebe:TaskDefinition')?.type === PLACEHOLDER.c8.jobType;
    case 'script':
      return target === 'c7'
        ? propOf(ext, 'script') === PLACEHOLDER.c7.script || propOf(ext, 'script') === 'true'
        : extensionOf(ext, 'zeebe:Script')?.expression === PLACEHOLDER.c8.script;
    case 'timer':
      return element.timer?.value === PLACEHOLDER.timer;
    case 'default':
      return graph.flows.some((flow) => flow.id === arg && flow.default === true);
    case 'condition': {
      const condition = target === 'c7' ? PLACEHOLDER.c7.condition : PLACEHOLDER.c8.condition;
      return graph.flows.some((flow) => flow.id === arg && flow.condition === condition);
    }
    case 'key': {
      const root = rootsOf(graph).find((candidate) => candidate.id === arg);
      return root !== undefined && subscriptionOf(root)?.correlationKey === PLACEHOLDER.c8.correlationKey;
    }
    case 'message':
    case 'error':
    case 'escalation':
    case 'signal': {
      const ref = refId(
        element.type === 'bpmn:ReceiveTask' ? propOf(ext, REF_PROP[kind]) : nestedProp(ext, REF_PROP[kind]),
      );
      return ref !== undefined && ref === arg;
    }
    default:
      return false;
  }
}

/** Steps that still hold a placeholder, in diagram order. Process-level defaults are not steps and not listed. */
export function placeholderItems(graph: RichGraph): PlaceholderItem[] {
  const target = graphTarget(graph);
  if (target === 'none') return [];
  const items: PlaceholderItem[] = [];
  for (const element of graph.elements) {
    const kinds = tokensOf(element.ext, target)
      .filter((token) => tokenActive(graph, target, element, token))
      .map((token) => token.split(':')[0])
      .map((kind) => (kind === 'key' ? 'message' : kind));
    if (kinds.length > 0) {
      items.push({ id: element.id, name: element.name.trim() || element.id, kinds: [...new Set(kinds)] });
    }
  }
  return items;
}

// What an element's live tokens put there, taken out again, marker included.
function stripElement(work: Work, element: RichGraphElement): RichGraphElement {
  const { target } = work;
  const next: RichGraphElement = { ...element };
  for (const token of tokensOf(element.ext, target)) {
    if (!tokenActive(work.graph, target, element, token)) continue;
    const [kind, arg] = token.split(':');
    if (kind === 'implementation') {
      if (target === 'c7') {
        next.ext = setNestedProp(setProp(next.ext, 'camunda:expression', undefined), 'camunda:expression', undefined);
      } else next.ext = dropExtension(next.ext, 'zeebe:TaskDefinition');
    } else if (kind === 'script') {
      if (target === 'c7') next.ext = setProp(setProp(next.ext, 'script', undefined), 'scriptFormat', undefined);
      else next.ext = dropExtension(next.ext, 'zeebe:Script');
    } else if (kind === 'timer') {
      delete next.timer;
    } else if (kind === 'default' || kind === 'condition') {
      const i = work.graph.flows.findIndex((flow) => flow.id === arg);
      if (i >= 0) {
        const flow = { ...work.graph.flows[i] };
        if (kind === 'default') delete flow.default;
        else delete flow.condition;
        work.graph.flows[i] = flow;
      }
    } else if (kind === 'key') {
      const roots = rootsOf(work.graph);
      const i = roots.findIndex((root) => root.id === arg);
      if (i >= 0) {
        const values = ((record(roots[i].extensionElements)?.values as ExtObject[] | undefined) ?? []).filter(
          (value) => value.$type !== 'zeebe:Subscription',
        );
        const root = { ...roots[i] };
        if (values.length > 0) root.extensionElements = { $type: 'bpmn:ExtensionElements', values };
        else delete root.extensionElements;
        work.graph.definitions = { ...work.graph.definitions, roots: roots.map((r, n) => (n === i ? root : r)) };
      }
    } else if (kind in REF_PROP) {
      const prop = REF_PROP[kind as RootKind];
      next.ext =
        element.type === 'bpmn:ReceiveTask' ? setProp(next.ext, prop, undefined) : setNestedProp(next.ext, prop, undefined);
    }
  }
  next.ext = withTokens(next.ext, target, []);
  if (next.ext === undefined) delete next.ext;
  return next;
}

/** The graph as it was before `fillPlaceholders`: every value still marked as a placeholder removed, the marker too. */
export function stripPlaceholders(source: RichGraph): RichGraph {
  const target = graphTarget(source);
  if (target === 'none') return source;
  const work: Work = { graph: structuredClone(source), target, ids: new Set(), filled: false };
  const before = JSON.stringify(source);
  work.graph.elements = source.elements.map((element) => stripElement(work, element));

  // Roots the app created for an element, that nothing refers to any more, go too.
  const referenced = new Set<string>();
  for (const element of work.graph.elements) {
    for (const prop of Object.values(REF_PROP)) {
      const id = refId(propOf(element.ext, prop)) ?? refId(nestedProp(element.ext, prop));
      if (id) referenced.add(id);
    }
  }
  const created = (id: string | undefined) =>
    id !== undefined &&
    source.elements.some((element) => (Object.keys(ROOT_TYPE) as RootKind[]).some((kind) => id.startsWith(ownRootId(kind, element.id))));
  const definitions = work.graph.definitions;
  if (definitions?.roots) {
    const roots = definitions.roots.filter((root) => !(created(root.id as string | undefined) && !referenced.has(root.id as string)));
    const { roots: _dropped, ...others } = definitions;
    void _dropped;
    const next = roots.length > 0 ? { ...others, roots } : others;
    if (Object.keys(next).length > 0) work.graph.definitions = next;
    else delete work.graph.definitions;
  }

  for (const slot of processSlots(work.graph)) {
    let ext = slot.get();
    const tokens = tokensOf(ext, target);
    if (tokens.includes('executable')) ext = setProp(ext, 'isExecutable', undefined);
    if (tokens.includes('historyTimeToLive') && propOf(ext, 'camunda:historyTimeToLive') === PLACEHOLDER.c7.historyTimeToLive) {
      ext = setProp(ext, 'camunda:historyTimeToLive', undefined);
    }
    slot.set(withTokens(ext, target, []));
  }
  if (!work.graph.process.ext) delete work.graph.process.ext;
  for (const pool of work.graph.pools ?? []) if (!pool.processExt) delete pool.processExt;
  return JSON.stringify(work.graph) === before ? source : work.graph;
}
