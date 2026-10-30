import { alignContainerIds } from './containerIds';
import { extMismatches } from './extDigest';
import { diffGraphs, type GraphOp } from './graphDiff';
import { importBpmnXml } from './bpmnImport';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';

// Diagnostic codes for an incremental apply that fell back to the full import.
export const FALLBACK = {
  unsupported: 'incremental-unsupported',
  mismatch: 'incremental-mismatch',
  threw: 'incremental-threw',
} as const;

export const FORCE_FULL_IMPORT_KEY = 'bpmn-studio.debug.forceFullImport';

// Kill switch: build-time env or runtime localStorage flag. Both reads are lazy
// so the module stays importable from Node.
export function incrementalApplyEnabled(): boolean {
  if (import.meta.env?.VITE_INCREMENTAL_APPLY === 'false') return false;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(FORCE_FULL_IMPORT_KEY) === '1') {
      return false;
    }
  } catch {
    // Storage can throw in private windows; treat as not forced.
  }
  return true;
}

// Reduces a graph to what BPMN XML can carry. stripForEdit already drops layout,
// attributes.custom, meta and the engine data (which is compared by digest, see extDigest).
// `description` is the documentation of every element, flow, lane, pool and the process, so it is
// kept. On top of that, these RichGraph fields have no BPMN XML representation and are dropped here:
//   - element attributes other than `condition` (assignee, inputs, outputs,
//     duration, system, trigger, branches)
//   - pool `role`
//   - lane `role` / `responsibilities`
// Values equal to the BPMN default are not stored by the importer, so they are dropped too.
// A TextAnnotation has no name in BPMN XML: the importer derives `name` from the
// text body, so only `text` (falling back to `name`, as the emitter does) is compared.
export function comparableGraph(graph: RichGraph): RichGraph {
  const g = stripForEdit(graph);
  for (const element of g.elements) {
    if (element.type === 'bpmn:TextAnnotation') {
      element.text = element.text ?? element.name;
      element.name = '';
    }
    // testBefore defaults to false in BPMN, and the importer always reports it.
    if (element.loop?.testBefore === false) delete element.loop.testBefore;
    const condition = element.attributes?.condition;
    element.attributes = condition === undefined ? undefined : { condition };
    if (element.isInterrupting === true) delete element.isInterrupting;
    if (element.instantiate === false) delete element.instantiate;
    if (element.eventGatewayType === 'Exclusive') delete element.eventGatewayType;
  }
  for (const pool of g.pools ?? []) delete pool.role;
  for (const lane of g.lanes ?? []) {
    delete lane.role;
    delete lane.responsibilities;
  }
  return g;
}

// `${kind} ${id}` for one op; the id is the element or flow the op acts on.
export function describeOp(op: GraphOp): string {
  const id =
    op.kind === 'create-element' ? op.element.id : op.kind === 'create-flow' ? op.flow.id : op.id;
  return `${op.kind} ${id}`;
}

// Semantic differences between the live canvas XML and the graph it should show.
// Empty array means the canvas matches.
export async function semanticMismatches(liveXml: string, target: RichGraph): Promise<string[]> {
  const { graph: live } = await importBpmnXml(liveXml);
  return semanticGraphMismatches(live, target);
}

// The same comparison for a canvas graph that is already imported. The engine data (`ext` and the
// graph-level slots) is compared by digest on top of that: a canvas that lost or changed it
// (the incremental path copies elements through bpmn-js, whose behaviors may rewrite extensions)
// does not match, and the caller falls back to a full render.
export function semanticGraphMismatches(live: RichGraph, target: RichGraph): string[] {
  const normalized = (g: RichGraph) => normalizeRichGraph(g).graph;
  const liveNormalized = normalized(alignContainerIds(live, target));
  const targetNormalized = normalized(target);
  return [
    ...diffGraphs(comparableGraph(liveNormalized), comparableGraph(targetNormalized)).ops.map(describeOp),
    ...extMismatches(liveNormalized, targetNormalized),
  ];
}
