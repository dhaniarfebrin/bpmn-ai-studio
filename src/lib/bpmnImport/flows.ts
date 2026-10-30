import type { RichGraphFlow } from '../richGraphSchema';
import type { ImportContext } from './context';
import { documentationOf } from './documentation';
import { ref, refId, text } from './xml';

/** Resolves raw flows into sequence, message and association flows and checks default flows. */
export function buildFlows(ctx: ImportContext) {
  const {
    fail,
    skip,
    pools,
    lanes,
    elements,
    flows,
    rawFlows,
    elementById,
    skippedIds,
    skippedFlowIds,
    defaultFlows,
  } = ctx;
  const elementPool = new Map<string, string | undefined>();
  const lanePool = new Map(
    lanes
      .filter((lane) => lane.poolId !== undefined)
      .map((lane) => [lane.id, lane.poolId] as const),
  );
  for (const element of elements) {
    elementPool.set(
      element.id,
      element.laneId === undefined ? undefined : lanePool.get(element.laneId),
    );
  }

  const poolIds = new Set(pools.map((pool) => pool.id));
  for (const raw of rawFlows) {
    const id = raw.element.id;
    if (!id) {
      fail(`${raw.kind} flow has no id`);
      continue;
    }
    const from = refId(raw.element, 'sourceRef');
    const to = refId(raw.element, 'targetRef');
    if (!from || !to) {
      fail(`${raw.kind} flow ${id} has an unresolved endpoint`);
      continue;
    }
    if (skippedIds.has(from) || skippedIds.has(to)) {
      skip(
        raw.element,
        `references skipped element ${skippedIds.has(from) ? from : to}`,
        skippedFlowIds,
      );
      continue;
    }
    const fromIsPool = poolIds.has(from);
    const toIsPool = poolIds.has(to);
    if (fromIsPool || toIsPool) {
      if (raw.kind !== 'message') {
        fail(`${raw.kind} flow ${id} connects a participant; only message flows may do that`);
        continue;
      }
      if (pools.length < 2) {
        fail(`message flow ${id} targets a participant in a single-pool diagram; not supported`);
        continue;
      }
    }
    if ((!fromIsPool && !elementById.has(from)) || (!toIsPool && !elementById.has(to))) {
      fail(`${raw.kind} flow ${id} references a missing element`);
      continue;
    }
    if (raw.kind === 'sequence') {
      const scopeOf = (id: string): string => {
        const element = elementById.get(id);
        if (!element) return '';
        // A boundary event has no subprocessId of its own; it lives in its host's scope.
        const containerId =
          element.type === 'bpmn:BoundaryEvent' && element.attachedTo
            ? elementById.get(element.attachedTo)?.subprocessId
            : element.subprocessId;
        return containerId ?? '';
      };
      const fromScope = scopeOf(from);
      const toScope = scopeOf(to);
      if (fromScope !== toScope) {
        fail(`sequence flow ${id} crosses a subprocess boundary`);
        continue;
      }
      if (fromIsPool || toIsPool) {
        fail(`sequence flow ${id} cannot connect a participant`);
        continue;
      }
      const fromPool = elementPool.get(from);
      const toPool = elementPool.get(to);
      if (fromPool !== undefined && toPool !== undefined && fromPool !== toPool) {
        fail(`sequence flow ${id} crosses pools; use a message flow`);
        continue;
      }
    }
    if (raw.kind === 'message' && !fromIsPool && !toIsPool) {
      const fromPool = elementPool.get(from);
      const toPool = elementPool.get(to);
      if (fromPool !== undefined && toPool !== undefined && fromPool === toPool) {
        fail(`message flow ${id} connects elements in the same pool`);
        continue;
      }
    }
    const condition = ref(raw.element, 'conditionExpression');
    const { description, keep } = documentationOf(raw.element);
    const ext = ctx.residual.of(raw.element, undefined, keep);
    const messageId = raw.kind === 'message' ? refId(raw.element, 'messageRef') : undefined;
    const flow: RichGraphFlow = {
      id,
      from,
      to,
      kind: raw.kind,
      ...(text(raw.element, 'name') ? { label: text(raw.element, 'name') } : {}),
      ...(condition?.body && typeof condition.body === 'string'
        ? { condition: condition.body }
        : {}),
      ...(defaultFlows.has(id) ? { default: true } : {}),
      ...(description === undefined ? {} : { description }),
      ...(messageId === undefined ? {} : { ref: messageId }),
      ...(ext ? { ext } : {}),
    };
    if (flows.some((existing) => existing.id === id)) {
      fail(`duplicate flow id ${id}`);
      continue;
    }
    flows.push(flow);
  }

  for (const flowId of defaultFlows) {
    if (!flows.some((flow) => flow.id === flowId) && !skippedFlowIds.has(flowId)) {
      fail(`default flow ${flowId} does not exist`);
    }
  }
}
