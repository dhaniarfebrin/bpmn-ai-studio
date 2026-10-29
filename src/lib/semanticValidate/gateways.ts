import { issue, type RuleContext } from './context';

const GATEWAY_TYPES: Record<string, true> = {
  'bpmn:ExclusiveGateway': true,
  'bpmn:ParallelGateway': true,
  'bpmn:InclusiveGateway': true,
  'bpmn:ComplexGateway': true,
  'bpmn:EventBasedGateway': true,
};

export function checkGateways(ctx: RuleContext): void {
  const { issues, elements, flows } = ctx;

  // 7. Gateways need both directions; a one-out exclusive/event-based gateway
  // has no decision to make and usually means a branch was dropped.
  for (const element of elements) {
    if (!GATEWAY_TYPES[element.type]) continue;
    const incoming = flows.filter(
      (flow) => flow.to === element.id && flow.kind !== 'association',
    ).length;
    const outgoing = flows.filter(
      (flow) => flow.from === element.id && flow.kind !== 'association',
    ).length;
    if (incoming === 0) {
      issues.push(
        issue('gateway-no-in', 'error', `${element.id} gateway has no incoming flow`, {
          elementId: element.id,
        }),
      );
    }
    if (outgoing === 0) {
      issues.push(
        issue('gateway-no-out', 'error', `${element.id} gateway has no outgoing flow`, {
          elementId: element.id,
        }),
      );
    } else if (
      outgoing === 1 &&
      // An exclusive gateway with several incoming flows is a merge: one way out is its job.
      ((element.type === 'bpmn:ExclusiveGateway' && incoming < 2) ||
        element.type === 'bpmn:EventBasedGateway')
    ) {
      issues.push(
        issue('degenerate-gateway', 'warning', `${element.id} gateway has one outgoing flow`, {
          elementId: element.id,
        }),
      );
    }
  }
}
