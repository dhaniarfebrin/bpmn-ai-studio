import { issue, isActivity, type RuleContext } from './context';

export function checkLoopMarkers(ctx: RuleContext): void {
  const { issues, elements } = ctx;

  // Loop/multi-instance markers belong on tasks and subprocesses.
  for (const element of elements) {
    if (element.loop === undefined) continue;
    if (!isActivity(element.type)) {
      issues.push(
        issue('invalid-loop', 'error', `${element.id} cannot carry a loop marker`, {
          elementId: element.id,
        }),
      );
    }
  }
}
