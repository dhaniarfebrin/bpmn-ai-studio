import { is, type Node } from './entryIds';

/**
 * Our own Camunda 7 checks. `bpmnlint-plugin-camunda-compat` has one C7 rule (history time to
 * live), so the mistakes that make a Camunda 7 deploy fail or a job stall are covered here: a step
 * without an implementation, an external task without a topic, a call activity without a called
 * element, a timer or retry cycle the engine cannot read, a multi-instance without a collection.
 * They read the live moddle tree and need no rule cache. Like the plugin they skip processes that
 * are not executable.
 */

export interface C7Finding {
  /** The diagram element the finding is about (the owner of a nested timer, loop or retry cycle). */
  node: Node;
  code: C7Code;
  entryIds: string[];
  /** The English fallback text. */
  message: string;
  params: Record<string, string>;
}

export const C7_CODES = [
  'c7.implementationRequired',
  'c7.externalTopicRequired',
  'c7.calledElementRequired',
  'c7.timerValueRequired',
  'c7.timerValueInvalid',
  'c7.retryCycleInvalid',
  'c7.multiInstanceCollectionRequired',
] as const;
export type C7Code = (typeof C7_CODES)[number];

/** A wrong retry cycle only changes how a failed job is retried; the rest stop a deploy or a run. */
export const C7_SEVERITY: Record<C7Code, 'error' | 'warn'> = {
  'c7.implementationRequired': 'error',
  'c7.externalTopicRequired': 'error',
  'c7.calledElementRequired': 'error',
  'c7.timerValueRequired': 'error',
  'c7.timerValueInvalid': 'error',
  'c7.retryCycleInvalid': 'warn',
  'c7.multiInstanceCollectionRequired': 'error',
};

const isBlank = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const bodyOf = (expression: unknown): string => text((expression as { body?: unknown } | undefined)?.body);
const listOf = (node: Node | undefined, name: string): Node[] => {
  const value = node?.get(name);
  return Array.isArray(value) ? (value as Node[]) : [];
};
const extensionsOf = (node: Node, type: string): Node[] => listOf(node.get('extensionElements') as Node | undefined, 'values').filter((entry) => is(entry, type));

// ---- timers and retry cycles ----------------------------------------------------------------

