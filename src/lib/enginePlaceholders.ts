import type { ExecutionTarget } from './bpmnModdle';
import type { Ext, ExtObject } from './extFormat';
import { graphTarget } from './graphTarget';
import type { RichGraph, RichGraphElement, RichGraphRoot } from './richGraphSchema';
import type { RootListKey } from './rootElements';

/**
 * Placeholders for the settings an engine needs before it deploys a diagram: the app fills each
 * EMPTY required field of a Camunda 7 or 8 diagram with a value that deploys, and marks it so the
 * user can see and replace it. Nothing that already has a value is touched, and plain BPMN is
 * never touched.
 *
 * Some values are engine data (`ext`: implementation, C8 script, subscription key, process flags),
 * which the model never sees or writes (see extMerge). Others are fields of the graph the model
 * does see and can edit: the gateway default and conditions, the timer, the C7 script and its
 * format, and the `ref` of an event or receive task together with the message, signal, error or
 * escalation root it points to (`messages`, `signals`, `errors`, `escalations`).
 *
 * The marker is an extension property on the owner element, `bpmnStudio.placeholder`, whose value
 * lists what was filled (tokens, below). The property is valid in both engines and sits in the
 * element's `ext`, which the model cannot touch, so it survives an AI edit, export, import and
 * snapshots whether the value it marks is engine data or a field of the graph.
 *
 * Tokens: `implementation`, `script`, `scriptFormat` (C7 language the app wrote), `timer`,
 * `timer.<type>` (a timer that had a type but a blank value), `loop.inputCollection` (C8 multi-instance), `loop.entry` (C8: the whole zeebe loop extension was missing),
 * `loop.collection` (C7 multi-instance),
 * `implementation.type|decisionId|resultVariable|topic` and `script.expression|resultVariable` (one
 * attribute filled inside an engine element the user already had; strip removes only that attribute),
 * `message.name:<rootId>:<name>` and `error.code:<rootId>:<code>` (the same for a name or code of a
 * root that existed but was empty), `<kind>:<rootId>:<name>[:<code>]` for `message`, `error`, `escalation` and `signal` (the element's
 * `ref` and the root as created: URI-encoded name and, for error and escalation, code), `key:<rootId>`
 * (C8 correlation key on the message root), `default:<flowId>` and `condition:<flowId>` (on the
 * gateway), `executable` and `historyTimeToLive` (on the process).
 * A Camunda 8 user task also gets `userTask` (an empty `zeebe:UserTask`, the Camunda user task
 * implementation) and `userTask.form` (a `zeebe:FormDefinition` with a placeholder `externalReference`), so
 * a fresh task passes the user task checks. Neither needs replacing: `placeholderItems` does not
 * report them, they only let strip undo them while nothing was changed.
 * A token counts only while the value it stands for is still the placeholder: once the user or the
 * model replaces it (a new reference, another body, a renamed root), the token is dead and
 * `placeholderItems` no longer reports it and `stripPlaceholders` no longer removes it. A value
 * the model deleted is filled again by `fillPlaceholders`, which then adds the same token again.
 */

export const MARKER = 'bpmnStudio.placeholder';

/** The values written, per target. */
export const PLACEHOLDER = {
  c7: {
    expression: '${true}',
    script: '${true}',
    scriptFormat: 'juel',
    condition: '${false}',
    historyTimeToLive: '180',
    topic: 'placeholder',
    collection: '${placeholderCollection}',
  },
  c8: {
    jobType: 'placeholder',
    decisionId: 'placeholder',
    inputCollection: '=[]',
    script: '=true',
    scriptResult: 'placeholderResult',
    condition: '=false',
    correlationKey: '="placeholder"',
    formReference: 'placeholder',
  },
  timer: 'PT1M',
  // A blank timer keeps its type, so each type needs a value of its own.
  timerOf: { duration: 'PT1M', cycle: 'R/PT1M', date: '2099-01-01T00:00:00Z' },
} as const;

type Json = ExtObject[string];
type Props = Record<string, Json>;
type Root = ExtObject & { id?: string; name?: string };
type Engine = 'c7' | 'c8';

// Empty, or only whitespace: an engine rejects both the same way.
const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const isExternal = (value: unknown): boolean => typeof value === 'string' && value.trim().toLowerCase() === 'external';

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

// Rewrites the extension in place (the order of the others and its own position stay).
const mapExtension = (ext: Ext | undefined, type: string, fn: (entry: ExtObject) => ExtObject): Ext | undefined =>
  ext ? { ...ext, extensions: (ext.extensions ?? []).map((e) => (e.$type === type ? fn(e) : e)) } : ext;

const withoutField = (entry: ExtObject, field: string): ExtObject => {
  const { [field]: _gone, ...rest } = entry;
  void _gone;
  return rest as ExtObject;
};

const LOOP_TYPE = 'zeebe:LoopCharacteristics';

