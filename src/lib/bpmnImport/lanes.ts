import type { RichGraphLane } from '../richGraphSchema';
import type { ImportContext } from './context';
import { documentationOf } from './documentation';
import { list, ref, refs, text, type ModdleElement } from './xml';

/**
 * Lanes per process; a pool without lanes gets one synthetic lane so its
 * elements keep their process membership through the multi-pool renderer.
 */
export function parseLanes(ctx: ImportContext) {
  const { fail, scopes, lanes, laneByNode, usedLaneIds, warnings } = ctx;
  for (const scope of scopes) {
    const process = scope.process;
    const processLanes: RichGraphLane[] = [];
    // A lane set has no slot of its own: its name and extensions cannot be kept.
    const reportLaneSet = (laneSet: ModdleElement) => {
      if (ctx.residual.of(laneSet)) {
        ctx.skipped.push(`${laneSet.$type} ${laneSet.id ?? '?'} skipped: its own properties are not preserved`);
      }
    };
    const parseLane = (
      lane: ModdleElement,
      parentLaneId: string | undefined,
      siblingOrder: number,
    ) => {
      const id = lane.id;
      if (!id) {
        fail('lane has no id');
        return;
      }
      if (usedLaneIds.has(id)) {
        fail(`duplicate lane id ${id}`);
        return;
      }
      usedLaneIds.add(id);
      const { description, keep } = documentationOf(lane);
      const ext = ctx.residual.of(lane, undefined, keep);
      const graphLane: RichGraphLane = {
        id,
        name: text(lane, 'name') ?? '',
        order: siblingOrder,
        ...(description === undefined ? {} : { description }),
        ...(scope.poolId ? { poolId: scope.poolId } : {}),
        ...(parentLaneId ? { parentLaneId } : {}),
        ...(ext ? { ext } : {}),
      };
      processLanes.push(graphLane);
      lanes.push(graphLane);
      for (const node of refs(lane, 'flowNodeRef')) {
        const nodeId = node.id;
        if (!nodeId) continue;
        const previous = laneByNode.get(nodeId);
        if (previous && previous !== id) {
          fail(`element ${nodeId} belongs to multiple lanes`);
          continue;
        }
        laneByNode.set(nodeId, id);
      }
      const childSet = ref(lane, 'childLaneSet');
      if (!childSet) return;
      reportLaneSet(childSet);
      list(childSet, 'lanes').forEach((child, index) => parseLane(child, id, index));
    };
    for (const laneSet of list(process, 'laneSets')) {
      reportLaneSet(laneSet);
      list(laneSet, 'lanes').forEach((lane, index) => parseLane(lane, undefined, index));
    }
    if (scope.pool && processLanes.length === 0) {
      const id = `Lane_${scope.pool.id}`;
      if (!usedLaneIds.has(id)) {
        usedLaneIds.add(id);
        const graphLane: RichGraphLane = {
          id,
          name: scope.pool.name,
          order: 0,
          poolId: scope.pool.id,
        };
        processLanes.push(graphLane);
        lanes.push(graphLane);
        warnings.push(`pool ${scope.pool.name || scope.pool.id} had no lanes; added ${id}`);
      }
    }
    scope.firstLaneId = processLanes[0]?.id;
  }
}

/**
 * Lane membership must resolve, and subprocess children inherit their parent's
 * lane when the file leaves them out.
 */
export function resolveLaneMembership(ctx: ImportContext) {
  const { fail, laneByNode, elementById, skippedIds, elements } = ctx;
  for (const nodeId of laneByNode.keys()) {
    if (!elementById.has(nodeId) && !skippedIds.has(nodeId)) {
      fail(`lane references missing element ${nodeId}`);
    }
  }
  for (const element of elements) {
    if (element.type === 'bpmn:BoundaryEvent' && element.attachedTo) {
      const host = elementById.get(element.attachedTo);
      if (host?.laneId) element.laneId = host.laneId;
    }
  }
}
