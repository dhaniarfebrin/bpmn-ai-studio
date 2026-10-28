import { isActivity, issue, type RuleContext } from './context';

export function checkCompensation(ctx: RuleContext): void {
  const { issues, elements } = ctx;

  // Compensation activities are activities, not events or gateways.
  for (const element of elements) {
    if (!element.isForCompensation) continue;
    if (!isActivity(element.type)) {
      issues.push(
        issue(
          'compensation-not-activity',
          'error',
          `${element.id} is ${element.type}; only an activity can be a compensation handler`,
          { elementId: element.id },
        ),
      );
    }
  }
}
