import { isActivity, issue, type RuleContext } from './context';

export function checkBoundaries(ctx: RuleContext): void {
  const { issues, elements, elementById } = ctx;

  // 5. Boundary events attach to an activity and name a trigger.
  for (const element of elements) {
    if (element.type !== 'bpmn:BoundaryEvent') continue;
    if (element.attachedTo === undefined) {
      issues.push(
        issue('boundary-bad-host', 'error', `${element.id} has no attachedTo host`, {
          elementId: element.id,
        }),
      );
    } else {
      const host = elementById.get(element.attachedTo);
      if (host && !isActivity(host.type)) {
        issues.push(
          issue(
            'boundary-bad-host',
            'error',
            `${element.id} is attached to ${host.type} ${host.id}, not a task or subprocess`,
            { elementId: element.id },
          ),
        );
      }
    }
    if (element.eventDefinition === undefined) {
      issues.push(
        issue('boundary-no-trigger', 'warning', `${element.id} has no boundary trigger`, {
          elementId: element.id,
        }),
      );
    }
    if (element.eventDefinition === 'error' && element.cancelActivity === false) {
      issues.push(
        issue(
          'boundary-error-cancel',
          'error',
          `${element.id} error boundary must interrupt its host`,
          { elementId: element.id },
        ),
      );
    }
  }
}
