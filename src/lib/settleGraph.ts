import { fillPlaceholders } from './enginePlaceholders';
import { normalizeRichGraph, type IdRename, type NormalizeWarning } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';

export interface SettledGraph {
  /** The graph the canvas shows: normalized, with the engine placeholders any repair left empty. */
  graph: RichGraph;
  warnings: NormalizeWarning[];
  /** User Tasks that took another id and left no User Task behind under the old one: their form follows. */
  taskMoves: IdRename[];
  /** An id changed or a root was added: what is stored under the old graph is out of date. */
  renamed: boolean;
}

/**
 * The one graph to store, draw and diff. The canvas is drawn from a normalized copy (`buildDiagramXml`), so
 * whatever is stored must be that copy: else the canvas and the store name the same task differently
 * and everything keyed by element id (forms, selection) misses it.
 * `fill` false leaves a created root without placeholders: for a graph the canvas is drawn from as it is,
 * where the stored graph must equal what the draw makes of it.
 */
export function settleGraph(source: RichGraph, fill = true): SettledGraph {
  const { graph, warnings, renames } = normalizeRichGraph(source);
  const isUserTask = (id: string) => graph.elements.some((e) => e.id === id && e.type === 'bpmn:UserTask');
  const taskMoves = renames.filter(({ from, to }) => isUserTask(to) && !isUserTask(from));
  // A created root may need a value the engine requires (the model's graph was filled before the repair);
  // nothing else changes on a graph that was already filled.
  const created = fill && warnings.some((warning) => warning.code === 'ref-created');
  return { graph: created ? fillPlaceholders(graph).graph : graph, warnings, taskMoves, renamed: renames.length > 0 || created };
}
