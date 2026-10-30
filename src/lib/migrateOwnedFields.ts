import { documentationOf } from './bpmnImport/documentation';
import type { ModdleElement } from './bpmnImport/xml';
import { isOwned, type Ext, type ExtObject } from './extFormat';
import { RichGraph, type RichGraph as RichGraphType, type RichGraphRoot } from './richGraphSchema';
import { refListOf, ROOT_LISTS, type RootListKey } from './rootElements';

/**
 * A graph saved by v0.4.0 keeps in `ext` and `definitions.roots` what the standard-fields work then
 * made first-class: the message, signal, error and escalation roots, the references of events,
 * send/receive tasks and message flows to them, documentation, script, the default flow of an
 * activity, `isInterrupting` and the event-based gateway flags. This moves that data to the fields
 * the importer fills, by the same rules (`bpmnImport/*`: `documentationOf`, `ROOT_LISTS`,
 * `isOwned`), so a stored graph looks like one imported today and the renderer never writes a
 * root or a reference twice.
 *
 * Pure and idempotent. Returns `graph` itself when there is nothing to move. Nothing is dropped: data
 * the importer would keep in `ext` (a documentation that is not one plain text, the documentation of
 * a later process) stays there, and so does a value the first-class field cannot hold or the
 * normalizer would remove (a reference to a root that does not exist, a default that is no outgoing
 * flow of its activity, `isInterrupting` outside an event subprocess).
 */

type Body = Omit<Ext, 'nested'>;
type Owner = { ext?: Ext; processExt?: Ext };
type Element = RichGraphType['elements'][number];
type Flow = RichGraphType['flows'][number];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// `{ "$ref": id }`, how `ext` keeps a reference to another element.
const refIdOf = (value: unknown): string | undefined =>
  isRecord(value) && typeof value.$ref === 'string' ? value.$ref : undefined;

const FLOW_TYPES = { sequence: 'bpmn:SequenceFlow', message: 'bpmn:MessageFlow', association: 'bpmn:Association' } as const;
const REF_PROPS: Record<string, string> = {
  message: 'messageRef',
  signal: 'signalRef',
  error: 'errorRef',
  escalation: 'escalationRef',
};

/** Drops what is empty and returns the ext, or undefined when nothing is left. */
function tidy(ext: Ext): Ext | undefined {
  const clean = (body: Body): boolean => {
    if (body.attrs && Object.keys(body.attrs).length === 0) delete body.attrs;
    if (body.props && Object.keys(body.props).length === 0) delete body.props;
    if (body.extensions && body.extensions.length === 0) delete body.extensions;
    if (body.raw === '') delete body.raw;
    return Object.keys(body).length === 0;
  };
  for (const [key, body] of Object.entries(ext.nested ?? {})) if (clean(body)) delete ext.nested?.[key];
  if (ext.nested && Object.keys(ext.nested).length === 0) delete ext.nested;
  return clean(ext) ? undefined : ext;
}

function settle(owner: Owner, key: 'ext' | 'processExt'): void {
  const ext = owner[key];
  if (!ext) return;
  const rest = tidy(ext);
  if (rest) owner[key] = rest;
  else delete owner[key];
}

/** The root element as the importer stores it: its own fields, and an `ext` for the rest. */
function rootOf(json: ExtObject, codeProp: string | undefined): RichGraphRoot | undefined {
  if (typeof json.id !== 'string') return undefined;
  const ext: Ext = {};
  const attrs = isRecord(json.$attrs)
    ? Object.fromEntries(Object.entries(json.$attrs).filter(([key, value]) => key !== 'xsi:type' && typeof value === 'string'))
    : {};
  if (Object.keys(attrs).length > 0) ext.attrs = attrs as Record<string, string>;
  const props: Record<string, ExtObject[string]> = {};
  for (const [key, value] of Object.entries(json)) {
    if (key === '$type' || key === '$attrs' || key === 'extensionElements' || isOwned(json.$type, key)) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    props[key] = value;
  }
  if (Object.keys(props).length > 0) ext.props = props;
  const values = isRecord(json.extensionElements) ? json.extensionElements.values : undefined;
  const extensions = Array.isArray(values) ? values.filter((value): value is ExtObject => isRecord(value) && typeof value.$type === 'string') : [];
  if (extensions.length > 0) ext.extensions = extensions;
  const code = codeProp ? json[codeProp] : undefined;
  return {
    id: json.id,
    name: typeof json.name === 'string' ? json.name : '',
    ...(typeof code === 'string' ? { code } : {}),
    ...(Object.keys(ext).length > 0 ? { ext } : {}),
  };
}

/** `definitions.roots` entries that are a message, signal, error or escalation become the graph's root lists. */
function moveRoots(graph: RichGraphType): void {
  const roots = graph.definitions?.roots;
  if (!roots) return;
  const left: ExtObject[] = [];
  for (const json of roots) {
    const list = ROOT_LISTS.find(({ type }) => type === json.$type);
    const root = list && rootOf(json, list.codeProp);
    // One that cannot be told apart from a root already in the list stays where it is.
    if (!list || !root || (graph[list.key] ?? []).some((existing) => existing.id === root.id)) {
      left.push(json);
      continue;
    }
    graph[list.key] = [...(graph[list.key] ?? []), root];
  }
  if (left.length === roots.length) return;
  if (left.length > 0) {
    graph.definitions = { ...graph.definitions, roots: left };
  } else if (graph.definitions?.raw?.length) {
    graph.definitions = { raw: graph.definitions.raw };
  } else {
    delete graph.definitions;
  }
}

