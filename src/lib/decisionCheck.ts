import { indexGraph } from './graphTopology';
import type { RichGraph } from './richGraphSchema';
import { isActivity } from './semanticValidate/context';

/**
 * A decision belongs to whoever did the work it judges: an Exclusive or Inclusive split whose incoming
 * steps all sit in one other lane of the same pool moves there. Cheap models get this wrong although the
 * prompt states it. A move that would empty a lane is skipped. Pure; changes `laneId` only.
 */
export function decisionsInStepLane(graph: RichGraph): RichGraph {
  const ix = indexGraph(graph);
  const elements = [...graph.elements];
  elements.forEach((gateway, i) => {
    if (gateway.type !== 'bpmn:ExclusiveGateway' && gateway.type !== 'bpmn:InclusiveGateway') return;
    if (!gateway.laneId || ix.outOf(gateway.id).length < 2) return;
    const sources = ix.intoOf(gateway.id).map((f) => ix.els.get(f.from));
    const step = sources[0];
    const lane = step?.laneId;
    if (!step || !lane || lane === gateway.laneId || ix.poolOf(step) !== ix.poolOf(gateway)) return;
    if (!sources.every((s) => s && isActivity(s.type) && s.laneId === lane)) return;
    // Checked against the moves made so far: two decisions must not empty a lane between them.
    if (!elements.some((e) => e.id !== gateway.id && e.laneId === gateway.laneId)) return;
    elements[i] = { ...gateway, laneId: lane };
  });
  return { ...graph, elements };
}