function mapLoopEntry(ext: Ext | undefined, fn: (entry: ExtObject) => ExtObject): Ext | undefined {
  const body = ext?.nested?.loopCharacteristics;
  if (!ext || !body) return ext;
  const extensions = (body.extensions ?? []).map((e) => (e.$type === LOOP_TYPE ? fn(e) : e));
  return { ...ext, nested: { ...ext.nested, loopCharacteristics: { ...body, extensions } } };
}

type ExtBody = NonNullable<Ext['nested']>[string];

// The `loopCharacteristics` body of `ext.nested`, rewritten; an empty body leaves with its key.
function mapLoopBody(ext: Ext | undefined, fn: (body: ExtBody) => ExtBody): Ext | undefined {
  const { loopCharacteristics, ...siblings } = ext?.nested ?? {};
  const body = fn(loopCharacteristics ?? {});
  const clean = { ...body };
  if (clean.props && Object.keys(clean.props).length === 0) delete clean.props;
  if (clean.extensions && clean.extensions.length === 0) delete clean.extensions;
  const nested = Object.keys(clean).length > 0 ? { ...siblings, loopCharacteristics: clean } : siblings;
  return normalizeExt({ ...ext, nested });
}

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

// ---- roots (messages, errors, escalations, signals) -----------------------------------------

const ROOT_TYPE = {
  message: 'bpmn:Message',
  error: 'bpmn:Error',
  escalation: 'bpmn:Escalation',
  signal: 'bpmn:Signal',
} as const;
const ROOT_LIST = {
  message: 'messages',
  error: 'errors',
  escalation: 'escalations',
  signal: 'signals',
} as const satisfies Record<keyof typeof ROOT_TYPE, RootListKey>;
type RootKind = keyof typeof ROOT_TYPE;
const ROOT_KINDS = Object.keys(ROOT_TYPE) as RootKind[];
const isRootKind = (kind: string): kind is RootKind => kind in ROOT_TYPE;
const hasCode = (kind: RootKind) => kind === 'error' || kind === 'escalation';

const slug = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'placeholder';

const rootsOf = (graph: RichGraph, kind: RootKind): RichGraphRoot[] => (graph[ROOT_LIST[kind]] ?? []) as RichGraphRoot[];

const ownRootId = (kind: RootKind, elementId: string): string => `${ROOT_TYPE[kind].replace('bpmn:', '')}_${elementId}`;

// An id the app made for `elementId`'s root: the base, or the base with the counter `ensureRoot` adds.
const isOwnRootId = (id: string | undefined, elementIds: string[]): boolean =>
  id !== undefined &&
  elementIds.some((elementId) =>
    ROOT_KINDS.some((kind) => {
      const base = ownRootId(kind, elementId);
      return id === base || (id.startsWith(`${base}_`) && /^\d+$/.test(id.slice(base.length + 1)));
    }),
  );

function usedIds(graph: RichGraph): Set<string> {
  const ids = new Set<string>([graph.process.id]);
  for (const element of graph.elements) ids.add(element.id);
  for (const flow of graph.flows) ids.add(flow.id);
  for (const pool of graph.pools ?? []) ids.add(pool.id);
  for (const lane of graph.lanes ?? []) ids.add(lane.id);
  for (const kind of ROOT_KINDS) for (const root of rootsOf(graph, kind)) ids.add(root.id);
  for (const root of graph.definitions?.roots ?? []) {
    const id = (root as Root).id;
    if (id) ids.add(id);
  }
  return ids;
}

// What a root token records of the root as created, so a later edit of the root ends the token.
const rootToken = (kind: RootKind, root: RichGraphRoot): string =>
  [kind, root.id, encodeURIComponent(root.name), ...(hasCode(kind) ? [encodeURIComponent(root.code ?? '')] : [])].join(':');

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

// Fills the blank attributes of an extension the diagram already has; the others stay. Returns the tokens added.
function fillExtensionFields(
  work: Work,
  id: string,
  type: string,
  fields: Record<string, { value: string; token: string }>,
): string[] {
  const entry = extensionOf(current(work, id).ext, type);
  if (!entry) return [];
  const blank = Object.keys(fields).filter((field) => isBlank(entry[field]));
  if (blank.length === 0) return [];
  patchElement(work, id, (e) => ({
    ...e,
    ext: mapExtension(e.ext, type, (old) => ({ ...old, ...Object.fromEntries(blank.map((f) => [f, fields[f].value])) })),
  }));
  return blank.map((field) => fields[field].token);
}

// `ext` without the props of `names` that are present but blank.
function withoutBlankProps(ext: Ext | undefined, names: string[], read: (ext: Ext | undefined, name: string) => unknown): Ext | undefined {
  let next = ext;
  for (const name of names) {
    if (read(next, name) !== undefined && isBlank(read(next, name))) next = setProp(next, name, undefined);
  }
  return next;
}

const JOB_TYPE = { type: { value: PLACEHOLDER.c8.jobType, token: 'implementation.type' } };

