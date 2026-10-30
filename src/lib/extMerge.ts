import { createModdle } from './bpmnModdle';
import type { Ext } from './extFormat';
import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import { dropOpaque } from './richGraphStrip';
import { ROOT_LISTS } from './rootElements';

/**
 * The model never sees or writes the opaque data RichGraph keeps in `ext`, `processExt`,
 * `processId`, `collaborationExt`, `definitions`, `docAttrs` and `target`. A graph that comes
 * back from the model is therefore stripped of those slots and gets the previous graph's data
 * merged in again, by id, so an edit can neither lose nor invent engine data.
 */

type Descriptor = { propertiesByName: Record<string, unknown>; allTypesByName: Record<string, unknown> };
type Moddle = {
  create(type: string): { $descriptor: Descriptor };
  getTypeDescriptor(type: string): { meta?: { allowedIn?: string[] } } | undefined;
};
type Item = RichGraphElement | RichGraphFlow;

const FLOW_TYPES = { sequence: 'bpmn:SequenceFlow', message: 'bpmn:MessageFlow', association: 'bpmn:Association' } as const;

const typeOf = (item: Item): string => ('type' in item ? item.type : FLOW_TYPES[item.kind ?? 'sequence']);

// What an `ext.nested` entry belongs to; the entry only stays while this does not change.
function childKind(item: Item, key: string): string {
  const [root] = key.split('.');
  if (/^(eventDefinitions|timer)/.test(root)) return 'eventDefinition' in item ? (item.eventDefinition ?? '') : '';
  if (root === 'loopCharacteristics') {
    const loop = 'loop' in item ? item.loop : undefined;
    return loop ? (loop.type === 'standard' ? 'standard' : 'multi') : '';
  }
  if (root === 'conditionExpression') return 'condition' in item && item.condition !== undefined ? 'condition' : '';
  return typeOf(item);
}

/** `ext` of an element that now has another type: only what the new type can hold. */
function retype(moddle: Moddle, ext: Ext, type: string, label: string, lossy: string[]): Ext | undefined {
  let descriptor: Descriptor;
  try {
    descriptor = moddle.create(type).$descriptor;
  } catch {
    lossy.push(`${label}: engine data dropped, ${type} is not a known type`);
    return undefined;
  }
  const out: Ext = { ...ext };
  if (ext.props) {
    out.props = {};
    for (const [name, value] of Object.entries(ext.props)) {
      if (name in descriptor.propertiesByName) out.props[name] = value;
      else lossy.push(`${label}: property ${name} dropped, ${type} does not have it`);
    }
  }
  if (ext.extensions) {
    out.extensions = ext.extensions.filter((extension) => {
      const allowedIn = moddle.getTypeDescriptor(extension.$type)?.meta?.allowedIn;
      const allowed = !allowedIn || allowedIn.includes('*') || allowedIn.some((name) => name in descriptor.allTypesByName);
      if (!allowed) lossy.push(`${label}: extension ${extension.$type} dropped, not allowed in ${type}`);
      return allowed;
    });
  }
  return out;
}

function carry(moddle: Moddle, prev: Item, item: Item, label: string, lossy: string[]): Ext | undefined {
  if (!prev.ext) return undefined;
  const type = typeOf(item);
  let ext: Ext | undefined = prev.ext;
  if (typeOf(prev) !== type) ext = retype(moddle, ext, type, label, lossy);
  if (!ext?.nested) return ext;
  const nested = Object.fromEntries(
    Object.entries(ext.nested).filter(([key, body]) => {
      const kept = childKind(prev, key) === childKind(item, key);
      if (!kept) lossy.push(`${label}: ${key} dropped, ${childKind(prev, key) || type} changed`);
      return kept || !body;
    }),
  );
  return { ...ext, nested };
}

const byId = <T extends { id: string }>(items: T[] | undefined) => new Map((items ?? []).map((item) => [item.id, item]));

/**
 * Where the data of the graph's process lives: `process.ext` and `process.processId` while there
 * is no pool, else the `processExt` and `processId` of the first pool that holds a process (a
 * black box has none). Moves them there when the graph has just gained pools; without such a
 * pool they stay on the process, and one the pool already has stays where it is.
 * Returns `graph` itself when nothing moves.
 */
