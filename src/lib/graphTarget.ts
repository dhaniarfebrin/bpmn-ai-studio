import type { ExecutionTarget } from './bpmnModdle';
import type { RichGraph } from './richGraphSchema';

/** The execution target a diagram is written for; a graph without one is plain BPMN. */
export function graphTarget(graph: Pick<RichGraph, 'target'> | null | undefined): ExecutionTarget {
  return graph?.target ?? 'none';
}