function fillImplementation(work: Work, element: RichGraphElement): void {
  const { ext } = element;
  if (work.target === 'c7') {
    if (isExternal(propOf(ext, 'camunda:type'))) {
      // An external task is a job; it cannot deploy without a topic.
      if (!isBlank(propOf(ext, 'camunda:topic'))) return;
      patchElement(work, element.id, (e) => ({ ...e, ext: setProp(e.ext, 'camunda:topic', PLACEHOLDER.c7.topic) }));
      addTokens(work, element.id, ['implementation.topic']);
      return;
    }
    const has =
      C7_IMPLEMENTATION_PROPS.some((name) => !isBlank(propOf(ext, name))) ||
      extensionOf(ext, 'camunda:Connector') !== undefined;
    if (has) return;
    // A blank attribute left beside the expression (`camunda:type=""`) is still an attribute the engine reads.
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setProp(withoutBlankProps(e.ext, C7_IMPLEMENTATION_PROPS, propOf), 'camunda:expression', PLACEHOLDER.c7.expression),
    }));
  } else {
    const decision = extensionOf(ext, 'zeebe:CalledDecision');
    if (extensionOf(ext, 'zeebe:TaskDefinition') || decision) {
      const tokens = extensionOf(ext, 'zeebe:TaskDefinition')
        ? fillExtensionFields(work, element.id, 'zeebe:TaskDefinition', JOB_TYPE)
        : fillExtensionFields(work, element.id, 'zeebe:CalledDecision', {
            decisionId: { value: PLACEHOLDER.c8.decisionId, token: 'implementation.decisionId' },
            resultVariable: { value: PLACEHOLDER.c8.scriptResult, token: 'implementation.resultVariable' },
          });
      if (tokens.length > 0) addTokens(work, element.id, tokens);
      return;
    }
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, { $type: 'zeebe:TaskDefinition', type: PLACEHOLDER.c8.jobType }),
    }));
  }
  addTokens(work, element.id, ['implementation']);
}

function fillScript(work: Work, element: RichGraphElement): void {
  const { ext } = element;
  const tokens = ['script'];
  if (work.target === 'c7') {
    if (!isBlank(element.script) || !isBlank(propOf(ext, 'camunda:resource'))) return;
    const known = !isBlank(element.scriptFormat);
    // JUEL is the one script language every Camunda 7 engine has; another declared format keeps its own `true`.
    const body = !known || element.scriptFormat === PLACEHOLDER.c7.scriptFormat ? PLACEHOLDER.c7.script : 'true';
    patchElement(work, element.id, (e) => ({
      ...e,
      script: body,
      ...(known ? {} : { scriptFormat: PLACEHOLDER.c7.scriptFormat }),
    }));
    if (!known) tokens.push('scriptFormat');
  } else {
    if (extensionOf(ext, 'zeebe:Script')) {
      const filled = fillExtensionFields(work, element.id, 'zeebe:Script', {
        expression: { value: PLACEHOLDER.c8.script, token: 'script.expression' },
        resultVariable: { value: PLACEHOLDER.c8.scriptResult, token: 'script.resultVariable' },
      });
      if (filled.length > 0) addTokens(work, element.id, filled);
      return;
    }
    if (extensionOf(ext, 'zeebe:TaskDefinition')) {
      const filled = fillExtensionFields(work, element.id, 'zeebe:TaskDefinition', JOB_TYPE);
      if (filled.length > 0) addTokens(work, element.id, filled);
      return;
    }
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, {
        $type: 'zeebe:Script',
        expression: PLACEHOLDER.c8.script,
        resultVariable: PLACEHOLDER.c8.scriptResult,
      }),
    }));
  }
  addTokens(work, element.id, tokens);
}

function fillTimer(work: Work, element: RichGraphElement): void {
  if (element.timer && !isBlank(element.timer.value)) return;
  // A timer that exists with a blank value keeps the type the user chose; the token names it for strip.
  // No timer at all: a start event cannot wait for a duration (C8 allows a date or a cycle), the rest can.
  const type = element.timer?.type ?? (element.type === 'bpmn:StartEvent' ? 'cycle' : 'duration');
  patchElement(work, element.id, (e) => ({ ...e, timer: { type, value: PLACEHOLDER.timerOf[type] } }));
  addTokens(work, element.id, [element.timer ? `timer.${type}` : 'timer']);
}

const USER_TASK = 'zeebe:UserTask';
const FORM_DEFINITION = 'zeebe:FormDefinition';

