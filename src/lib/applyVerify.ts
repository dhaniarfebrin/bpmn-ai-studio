import { alignContainerIds } from './containerIds';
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
// element descriptions, attributes.custom and meta. On top of that, these
// RichGraph fields have no BPMN XML representation and are dropped here:
//   - element attributes other than `condition` (assignee, inputs, outputs,
//     duration, system, trigger, branches)
//   - flow `description`
//   - pool `role` / `description`
//   - lane `role` / `responsibilities`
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
  }
  for (const flow of g.flows) delete flow.description;
  for (const pool of g.pools ?? []) {
    delete pool.role;
    delete pool.description;
  }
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

// The same comparison for a canvas graph that is already imported.
export function semanticGraphMismatches(live: RichGraph, target: RichGraph): string[] {
  const prepared = (g: RichGraph) => comparableGraph(normalizeRichGraph(g).graph);
  const liveSide = prepared(alignContainerIds(live, target));
  const targetSide = prepared(target);
  return diffGraphs(liveSide, targetSide).ops.map(describeOp);
}
