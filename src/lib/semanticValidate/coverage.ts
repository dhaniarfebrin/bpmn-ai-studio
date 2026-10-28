import { ARTIFACT_TYPES } from '../graphSchema';
import { issue, type RuleContext } from './context';

export function checkCoverage(ctx: RuleContext): void {
  const { graph, issues, elements, pools, lanes } = ctx;

  // 3. Start/end coverage. A pool with only artifacts is empty by this rule;
  // otherwise each non-empty process or pool needs one start. Multiple starts
  // are legal BPMN, so they stay a warning.
  // Only process-level nodes count: a subprocess has its own start/end scope.
  const controlElements = elements.filter(
    (element) => !ARTIFACT_TYPES[element.type] && element.subprocessId === undefined,
  );
  const startCount = (list: typeof elements) =>
    list.filter((element) => element.type === 'bpmn:StartEvent').length;
  const endCount = (list: typeof elements) =>
    list.filter((element) => element.type === 'bpmn:EndEvent').length;

  const coverageFor = (list: typeof elements, scope: string) => {
    if (list.length === 0) return;
    if (startCount(list) === 0) {
      // BPMN permits a process with no Start Event; its no-incoming-flow nodes
      // act as implicit starts. Warn instead of blocking a valid imported model.
      issues.push(issue('no-start', 'warning', `${scope} has no start event`));
    } else if (startCount(list) > 1) {
      issues.push(
        issue('multiple-start', 'warning', `${scope} has ${startCount(list)} start events`),
      );
    }
    if (endCount(list) === 0) {
      issues.push(issue('no-end', 'warning', `${scope} has no end event`));
    }
  };

  const lanePool = new Map<string, string>();
  for (const lane of lanes) {
    if (lane.poolId !== undefined) lanePool.set(lane.id, lane.poolId);
  }
  const usePools = pools.length > 0 && lanePool.size > 0;

  if (usePools) {
    for (const pool of pools) {
      const poolElements = controlElements.filter((element) => {
        if (element.laneId === undefined) return false;
        return lanePool.get(element.laneId) === pool.id;
      });
      coverageFor(poolElements, `pool ${pool.name || pool.id}`);
    }
  } else {
    coverageFor(controlElements, `process ${graph.process.id}`);
  }
}