// A C8 user task is a Camunda user task with a form definition. A job-worker user task (it has a task
// definition) and a form the Camunda user task cannot take (a form key, or a definition with no
// reference) are the user's own and stay as they are.
function fillUserTask(work: Work, element: RichGraphElement): void {
  const { ext } = element;
  if (extensionOf(ext, 'zeebe:TaskDefinition')) return;
  const form = extensionOf(ext, FORM_DEFINITION);
  if (form && (!isBlank(form.formKey) || (isBlank(form.formId) && isBlank(form.externalReference)))) return;
  const tokens: string[] = [];
  if (!extensionOf(ext, USER_TASK)) {
    patchElement(work, element.id, (e) => ({ ...e, ext: setExtension(e.ext, { $type: USER_TASK }) }));
    tokens.push('userTask');
  }
  if (!form) {
    patchElement(work, element.id, (e) => ({
      ...e,
      ext: setExtension(e.ext, { $type: FORM_DEFINITION, externalReference: PLACEHOLDER.c8.formReference }),
    }));
    tokens.push('userTask.form');
  }
  if (tokens.length > 0) addTokens(work, element.id, tokens);
}

// A multi-instance loop needs something to loop over. C8: the zeebe loop extension with an input
// collection (the extension may be missing, or there without one). C7: a collection or a cardinality;
// the cardinality is a field of the graph, the collection is engine data.
function fillLoop(work: Work, element: RichGraphElement): void {
  if (!element.loop || element.loop.type === 'standard') return;
  const body = element.ext?.nested?.loopCharacteristics;
  if (work.target === 'c8') {
    const entry = body?.extensions?.find((e) => e.$type === LOOP_TYPE);
    if (entry && !isBlank(entry.inputCollection)) return;
    if (entry) {
      patchElement(work, element.id, (e) => ({ ...e, ext: mapLoopEntry(e.ext, (old) => ({ ...old, inputCollection: PLACEHOLDER.c8.inputCollection })) }));
      addTokens(work, element.id, ['loop.inputCollection']);
    } else {
      patchElement(work, element.id, (e) => ({
        ...e,
        ext: mapLoopBody(e.ext, (old) => ({
          ...old,
          extensions: [...(old.extensions ?? []), { $type: LOOP_TYPE, inputCollection: PLACEHOLDER.c8.inputCollection }],
        })),
      }));
      addTokens(work, element.id, ['loop.entry']);
    }
    return;
  }
  const has = (name: string) => !isBlank(body?.props?.[name]) || !isBlank(body?.attrs?.[name]);
  if (!isBlank(element.loop.cardinality) || has('camunda:collection') || has('loopDataInputRef')) return;
  patchElement(work, element.id, (e) => ({
    ...e,
    ext: mapLoopBody(e.ext, (old) => ({ ...old, props: { ...old.props, 'camunda:collection': PLACEHOLDER.c7.collection } })),
  }));
  addTokens(work, element.id, ['loop.collection']);
}

function fillGateway(work: Work, element: RichGraphElement): void {
  const outgoing = work.graph.flows.filter((flow) => flow.from === element.id && (flow.kind ?? 'sequence') === 'sequence');
  if (outgoing.length < 2) return;
  const bare = outgoing.filter((flow) => isBlank(flow.condition) && flow.default !== true);
  if (bare.length === 0) return;
  const hasDefault = outgoing.some((flow) => flow.default === true);
  const condition = work.target === 'c7' ? PLACEHOLDER.c7.condition : PLACEHOLDER.c8.condition;
  // One unconditioned branch becomes the default (the last one, the usual "otherwise"); the rest never fire.
  const chosen = hasDefault ? undefined : bare[bare.length - 1];
  const tokens: string[] = [];
  for (const flow of bare) {
    const i = work.graph.flows.findIndex((f) => f.id === flow.id);
    if (flow === chosen) {
      const { condition: _blank, ...bareFlow } = flow;
      void _blank;
      work.graph.flows[i] = { ...bareFlow, default: true };
      tokens.push(`default:${flow.id}`);
    } else {
      work.graph.flows[i] = { ...flow, condition };
      tokens.push(`condition:${flow.id}`);
    }
  }
  addTokens(work, element.id, tokens);
}

// The root an element's `ref` points at, created and referenced when the element has none.
// `filledRef` is true when this call wrote the reference.
function ensureRoot(
  work: Work,
  element: RichGraphElement,
  kind: RootKind,
): { root: RichGraphRoot; filledRef: boolean } | undefined {
  const list = rootsOf(work.graph, kind);
  if (element.ref !== undefined) {
    const existing = list.find((root) => root.id === element.ref);
    return existing ? { root: existing, filledRef: false } : undefined;
  }
  const label = element.name.trim() || element.id;
  let root = list.find((candidate) => candidate.name === label);
  if (!root) {
    const base = ownRootId(kind, element.id);
    let id = base;
    for (let n = 2; work.ids.has(id); n += 1) id = `${base}_${n}`;
    work.ids.add(id);
    root = { id, name: label, ...(hasCode(kind) ? { code: slug(label) } : {}) };
    work.graph[ROOT_LIST[kind]] = [...list, root];
  }
  const id = root.id;
  patchElement(work, element.id, (e) => ({ ...e, ref: id }));
  return { root, filledRef: true };
}

