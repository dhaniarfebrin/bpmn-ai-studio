import { issue, type RuleContext } from './context';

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
