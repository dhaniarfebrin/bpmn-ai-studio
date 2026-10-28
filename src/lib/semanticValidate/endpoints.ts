import { issue, type RuleContext } from './context';

export function checkEndpoints(ctx: RuleContext): void {
  const { issues, elements, flows, pools, elementIds, poolIds } = ctx;

  // 2. Endpoints that cannot resolve. Normalize repairs most of these; running
  // this validator after normalize still catches graphs assembled by import or
  // by hand, and the pre-normalize selfcheck exercises the rules directly.
  for (const flow of flows) {
    const fromParticipant = poolIds.has(flow.from);
    const toParticipant = poolIds.has(flow.to);
    if (!elementIds.has(flow.from) && !fromParticipant) {
      issues.push(
        issue('dangling-ref', 'error', `flow ${flow.id} source ${flow.from} is not an element`, {
          flowId: flow.id,
        }),
      );
    }
    if (!elementIds.has(flow.to) && !toParticipant) {
      issues.push(
        issue('dangling-ref', 'error', `flow ${flow.id} target ${flow.to} is not an element`, {
          flowId: flow.id,
        }),
      );
    }
    if ((fromParticipant || toParticipant) && (flow.kind ?? 'sequence') !== 'message') {
      issues.push(
        issue(
          'participant-flow-kind',
          'error',
          `flow ${flow.id} connects a participant but is not a message flow`,
          { flowId: flow.id },
        ),
      );
    }
    if ((fromParticipant || toParticipant) && pools.length < 2) {
      issues.push(
        issue(
          'participant-flow-single-pool',
          'error',
          `flow ${flow.id} connects a participant in a single-pool diagram; not supported`,
          { flowId: flow.id },
        ),
      );
    }
  }
  for (const element of elements) {
    if (element.attachedTo !== undefined && !elementIds.has(element.attachedTo)) {
      issues.push(
        issue(
          'dangling-ref',
          'error',
          `${element.id} is attached to missing element ${element.attachedTo}`,
          { elementId: element.id },
        ),
      );
    }
    if (element.subprocessId !== undefined && !elementIds.has(element.subprocessId)) {
      issues.push(
        issue(
          'dangling-ref',
          'error',
          `${element.id} has missing subprocess ${element.subprocessId}`,
          { elementId: element.id },
        ),
      );
    }
  }
}