// A root the diagram already had but left without the name or code an engine needs.
function fillRootAttrs(work: Work, element: RichGraphElement, kind: RootKind, root: RichGraphRoot): string[] {
  const label = element.name.trim() || element.id;
  const patch: Partial<RichGraphRoot> = {};
  const tokens: string[] = [];
  const enc = (value: string) => `:${root.id}:${encodeURIComponent(value)}`;
  if (!hasCode(kind) && isBlank(root.name)) {
    patch.name = label;
    tokens.push(`${kind}.name${enc(label)}`);
  }
  // A catch event whose root has no code catches every error: only a throwing one needs it. Zeebe 8
  // does not do that for an escalation (it is never caught), so a C8 escalation root always gets one.
  const needsCode = THROWING.has(element.type) || (work.target === 'c8' && kind === 'escalation');
  if (hasCode(kind) && isBlank(root.code) && needsCode) {
    patch.code = slug(label);
    tokens.push(`${kind}.code${enc(patch.code)}`);
  }
  if (tokens.length === 0) return tokens;
  work.graph[ROOT_LIST[kind]] = rootsOf(work.graph, kind).map((r) => (r.id === root.id ? { ...r, ...patch } : r));
  work.filled = true;
  return tokens;
}

function ensureSubscription(work: Work, rootId: string): boolean {
  const roots = rootsOf(work.graph, 'message');
  const index = roots.findIndex((root) => root.id === rootId);
  if (index < 0) return false;
  const root = roots[index];
  if (!isBlank(extensionOf(root.ext, 'zeebe:Subscription')?.correlationKey)) return false;
  const next = [...roots];
  next[index] = { ...root, ext: setExtension(root.ext, { $type: 'zeebe:Subscription', correlationKey: PLACEHOLDER.c8.correlationKey }) };
  work.graph.messages = next;
  return true;
}

// A message start event of an event subprocess subscribes like a catch event; one of the process does not.
const isInSubprocess = (graph: RichGraph, element: RichGraphElement): boolean =>
  element.subprocessId !== undefined && graph.elements.some((e) => e.id === element.subprocessId);

function fillRootReference(work: Work, element: RichGraphElement, kind: RootKind): void {
  const found = ensureRoot(work, element, kind);
  if (!found) return;
  const tokens: string[] = [];
  tokens.push(...fillRootAttrs(work, element, kind, found.root));
  // The root token records the root as it is now, so it stays live beside the attribute tokens.
  if (found.filledRef) {
    tokens.unshift(rootToken(kind, rootsOf(work.graph, kind).find((r) => r.id === found.root.id) ?? found.root));
  }
  // A message a C8 engine subscribes to needs a correlation key; a process-level start event does not subscribe.
  const subscribes =
    kind === 'message' && work.target === 'c8' && !(element.type === 'bpmn:StartEvent' && !isInSubprocess(work.graph, element));
  if (subscribes && ensureSubscription(work, found.root.id)) tokens.push(`key:${found.root.id}`);
  if (tokens.length > 0) addTokens(work, element.id, tokens);
}