// A JUEL expression is resolved at run time, so its value cannot be checked.
const EXPRESSION = /^[#$]\{[\s\S]*\}$/;
const DURATION = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const REPEAT = /^R\d*$/;
// Quartz cron: six or seven fields.
const CRON = /^\S+(\s+\S+){5,6}$/;

const TIMER_VALID: Record<'timeDuration' | 'timeDate' | 'timeCycle', (value: string) => boolean> = {
  timeDuration: (value) => DURATION.test(value),
  timeDate: (value) => DATE_TIME.test(value),
  timeCycle: (value) => {
    const parts = value.split('/');
    if (REPEAT.test(parts[0]) && parts.length === 2) return DURATION.test(parts[1]);
    if (REPEAT.test(parts[0]) && parts.length === 3) return DATE_TIME.test(parts[1]) && DURATION.test(parts[2]);
    return CRON.test(value);
  },
};
const TIMER_TYPES = Object.keys(TIMER_VALID) as (keyof typeof TIMER_VALID)[];

// `R3/PT10M`, a list of durations `PT5M,PT10M`, or an expression.
function retryCycleValid(value: string): boolean {
  if (EXPRESSION.test(value)) return true;
  if (value.startsWith('R')) {
    const [repeat, duration, ...rest] = value.split('/');
    return REPEAT.test(repeat) && rest.length === 0 && duration !== undefined && DURATION.test(duration);
  }
  return value.split(',').every((part) => DURATION.test(part.trim()));
}

// ---- walking --------------------------------------------------------------------------------

function* flowNodes(container: Node): Generator<Node> {
  for (const child of listOf(container, 'flowElements')) {
    yield child;
    if (is(child, 'bpmn:SubProcess')) yield* flowNodes(child);
  }
}

const hasImplementation = (node: Node): boolean =>
  ['camunda:class', 'camunda:expression', 'camunda:delegateExpression', 'camunda:type'].some((name) => !isBlank(node.get(name))) ||
  (is(node, 'bpmn:BusinessRuleTask') && !isBlank(node.get('camunda:decisionRef'))) ||
  extensionsOf(node, 'camunda:Connector').length > 0;

function activityFindings(node: Node, name: string): C7Finding[] {
  const found: C7Finding[] = [];
  const base = { node, params: { element: name } };
  if (is(node, 'bpmn:ServiceTask') || is(node, 'bpmn:SendTask') || is(node, 'bpmn:BusinessRuleTask')) {
    if (!hasImplementation(node)) {
      found.push({
        ...base,
        code: 'c7.implementationRequired',
        entryIds: ['implementationType'],
        message: `"${name}" has no implementation: set a Java class, an expression, a delegate expression, an external topic or a connector.`,
      });
    } else if (text(node.get('camunda:type')).toLowerCase() === 'external' && isBlank(node.get('camunda:topic'))) {
      found.push({
        ...base,
        code: 'c7.externalTopicRequired',
        entryIds: ['externalTopic'],
        message: `"${name}" is an external task without a topic.`,
      });
    }
  }
  if (is(node, 'bpmn:CallActivity') && isBlank(node.get('calledElement')) && isBlank(node.get('camunda:caseRef'))) {
    found.push({
      ...base,
      code: 'c7.calledElementRequired',
      // The panel shows the called element field only once the attribute exists, even when blank.
      entryIds: [node.get('calledElement') === undefined ? 'calledElementType' : 'calledElement'],
      message: `"${name}" does not say which process it calls.`,
    });
  }
  return found;
}

function timerFindings(owner: Node, timer: Node, name: string): C7Finding[] {
  const defined = TIMER_TYPES.filter((type) => timer.get(type) !== undefined && timer.get(type) !== null);
  const filled = defined.filter((type) => bodyOf(timer.get(type)) !== '');
  const base = { node: owner, params: { element: name } };
  if (filled.length === 0) {
    return [
      {
        ...base,
        code: 'c7.timerValueRequired',
        entryIds: [defined.length === 0 ? 'timerEventDefinitionType' : 'timerEventDefinitionValue'],
        message: `The timer of "${name}" has no time set.`,
      },
    ];
  }
  const type = filled[0];
  const value = bodyOf(timer.get(type));
  if (EXPRESSION.test(value) || TIMER_VALID[type](value)) return [];
  return [
    {
      ...base,
      code: 'c7.timerValueInvalid',
      entryIds: ['timerEventDefinitionValue'],
      params: { ...base.params, timerType: type, value },
      message: `The timer of "${name}" has a ${type.replace('time', '').toLowerCase()} the engine cannot read: ${value}`,
    },
  ];
}

function multiInstanceFindings(owner: Node, loop: Node, name: string): C7Finding[] {
  const hasCount = bodyOf(loop.get('loopCardinality')) !== '';
  const hasCollection = !isBlank(loop.get('camunda:collection')) || !isBlank(loop.get('loopDataInputRef'));
  if (hasCount || hasCollection) return [];
  return [
    {
      node: owner,
      code: 'c7.multiInstanceCollectionRequired',
      entryIds: ['collection'],
      params: { element: name },
      message: `"${name}" repeats without a collection or a loop cardinality.`,
    },
  ];
}

// The panel has a retry cycle field for an async step and for a timer event only.
const hasRetryEntry = (node: Node): boolean =>
  ['camunda:async', 'camunda:asyncBefore', 'camunda:asyncAfter'].some((name) => node.get(name) === true) ||
  listOf(node, 'eventDefinitions').some((definition) => is(definition, 'bpmn:TimerEventDefinition'));

function retryFindings(node: Node, name: string): C7Finding[] {
  return extensionsOf(node, 'camunda:FailedJobRetryTimeCycle').flatMap((cycle) => {
    const value = text(cycle.get('body'));
    if (value !== '' && retryCycleValid(value)) return [];
    return [
      {
        node,
        code: 'c7.retryCycleInvalid' as const,
        entryIds: hasRetryEntry(node) ? ['retryTimeCycle'] : [],
        params: { element: name, value },
        message: `The retry time cycle of "${name}" is not valid: ${value || '(empty)'}`,
      },
    ];
  });
}

/** Findings of every executable process in `definitions`; nothing for another engine. */
export function c7Findings(definitions: Node, nameOf: (node: Node) => string): C7Finding[] {
  const found: C7Finding[] = [];
  for (const root of listOf(definitions, 'rootElements')) {
    if (!is(root, 'bpmn:Process') || !root.get('isExecutable')) continue;
    for (const node of flowNodes(root)) {
      const name = nameOf(node);
      found.push(...activityFindings(node, name), ...retryFindings(node, name));
      for (const definition of listOf(node, 'eventDefinitions')) {
        if (is(definition, 'bpmn:TimerEventDefinition')) found.push(...timerFindings(node, definition, name));
      }
      const loop = node.get('loopCharacteristics') as Node | undefined;
      if (loop && is(loop, 'bpmn:MultiInstanceLoopCharacteristics')) found.push(...multiInstanceFindings(node, loop, name));
    }
  }
  return found;
}