export function placeProcessExt(graph: RichGraph): RichGraph {
  const home = graph.pools?.find((pool) => !pool.blackBox);
  if (!home) return graph;
  const moveExt = graph.process.ext !== undefined && !home.processExt;
  const moveId = graph.process.processId !== undefined && !home.processId;
  if (!moveExt && !moveId) return graph;
  const next = structuredClone(graph);
  const target = next.pools?.find((pool) => pool.id === home.id);
  if (!target) return graph;
  if (moveExt) {
    target.processExt = next.process.ext;
    delete next.process.ext;
  }
  if (moveId) {
    target.processId = next.process.processId;
    delete next.process.processId;
  }
  return next;
}

/**
 * Takes the opaque data of `base` into `result`, a graph the model returned. Whatever
 * the model wrote in those slots is dropped first. Then, by id:
 * - elements, flows, lanes, pools and root elements (`messages`, ...) keep their `ext` (and a pool its
 *   `processExt` and `processId`);
 * - an element or flow that changed type keeps only the properties and extension elements the new
 *   type allows (by the target's moddle descriptor), and a nested entry only while the child it
 *   belongs to (event definition, loop, condition) is the same; what is dropped is reported in `lossy`;
 * - the process data follows the process: `process.ext` while there is no pool, else the first
 *   process pool's `processExt`;
 * - `collaborationExt`, `definitions`, `docAttrs` and `target` come from `base` as they were.
 * Neither input is mutated.
 */
export function mergeOpaque(base: RichGraph, result: RichGraph): { graph: RichGraph; lossy: string[] } {
  const graph = structuredClone(result);
  dropOpaque(graph);
  const lossy: string[] = [];
  const moddle = createModdle(base.target ?? 'none') as unknown as Moddle;

  const baseElements = byId(base.elements);
  for (const element of graph.elements) {
    const prev = baseElements.get(element.id);
    const ext = prev && carry(moddle, prev, element, `element ${element.id}`, lossy);
    if (ext) element.ext = structuredClone(ext);
  }
  const baseFlows = byId(base.flows);
  for (const flow of graph.flows) {
    const prev = baseFlows.get(flow.id);
    const ext = prev && carry(moddle, prev, flow, `flow ${flow.id}`, lossy);
    if (ext) flow.ext = structuredClone(ext);
  }
  const baseLanes = byId(base.lanes);
  for (const lane of graph.lanes ?? []) {
    const ext = baseLanes.get(lane.id)?.ext;
    if (ext) lane.ext = structuredClone(ext);
  }
  for (const { key } of ROOT_LISTS) {
    const baseRoots = byId(base[key]);
    for (const root of graph[key] ?? []) {
      const ext = baseRoots.get(root.id)?.ext;
      if (ext) root.ext = structuredClone(ext);
    }
  }
  const basePools = byId(base.pools);
  for (const pool of graph.pools ?? []) {
    const prev = basePools.get(pool.id);
    if (!prev) continue;
    if (prev.ext) pool.ext = structuredClone(prev.ext);
    if (!pool.blackBox) {
      if (prev.processExt) pool.processExt = structuredClone(prev.processExt);
      if (prev.processId) pool.processId = prev.processId;
    } else if (prev.processExt || prev.processId) {
      lossy.push(`pool ${pool.id}: process data dropped, the pool became a black box`);
    }
  }

  // The process follows its pool; when that pool is gone the data goes to the process's new home.
  const baseHome = base.pools?.find((pool) => !pool.blackBox);
  const processExt = baseHome ? baseHome.processExt : base.process.ext;
  const homeMoved = !baseHome || !graph.pools?.some((pool) => pool.id === baseHome.id);
  if (processExt && homeMoved) {
    const home = graph.pools?.find((pool) => !pool.blackBox);
    if (home && !home.processExt) home.processExt = structuredClone(processExt);
    else if (home) lossy.push(`process ${graph.process.id}: engine data dropped, its pool ${home.id} has its own`);
    else graph.process.ext = structuredClone(processExt);
  }
  // The process id (what an engine deploys it under) travels the same way.
  const processId = baseHome ? baseHome.processId : base.process.processId;
  if (processId && homeMoved) {
    const home = graph.pools?.find((pool) => !pool.blackBox);
    if (home && !home.processId) home.processId = processId;
    else if (home) lossy.push(`process ${graph.process.id}: id ${processId} not kept, its pool ${home.id} has its own`);
    else graph.process.processId = processId;
  }
  if (base.collaborationExt) graph.collaborationExt = structuredClone(base.collaborationExt);
  if (base.definitions) graph.definitions = structuredClone(base.definitions);
  if (base.docAttrs) graph.docAttrs = structuredClone(base.docAttrs);
  if (base.target) graph.target = base.target;
  return { graph, lossy };
}