// A throwing message event is a job (C8) or an expression (C7): it needs an implementation like a service task.
function fillThrowingMessage(work: Work, element: RichGraphElement): void {
  if (work.target === 'c7') {
    if (isExternal(nestedProp(element.ext, 'camunda:type'))) {
      if (!isBlank(nestedProp(element.ext, 'camunda:topic'))) return;
      patchElement(work, element.id, (e) => ({ ...e, ext: setNestedProp(e.ext, 'camunda:topic', PLACEHOLDER.c7.topic) }));
      addTokens(work, element.id, ['implementation.topic']);
      return;
    }
    if (C7_EVENT_IMPLEMENTATION_PROPS.some((name) => !isBlank(nestedProp(element.ext, name)))) return;
    patchElement(work, element.id, (e) => {
      let ext = e.ext;
      for (const name of C7_EVENT_IMPLEMENTATION_PROPS) {
        if (nestedProp(ext, name) !== undefined && isBlank(nestedProp(ext, name))) ext = setNestedProp(ext, name, undefined);
      }
      return { ...e, ext: setNestedProp(ext, 'camunda:expression', PLACEHOLDER.c7.expression) };
    });
  } else {
    if (extensionOf(element.ext, 'zeebe:TaskDefinition')) {
      const filled = fillExtensionFields(work, element.id, 'zeebe:TaskDefinition', JOB_TYPE);
      if (filled.length > 0) addTokens(work, element.id, filled);
      return;
    }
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
    if (work.target === 'c7' && isBlank(propOf(ext, 'camunda:historyTimeToLive'))) {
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
    else if (element.type === 'bpmn:ReceiveTask') fillRootReference(work, element, 'message');
    else if (element.type === 'bpmn:UserTask' && work.target === 'c8') fillUserTask(work, element);
    const kind = element.eventDefinition ? ROOT_EVENTS[element.eventDefinition] : undefined;
    if (kind) {
      fillRootReference(work, current(work, id), kind);
      if (kind === 'message' && THROWING.has(element.type)) fillThrowingMessage(work, current(work, id));
    }
    if (element.eventDefinition === 'timer') fillTimer(work, current(work, id));
    fillLoop(work, current(work, id));
  }
  return work.filled ? { graph: work.graph, changed: true } : { graph: source, changed: false };
}

// Tokens that stand for a value nobody has to replace (see the user task note at the top).
const SILENT_KINDS = new Set(['userTask']);

export interface PlaceholderItem {
  id: string;
  name: string;
  /** What is still a placeholder on it: `implementation`, `script`, `timer`, `message`, `error`, ... */
  kinds: string[];
}

// `implementation[.field]` token: the value it stands for is still the placeholder. Needs the element only.
function implementationTokenActive(target: Engine, ext: Ext | undefined, field: string | undefined): boolean {
  if (field === 'topic') {
    return propOf(ext, 'camunda:topic') === PLACEHOLDER.c7.topic || nestedProp(ext, 'camunda:topic') === PLACEHOLDER.c7.topic;
  }
  if (field === 'decisionId') return extensionOf(ext, 'zeebe:CalledDecision')?.decisionId === PLACEHOLDER.c8.decisionId;
  if (field === 'resultVariable') {
    return extensionOf(ext, 'zeebe:CalledDecision')?.resultVariable === PLACEHOLDER.c8.scriptResult;
  }
  return target === 'c7'
    ? propOf(ext, 'camunda:expression') === PLACEHOLDER.c7.expression ||
        nestedProp(ext, 'camunda:expression') === PLACEHOLDER.c7.expression
    : extensionOf(ext, 'zeebe:TaskDefinition')?.type === PLACEHOLDER.c8.jobType;
}

function tokenActive(graph: RichGraph, target: Engine, element: RichGraphElement, token: string): boolean {
  const { ext } = element;
  const [head, arg, name, code] = token.split(':');
  const [kind, field] = head.split('.');
  if (field && isRootKind(kind)) {
    // `<kind>.name` or `<kind>.code`: the attribute the app wrote into a root that was there but empty.
    const root = rootsOf(graph, kind).find((candidate) => candidate.id === arg);
    return element.ref === arg && root !== undefined && (field === 'name' ? root.name : root.code) === decodeURIComponent(name ?? '');
  }
  switch (kind) {
    case 'implementation':
      return implementationTokenActive(target, ext, field);
    case 'script':
      if (field === 'expression') return extensionOf(ext, 'zeebe:Script')?.expression === PLACEHOLDER.c8.script;
      if (field === 'resultVariable') return extensionOf(ext, 'zeebe:Script')?.resultVariable === PLACEHOLDER.c8.scriptResult;
      return target === 'c7'
        ? element.script === PLACEHOLDER.c7.script || element.script === 'true'
        : extensionOf(ext, 'zeebe:Script')?.expression === PLACEHOLDER.c8.script;
    case 'scriptFormat':
      return element.scriptFormat === PLACEHOLDER.c7.scriptFormat;
    case 'timer':
      return field
        ? element.timer?.type === field && element.timer.value === PLACEHOLDER.timerOf[field as keyof typeof PLACEHOLDER.timerOf]
        : Object.entries(PLACEHOLDER.timerOf).some(([type, value]) => element.timer?.type === type && element.timer.value === value);
    case 'userTask': {
      if (!field) return extensionOf(ext, USER_TASK) !== undefined;
      const form = extensionOf(ext, FORM_DEFINITION);
      return (
        form?.externalReference === PLACEHOLDER.c8.formReference && isBlank(form.formId) && isBlank(form.formKey)
      );
    }
    case 'loop': {
      const body = element.ext?.nested?.loopCharacteristics;
      if (target === 'c7') return body?.props?.['camunda:collection'] === PLACEHOLDER.c7.collection;
      return body?.extensions?.find((e) => e.$type === LOOP_TYPE)?.inputCollection === PLACEHOLDER.c8.inputCollection;
    }
    case 'default':
      return graph.flows.some((flow) => flow.id === arg && flow.default === true);
    case 'condition': {
      const condition = target === 'c7' ? PLACEHOLDER.c7.condition : PLACEHOLDER.c8.condition;
      return graph.flows.some((flow) => flow.id === arg && flow.condition === condition);
    }
    case 'key': {
      const root = rootsOf(graph, 'message').find((candidate) => candidate.id === arg);
      return root !== undefined && extensionOf(root.ext, 'zeebe:Subscription')?.correlationKey === PLACEHOLDER.c8.correlationKey;
    }
    default: {
      if (!isRootKind(kind) || element.ref !== arg) return false;
      // The root must still be what the app made: a model or user that renamed it owns it now.
      const root = rootsOf(graph, kind).find((candidate) => candidate.id === arg);
      return (
        root !== undefined &&
        root.name === decodeURIComponent(name ?? '') &&
        (!hasCode(kind) || (root.code ?? '') === decodeURIComponent(code ?? ''))
      );
    }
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
      .map((token) => token.split(':')[0].split('.')[0])
      .filter((kind) => !SILENT_KINDS.has(kind))
      .map((kind) => (kind === 'key' ? 'message' : kind));
    if (kinds.length > 0) {
      items.push({ id: element.id, name: element.name.trim() || element.id, kinds: [...new Set(kinds)] });
    }
  }
  return items;
}

// What an element's live tokens put there, taken out again, marker included. Roots whose `ref` left
// with a token go into `released`: they are removed afterwards unless something else points at them.
function stripElement(work: Work, element: RichGraphElement, released: Set<string>, live: string[]): RichGraphElement {
  const { target } = work;
  const next: RichGraphElement = { ...element };
  for (const token of live) {
    const [head, arg] = token.split(':');
    const [kind, field] = head.split('.');
    if (field && isRootKind(kind)) {
      const list = ROOT_LIST[kind];
      work.graph[list] = rootsOf(work.graph, kind).map((root) => {
        if (root.id !== arg) return root;
        if (field === 'name') return { ...root, name: '' };
        const { code: _code, ...rest } = root;
        void _code;
        return rest;
      });
    } else if (field && kind === 'implementation' && target === 'c7') {
      if (propOf(next.ext, 'camunda:topic') === PLACEHOLDER.c7.topic) next.ext = setProp(next.ext, 'camunda:topic', undefined);
      if (nestedProp(next.ext, 'camunda:topic') === PLACEHOLDER.c7.topic) {
        next.ext = setNestedProp(next.ext, 'camunda:topic', undefined);
      }
    } else if (field && (kind === 'implementation' || kind === 'script')) {
      const type = kind === 'script' ? 'zeebe:Script' : field === 'type' ? 'zeebe:TaskDefinition' : 'zeebe:CalledDecision';
      next.ext = mapExtension(next.ext, type, (entry) => withoutField(entry, field));
    } else if (kind === 'implementation') {
      if (target === 'c7') {
        next.ext = setNestedProp(setProp(next.ext, 'camunda:expression', undefined), 'camunda:expression', undefined);
      } else next.ext = dropExtension(next.ext, 'zeebe:TaskDefinition');
    } else if (kind === 'script') {
      if (target === 'c7') delete next.script;
      else next.ext = dropExtension(next.ext, 'zeebe:Script');
    } else if (kind === 'scriptFormat') {
      delete next.scriptFormat;
    } else if (kind === 'timer') {
      // A timer that was there with a blank value comes back with its type and a blank value.
      if (field) next.timer = { type: field as 'duration' | 'cycle' | 'date', value: ' ' };
      else delete next.timer;
    } else if (kind === 'userTask') {
      next.ext = dropExtension(next.ext, field ? FORM_DEFINITION : USER_TASK);
    } else if (kind === 'loop') {
      if (target === 'c7') {
        next.ext = mapLoopBody(next.ext, (body) => {
          const { 'camunda:collection': _gone, ...props } = body.props ?? {};
          void _gone;
          return { ...body, props };
        });
      } else if (field === 'entry') {
        next.ext = mapLoopBody(next.ext, (body) => ({ ...body, extensions: (body.extensions ?? []).filter((e) => e.$type !== LOOP_TYPE) }));
      } else next.ext = mapLoopEntry(next.ext, (entry) => withoutField(entry, 'inputCollection'));
    } else if (kind === 'default' || kind === 'condition') {
      const i = work.graph.flows.findIndex((flow) => flow.id === arg);
      if (i >= 0) {
        const flow = { ...work.graph.flows[i] };
        if (kind === 'default') delete flow.default;
        else delete flow.condition;
        work.graph.flows[i] = flow;
      }
    } else if (kind === 'key') {
      const roots = rootsOf(work.graph, 'message');
      work.graph.messages = roots.map((root) => {
        if (root.id !== arg) return root;
        const { ext: _ext, ...bare } = root;
        void _ext;
        const ext = dropExtension(root.ext, 'zeebe:Subscription');
        return ext ? { ...bare, ext } : bare;
      });
    } else if (isRootKind(kind)) {
      delete next.ref;
      released.add(arg);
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
  const released = new Set<string>();
  // Which tokens are live is decided on the graph as given, before any strip changes it.
  const live = source.elements.map((element) =>
    tokensOf(element.ext, target).filter((token) => tokenActive(source, target, element, token)),
  );
  work.graph.elements = source.elements.map((element, i) => stripElement(work, element, released, live[i]));

  // Roots the app created for an element whose reference left, that nothing refers to any more, go too.
  const referenced = new Set<string | undefined>([
    ...work.graph.elements.map((element) => element.ref),
    ...work.graph.flows.map((flow) => flow.ref),
  ]);
  const elementIds = source.elements.map((element) => element.id);
  for (const kind of ROOT_KINDS) {
    const list = ROOT_LIST[kind];
    const kept = rootsOf(work.graph, kind).filter(
      (root) => !(released.has(root.id) && isOwnRootId(root.id, elementIds) && !referenced.has(root.id)),
    );
    if (kept.length > 0) work.graph[list] = kept;
    else delete work.graph[list];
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

// ---- the implementation of a Business Rule Task, for the decision link ------------------------

const C7_USER_IMPLEMENTATION_PROPS = C7_IMPLEMENTATION_PROPS.filter((name) => name !== 'camunda:decisionRef');

const isImplementationToken = (token: string): boolean => token.split(':')[0].split('.')[0] === 'implementation';

// Live `implementation*` tokens of an element: what the app filled in and nobody replaced.
function liveImplementationTokens(ext: Ext | undefined, target: Engine): string[] {
  return tokensOf(ext, target)
    .filter(isImplementationToken)
    .filter((token) => implementationTokenActive(target, ext, token.split(':')[0].split('.')[1]));
}

/** Whether the Camunda 8 called decision of the element still holds the decision id the app filled in. */
export const hasPlaceholderDecisionId = (element: RichGraphElement): boolean =>
  liveImplementationTokens(element.ext, 'c8').includes('implementation.decisionId');

/**
 * Whether the element has an implementation of its own other than a decision link: a Camunda 7
 * class, expression, delegate expression, type, topic or connector, or a Camunda 8 job (task
 * definition) with a value. What the app filled in as a placeholder does not count; neither does a
 * blank attribute.
 */
export function hasUserImplementation(element: RichGraphElement, target: ExecutionTarget): boolean {
  if (target === 'none') return false;
  const { ext } = element;
  const live = liveImplementationTokens(ext, target);
  if (target === 'c7') {
    if (extensionOf(ext, 'camunda:Connector') !== undefined) return true;
    return C7_USER_IMPLEMENTATION_PROPS.some((name) => {
      const value = propOf(ext, name);
      if (isBlank(value)) return false;
      if (name === 'camunda:expression' && live.includes('implementation')) return value !== PLACEHOLDER.c7.expression;
      if (name === 'camunda:topic' && live.includes('implementation.topic')) return value !== PLACEHOLDER.c7.topic;
      return true;
    });
  }
  const job = extensionOf(ext, 'zeebe:TaskDefinition');
  if (!job) return false;
  const ownType = live.includes('implementation') || live.includes('implementation.type');
  return Object.entries(job).some(([field, value]) => {
    if (field === '$type' || isBlank(value)) return false;
    return !(field === 'type' && ownType && value === PLACEHOLDER.c8.jobType);
  });
}

/**
 * `graph` with the implementation of the element taken out so a decision link can stand in its
 * place: the placeholders the app filled in (their tokens too, including the ones on a called
 * decision the link is about to overwrite) and blank leftovers. An implementation of the user's own
 * (`hasUserImplementation`) goes only when `includeUser` is true. The link itself (`camunda:decisionRef`
 * and its companions, `zeebe:CalledDecision`) and every other token stay.
 */
export function releaseImplementation(graph: RichGraph, elementId: string, includeUser = false): RichGraph {
  const target = graphTarget(graph);
  const index = elementIndex(graph, elementId);
  if (target === 'none' || index < 0) return graph;
  const element = graph.elements[index];
  const live = liveImplementationTokens(element.ext, target);
  const work: Work = { graph, target, ids: new Set(), filled: false };
  const kept = tokensOf(element.ext, target).filter((token) => !isImplementationToken(token));
  const next = stripElement(work, element, new Set(), live);
  let ext = withTokens(next.ext, target, kept);
  if (target === 'c7') {
    const gone = includeUser ? C7_USER_IMPLEMENTATION_PROPS : C7_USER_IMPLEMENTATION_PROPS.filter((name) => isBlank(propOf(ext, name)));
    for (const name of gone) if (propOf(ext, name) !== undefined) ext = setProp(ext, name, undefined);
    if (includeUser) ext = dropExtension(ext, 'camunda:Connector');
  } else {
    const job = extensionOf(ext, 'zeebe:TaskDefinition');
    const empty = job !== undefined && Object.entries(job).every(([field, value]) => field === '$type' || isBlank(value));
    if (includeUser || empty) ext = dropExtension(ext, 'zeebe:TaskDefinition');
  }
  const { ext: _old, ...rest } = next;
  void _old;
  const patched: RichGraphElement = ext ? { ...rest, ext } : rest;
  if (JSON.stringify(patched) === JSON.stringify(element)) return graph;
  const elements = [...graph.elements];
  elements[index] = patched;
  return { ...graph, elements };
}

export { dropExtension, extensionOf, normalizeExt, propOf, setExtension, setProp };
