import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { CELL_SIZE } from './coordSystem';
import type { FullGraph, Node, Lane, Pool } from './graphSchema';

const SUPPORTED_TYPES = new Set([
  'bpmn:StartEvent', 'bpmn:EndEvent',
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway',
]);

type Side = 'top' | 'right' | 'bottom' | 'left';

function inferSide(
  src: { x: number; y: number },
  tgt: { x: number; y: number },
): Side {
  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

function pixelToLogical(px: number): number {
  return Math.round(px / CELL_SIZE);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function center(el: any): { x: number; y: number } {
  const { x, y, width, height } = el;
  return {
    x: pixelToLogical(x + width / 2),
    y: pixelToLogical(y + height / 2),
  };
}

export function extractGraph(modeler: BpmnModeler): FullGraph {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const registry = (modeler as any).get('elementRegistry');
  if (!registry) return { mode: 'full', explanation: '', nodes: [] };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all: any[] = registry.getAll();

  // Lanes
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const laneEls = all.filter((el: any) => el.businessObject?.$type === 'bpmn:Lane');
  const lanes: Lane[] = laneEls.map((el: any, i: number) => ({
    id: el.businessObject.id as string,
    name: (el.businessObject.name as string) ?? '',
    order: i,
  }));

  // Lane membership
  const nodeToLane = new Map<string, string>();
  for (const laneEl of laneEls) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const ref of (laneEl.businessObject.flowNodeRef ?? []) as any[]) {
      nodeToLane.set(ref.id, laneEl.businessObject.id);
    }
  }

  // Pools (participants)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const participantEls = all.filter((el: any) => el.businessObject?.$type === 'bpmn:Participant');
  const pools: Pool[] = participantEls.map((el: any) => ({
    id: el.businessObject.id as string,
    name: (el.businessObject.name as string) ?? '',
    laneIds: lanes.map(l => l.id),
  }));

  // Flow nodes
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodeEls = all.filter((el: any) => SUPPORTED_TYPES.has(el.businessObject?.$type));

  // Build center map first (for side inference)
  const centerMap = new Map<string, { x: number; y: number }>();
  for (const el of nodeEls) centerMap.set(el.businessObject.id, center(el));

  const nodes: Node[] = nodeEls.map((el: any) => {
    const bo = el.businessObject;
    const nodeId: string = bo.id;
    const c = centerMap.get(nodeId)!;
    const laneId = nodeToLane.get(nodeId);

    // Build side connections from outgoing flows
    const connections: Node['connections'] = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const conn of (el.outgoing ?? []) as any[]) {
      const targetId: string | undefined = conn.businessObject?.targetRef?.id;
      if (!targetId) continue;
      const tc = centerMap.get(targetId);
      if (!tc) continue;
      const side = inferSide(c, tc);
      // Only store first connection per side; rest become extraEdges
      if (!connections[side]) {
        connections[side] = { toId: targetId, kind: 'sequence' };
        const flowName: string | undefined = conn.businessObject?.name;
        if (flowName) connections[side]!.label = flowName;
      }
    }

    // extraEdges: outgoing flows whose side is already occupied
    const extraEdges: Array<{ toId: string; kind: 'sequence' | 'message' }> = [];
    const usedSides = new Set(Object.keys(connections));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const conn of (el.outgoing ?? []) as any[]) {
      const targetId: string | undefined = conn.businessObject?.targetRef?.id;
      if (!targetId) continue;
      const tc = centerMap.get(targetId);
      if (!tc) continue;
      const side = inferSide(c, tc);
      if (usedSides.has(side) && connections[side]?.toId !== targetId) {
          extraEdges.push({ toId: targetId, kind: 'sequence' as const });
      }
    }

    const node: Node = {
      id: nodeId,
      type: bo.$type as Node['type'],
      center: c,
      scale: 1.0,
      connections,
      ...(bo.name && { name: bo.name as string }),
      ...(laneId && { laneId }),
      ...(extraEdges.length && { extraEdges }),
    };
    return node;
  });

  return {
    mode: 'full',
    explanation: '',
    nodes,
    ...(lanes.length && { lanes }),
    ...(pools.length && { pools }),
  };
}
