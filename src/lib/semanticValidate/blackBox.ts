import { issue, type RuleContext } from './context';

// A black-box pool hides its process: no lane and no element may belong to it.
export function checkBlackBoxes(ctx: RuleContext): void {
  const { issues, pools, lanes, elements } = ctx;
  const boxes = new Set(pools.filter((pool) => pool.blackBox).map((pool) => pool.id));
  if (boxes.size === 0) return;
  const boxLanes = new Set<string>();
  for (const lane of lanes) {
    if (lane.poolId === undefined || !boxes.has(lane.poolId)) continue;
    boxLanes.add(lane.id);
    issues.push(
      issue('black-box-content', 'error', `pool ${lane.poolId} is a black box and cannot own lane ${lane.id}`),
    );
  }
  for (const element of elements) {
    if (element.laneId === undefined || !boxLanes.has(element.laneId)) continue;
    issues.push(
      issue('black-box-content', 'error', `element ${element.id} is inside a black box pool`, {
        elementId: element.id,
      }),
    );
  }
}
