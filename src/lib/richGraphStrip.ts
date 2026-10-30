import { RichGraph } from './richGraphSchema';

type Bag = Record<string, unknown>;

const isBag = (value: unknown): value is Bag => typeof value === 'object' && value !== null && !Array.isArray(value);

// Engine data RichGraph keeps for the file's sake, never for the model: the opaque `ext` slots,
// the graph-level roots and attributes, the execution target, and the process id behind a pool.
const GRAPH_SLOTS = ['collaborationExt', 'definitions', 'docAttrs', 'target'];
const ITEM_SLOTS = ['ext', 'processExt', 'processId'];

function remove(bag: unknown, keys: string[]): boolean {
  if (!isBag(bag)) return false;
  let removed = false;
  for (const key of keys) {
    if (bag[key] === undefined) continue;
    delete bag[key];
    removed = true;
  }
  return removed;
}

/**
 * Removes every opaque-data slot from a graph, in place: `ext` of elements, flows, lanes, pools,
 * root elements (`messages`, `signals`, `errors`, `escalations`) and the process, `pool.processExt` and `pool.processId`, and the graph-level
 * `collaborationExt`, `definitions`, `docAttrs` and `target`. Works on untyped model output as
 * well as on a RichGraph. Returns whether anything was removed.
 */
export function dropOpaque(graph: unknown): boolean {
  if (!isBag(graph)) return false;
  let removed = remove(graph, GRAPH_SLOTS);
  removed = remove(graph.process, ITEM_SLOTS) || removed;
  for (const key of ['pools', 'lanes', 'elements', 'flows', 'messages', 'signals', 'errors', 'escalations']) {
    const items = graph[key];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      removed = remove(item, ITEM_SLOTS) || removed;
      // The model may nest lanes inside a pool; the parser hoists them later.
      if (key === 'pools' && isBag(item) && Array.isArray(item.lanes)) {
        for (const lane of item.lanes) removed = remove(lane, ITEM_SLOTS) || removed;
      }
    }
  }
  return removed;
}

/** The same for one edit-plan op: the element, flow, pool or lane it carries, and its patch. Returns the op. */
export function dropOpaqueFromOp<T>(op: T): T {
  if (isBag(op)) for (const key of ['element', 'flow', 'pool', 'lane', 'patch']) remove(op[key], ITEM_SLOTS);
  return op;
}

/**
 * Returns an edit-ready copy of the graph: layout and custom attributes are dropped, and edit
 * history is cleared. Descriptions are kept: they are the documentation of the diagram. Engine data
 * (see `dropOpaque`) is dropped too: the model never sees it. The input is
 * never mutated.
 */
export function stripForEdit(g: RichGraph): RichGraph {
  const graph = structuredClone(g);

  graph.meta = { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] };
  dropOpaque(graph);

  for (const element of graph.elements) {
    delete element.layout;
    if (element.attributes) delete element.attributes.custom;
  }

  const parsed = RichGraph.safeParse(graph);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue.path.join('.') || '(root)';
    throw new Error(`stripForEdit: invalid field "${field}": ${issue.message}`);
  }
  return parsed.data;
}
