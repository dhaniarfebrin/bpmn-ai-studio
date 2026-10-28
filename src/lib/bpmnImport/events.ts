import type { RichGraphElement } from '../richGraphSchema';
import type { ImportContext } from './context';
import { bodyText, list, ref, text, type ModdleElement } from './xml';

export function parseEventDefinition(
  ctx: ImportContext,
  raw: ModdleElement,
): {
  skipped?: true;
  eventDefinition?: RichGraphElement['eventDefinition'];
  linkName?: string;
  timer?: RichGraphElement['timer'];
  condition?: string;
} {
  const definitions = list(raw, 'eventDefinitions');
  if (definitions.length > 1) {
    ctx.fail(`${raw.id ?? '?'} has ${definitions.length} event definitions; only one is supported`);
    return {};
  }
  const definition = definitions[0];
  if (!definition) return {};
  switch (definition.$type) {
    case 'bpmn:MessageEventDefinition':
      return { eventDefinition: 'message' };
    case 'bpmn:TimerEventDefinition': {
      const duration = bodyText(ref(definition, 'timeDuration'));
      const date = bodyText(ref(definition, 'timeDate'));
      const cycle = bodyText(ref(definition, 'timeCycle'));
      if (duration) return { eventDefinition: 'timer', timer: { type: 'duration', value: duration } };
      if (date) return { eventDefinition: 'timer', timer: { type: 'date', value: date } };
      if (cycle) return { eventDefinition: 'timer', timer: { type: 'cycle', value: cycle } };
      return { eventDefinition: 'timer' };
    }
    case 'bpmn:LinkEventDefinition':
      return { eventDefinition: 'link', linkName: text(definition, 'name') };
    case 'bpmn:SignalEventDefinition':
      return { eventDefinition: 'signal' };
    case 'bpmn:ErrorEventDefinition':
      return { eventDefinition: 'error' };
    case 'bpmn:EscalationEventDefinition':
      return { eventDefinition: 'escalation' };
    case 'bpmn:TerminateEventDefinition':
      return { eventDefinition: 'terminate' };
    case 'bpmn:CompensateEventDefinition':
      return { eventDefinition: 'compensate' };
    case 'bpmn:ConditionalEventDefinition':
      return {
        eventDefinition: 'conditional',
        condition: bodyText(ref(definition, 'condition')),
      };
    default:
      ctx.skip(
        raw,
        `unsupported event definition ${definition.$type.replace('bpmn:', '')}`,
        ctx.skippedIds,
      );
      return { skipped: true };
  }
}

export function parseLoop(ctx: ImportContext, raw: ModdleElement): RichGraphElement['loop'] {
  const loop = ref(raw, 'loopCharacteristics');
  if (!loop) return undefined;
  if (loop.$type === 'bpmn:StandardLoopCharacteristics') {
    const maximum = loop.loopMaximum;
    return {
      type: 'standard',
      ...(bodyText(ref(loop, 'loopCondition'))
        ? { condition: bodyText(ref(loop, 'loopCondition')) }
        : {}),
      ...(typeof loop.testBefore === 'boolean' ? { testBefore: loop.testBefore } : {}),
      ...(typeof maximum === 'number' ? { maximum } : {}),
    };
  }
  if (loop.$type === 'bpmn:MultiInstanceLoopCharacteristics') {
    return {
      type: loop.isSequential === true || loop.isSequential === 'true' ? 'sequential' : 'parallel',
      ...(bodyText(ref(loop, 'loopCardinality'))
        ? { cardinality: bodyText(ref(loop, 'loopCardinality')) }
        : {}),
      ...(bodyText(ref(loop, 'completionCondition'))
        ? { completionCondition: bodyText(ref(loop, 'completionCondition')) }
        : {}),
    };
  }
  ctx.fail(`${raw.id ?? '?'} uses unsupported loop characteristics`);
  return undefined;
}
