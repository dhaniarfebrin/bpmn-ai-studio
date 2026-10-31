import type { RichGraphElement } from '../richGraphSchema';
import type { ImportContext } from './context';
import { bodyText, list, ref, refId, text, type ModdleElement } from './xml';

const refOf = (definition: ModdleElement, prop: string): { ref?: string } => {
  const id = refId(definition, prop);
  return id === undefined ? {} : { ref: id };
};

export function parseEventDefinition(
  ctx: ImportContext,
  raw: ModdleElement,
): {
  skipped?: true;
  eventDefinition?: RichGraphElement['eventDefinition'];
  ref?: string;
  linkName?: string;
  timer?: RichGraphElement['timer'];
  condition?: string;
} {
  const definitions = list(raw, 'eventDefinitions');
  if (definitions.length > 1) {
    // A multiple or parallel multiple event: RichGraph holds one definition per event.
    ctx.skip(
      raw,
      `${definitions.length} event definitions (multiple or parallel multiple event) are not supported`,
      ctx.skippedIds,
    );
    return { skipped: true };
  }
  const definition = definitions[0];
  if (!definition) return {};
  switch (definition.$type) {
    case 'bpmn:MessageEventDefinition':
      return { eventDefinition: 'message', ...refOf(definition, 'messageRef') };
    case 'bpmn:TimerEventDefinition': {
      // An empty <timeCycle/> still says which kind of timer it is: keep the type with a blank value
      // (the schema wants a non-empty string), so a placeholder fills the right kind.
      const present = (
        [
          ['duration', 'timeDuration'],
          ['date', 'timeDate'],
          ['cycle', 'timeCycle'],
        ] as const
      ).flatMap(([type, prop]) => {
        const element = ref(definition, prop);
        return element ? [{ type, body: bodyText(element) }] : [];
      });
      const chosen = present.find((candidate) => candidate.body) ?? present[0];
      if (!chosen) return { eventDefinition: 'timer' };
      return { eventDefinition: 'timer', timer: { type: chosen.type, value: chosen.body || ' ' } };
    }
    case 'bpmn:LinkEventDefinition':
      return { eventDefinition: 'link', linkName: text(definition, 'name') };
    case 'bpmn:SignalEventDefinition':
      return { eventDefinition: 'signal', ...refOf(definition, 'signalRef') };
    case 'bpmn:ErrorEventDefinition':
      return { eventDefinition: 'error', ...refOf(definition, 'errorRef') };
    case 'bpmn:EscalationEventDefinition':
      return { eventDefinition: 'escalation', ...refOf(definition, 'escalationRef') };
    case 'bpmn:CancelEventDefinition':
      return { eventDefinition: 'cancel' };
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
