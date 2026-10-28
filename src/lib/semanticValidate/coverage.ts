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

  const checkCoverage = (list: typeof elements, scope: string) => {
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
      checkCoverage(poolElements, `pool ${pool.name || pool.id}`);
    }
  } else {
    checkCoverage(controlElements, `process ${graph.process.id}`);
  }
}

export function checkEventSubprocesses(ctx: RuleContext): void {
  const { issues, elements, flows } = ctx;

  // 3b. Event subprocesses: only a subprocess, one start event, no sequence flows.
  for (const element of elements) {
    if (element.triggeredByEvent === undefined || element.triggeredByEvent === false) continue;
    if (element.type !== 'bpmn:SubProcess') {
      issues.push(
        issue(
          'invalid-event-subprocess',
          'error',
          `${element.id} is ${element.type}; only bpmn:SubProcess can be an event subprocess`,
          { elementId: element.id },
        ),
      );
      continue;
    }
    const children = elements.filter((child) => child.subprocessId === element.id);
    const starts = children.filter((child) => child.type === 'bpmn:StartEvent');
    if (starts.length !== 1) {
      issues.push(
        issue(
          'event-subprocess-start',
          'error',
          `${element.id} event subprocess needs exactly one start event, found ${starts.length}`,
          { elementId: element.id },
        ),
      );
    } else if (starts[0].eventDefinition === undefined) {
      issues.push(
        issue(
          'event-subprocess-start',
          'error',
          `${element.id} event subprocess start needs a trigger definition`,
          { elementId: starts[0].id },
        ),
      );
    }
    for (const flow of flows) {
      if (flow.from !== element.id && flow.to !== element.id) continue;
      issues.push(
        issue(
          'event-subprocess-flow',
          'error',
          `${element.id} event subprocess cannot take sequence flow ${flow.id}`,
          { flowId: flow.id, elementId: element.id },
        ),
      );
    }
  }
}
