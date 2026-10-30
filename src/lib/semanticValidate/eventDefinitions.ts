import { issue, type RuleContext } from './context';

const EVENT_TYPES: Record<string, true> = {
  'bpmn:StartEvent': true,
  'bpmn:EndEvent': true,
  'bpmn:IntermediateThrowEvent': true,
  'bpmn:IntermediateCatchEvent': true,
  'bpmn:BoundaryEvent': true,
};

const ALLOWED_DEFINITIONS: Record<string, Record<string, true>> = {
  'bpmn:StartEvent': {
    message: true,
    timer: true,
    signal: true,
    conditional: true,
  },
  'bpmn:EndEvent': {
    message: true,
    signal: true,
    error: true,
    escalation: true,
    terminate: true,
    compensate: true,
    cancel: true,
  },
  'bpmn:IntermediateThrowEvent': {
    message: true,
    signal: true,
    escalation: true,
    link: true,
    compensate: true,
  },
  'bpmn:IntermediateCatchEvent': {
    message: true,
    timer: true,
    signal: true,
    conditional: true,
    link: true,
  },
  'bpmn:BoundaryEvent': {
    message: true,
    timer: true,
    signal: true,
    error: true,
    escalation: true,
    conditional: true,
    compensate: true,
    cancel: true,
  },
};

const EVENT_SUBPROCESS_START_DEFINITIONS: Record<string, true> = {
  message: true,
  timer: true,
  signal: true,
  error: true,
  escalation: true,
  conditional: true,
  compensate: true,
};

export function checkEventDefinitions(ctx: RuleContext): void {
  const { issues, elements, elementById } = ctx;

  // 4. Event definition matrix. A definition on a non-event is always invalid;
  // a valid definition on the wrong event kind is just as broken.
  for (const element of elements) {
    if (element.eventDefinition === undefined) continue;
    if (!EVENT_TYPES[element.type]) {
      issues.push(
        issue(
          'invalid-event-def',
          'error',
          `${element.id} is ${element.type} and cannot carry an event definition`,
          { elementId: element.id },
        ),
      );
      continue;
    }
    const parent =
      element.subprocessId === undefined ? undefined : elementById.get(element.subprocessId);
    const eventSubprocessStart =
      element.type === 'bpmn:StartEvent' && parent?.triggeredByEvent === true;
    const allowed = eventSubprocessStart
      ? EVENT_SUBPROCESS_START_DEFINITIONS
      : ALLOWED_DEFINITIONS[element.type];
    if (!allowed[element.eventDefinition]) {
      issues.push(
        issue(
          'invalid-event-def',
          'error',
          `${element.id} cannot be a ${element.eventDefinition} ${element.type.replace('bpmn:', '')}`,
          { elementId: element.id },
        ),
      );
    }
    if (element.eventDefinition === 'cancel' && element.type === 'bpmn:EndEvent') {
      const host = element.subprocessId === undefined ? undefined : elementById.get(element.subprocessId);
      if (host?.type !== 'bpmn:Transaction') {
        issues.push(
          issue('cancel-outside-transaction', 'error', `${element.id} cancel end event must be inside a transaction`, {
            elementId: element.id,
          }),
        );
      }
    }
    if (element.eventDefinition === 'timer' && !element.timer?.value?.trim()) {
      issues.push(
        issue('timer-no-detail', 'warning', `${element.id} timer has no duration/date/cycle`, {
          elementId: element.id,
        }),
      );
    }
    if (
      element.eventDefinition === 'conditional' &&
      !element.attributes?.condition?.trim()
    ) {
      issues.push(
        issue(
          'conditional-no-condition',
          'warning',
          `${element.id} conditional event has no condition`,
          { elementId: element.id },
        ),
      );
    }
    if (element.eventDefinition !== 'timer' && element.timer !== undefined) {
      issues.push(
        issue(
          'timer-without-definition',
          'error',
          `${element.id} has timer details but is not a timer event`,
          { elementId: element.id },
        ),
      );
    }
  }
}