/** A plain-text documentation in `ext.props` becomes `description` (`documentationOf`); anything else stays. */
function moveDocumentation(target: { description?: string }, owner: Owner, key: 'ext' | 'processExt', type: string): void {
  const docs = owner[key]?.props?.documentation;
  if (target.description !== undefined || !Array.isArray(docs) || !isOwned(type, 'documentation')) return;
  const { description } = documentationOf({ documentation: docs } as unknown as ModdleElement);
  if (description === undefined) return;
  target.description = description;
  delete owner[key]?.props?.documentation;
  settle(owner, key);
}

export function migrateOwnedFields(input: RichGraphType): RichGraphType {
  const graph = structuredClone(input);

  moveRoots(graph);
  const kindOf = new Map<string, RootListKey>();
  for (const { key } of ROOT_LISTS) for (const root of graph[key] ?? []) if (!kindOf.has(root.id)) kindOf.set(root.id, key);
  // A reference moves only to a root of the kind the normalizer accepts there.
  const movable = (id: string | undefined, kind: RootListKey | undefined): id is string =>
    id !== undefined && kind !== undefined && kindOf.get(id) === kind;

  const elementById = new Map(graph.elements.map((element) => [element.id, element]));
  const flowsFrom = new Map<string, Flow[]>();
  for (const flow of graph.flows) flowsFrom.set(flow.from, [...(flowsFrom.get(flow.from) ?? []), flow]);

  const moveElement = (element: Element) => {
    moveDocumentation(element, element, 'ext', element.type);
    const ext = element.ext;
    if (!ext) return;

    // A reference of an event sits in its event definition, one of a send or receive task on the task.
    const kind = refListOf(element);
    if (kind && element.ref === undefined) {
      const holder = element.eventDefinition === undefined ? ext.props : ext.nested?.['eventDefinitions[0]']?.props;
      const name = element.eventDefinition === undefined ? 'messageRef' : REF_PROPS[element.eventDefinition];
      const id = name ? refIdOf(holder?.[name]) : undefined;
      if (movable(id, kind)) {
        element.ref = id;
        delete holder?.[name];
      }
    }

    const props = ext.props;
    if (props && element.type === 'bpmn:ScriptTask') {
      for (const name of ['script', 'scriptFormat'] as const) {
        const value = props[name];
        if (typeof value !== 'string' || element[name] !== undefined) continue;
        delete props[name];
        if (value !== '') element[name] = value;
      }
    }

    if (props && element.type === 'bpmn:StartEvent' && typeof props.isInterrupting === 'boolean') {
      const parent = element.subprocessId === undefined ? undefined : elementById.get(element.subprocessId);
      const eventSubprocessStart =
        parent?.triggeredByEvent === true && element.eventDefinition !== 'error' && element.eventDefinition !== 'compensate';
      // Interrupting is the default and is not stored.
      if (props.isInterrupting) delete props.isInterrupting;
      else if (eventSubprocessStart && element.isInterrupting === undefined) {
        element.isInterrupting = false;
        delete props.isInterrupting;
      }
    }

    if (props && element.type === 'bpmn:EventBasedGateway') {
      if (typeof props.instantiate === 'boolean' && element.instantiate === undefined) {
        if (props.instantiate) element.instantiate = true;
        delete props.instantiate;
      }
      // Parallel needs instantiate; without it the normalizer removes the flag.
      if (props.eventGatewayType === 'Exclusive') delete props.eventGatewayType;
      else if (props.eventGatewayType === 'Parallel' && element.instantiate === true && element.eventGatewayType === undefined) {
        element.eventGatewayType = 'Parallel';
        delete props.eventGatewayType;
      }
    }

    // The default of an activity is a flag on its outgoing flow, as it is on a gateway.
    const defaultId = props && isOwned(element.type, 'default') ? refIdOf(props.default) : undefined;
    if (defaultId !== undefined) {
      const outgoing = flowsFrom.get(element.id) ?? [];
      const flow = outgoing.find((item) => item.id === defaultId);
      if (flow && flow.kind === 'sequence' && !outgoing.some((item) => item.default === true && item.id !== defaultId)) {
        flow.default = true;
        delete props?.default;
      }
    }
    settle(element, 'ext');
  };
  graph.elements.forEach(moveElement);

  for (const flow of graph.flows) {
    moveDocumentation(flow, flow, 'ext', FLOW_TYPES[flow.kind]);
    const id = flow.kind === 'message' ? refIdOf(flow.ext?.props?.messageRef) : undefined;
    if (flow.ref === undefined && movable(id, 'messages')) {
      flow.ref = id;
      delete flow.ext?.props?.messageRef;
      settle(flow, 'ext');
    }
  }
  for (const lane of graph.lanes ?? []) moveDocumentation(lane, lane, 'ext', 'bpmn:Lane');
  for (const pool of graph.pools ?? []) moveDocumentation(pool, pool, 'ext', 'bpmn:Participant');

  // The graph's process is the first pool's process, or the diagram's own while there is no pool.
  // The documentation of any later process stays in its `processExt`.
  const home = graph.pools?.find((pool) => !pool.blackBox);
  if (home || !graph.pools?.length) {
    if (home?.processExt) moveDocumentation(graph.process, home, 'processExt', 'bpmn:Process');
    else moveDocumentation(graph.process, graph.process, 'ext', 'bpmn:Process');
  }

  if (JSON.stringify(graph) === JSON.stringify(input)) return input;
  // Never store what the schema would refuse.
  return RichGraph.safeParse(graph).success ? graph : input;
}
