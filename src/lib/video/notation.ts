import type { NodeType } from '../graphSchema';
import type { Chip, El, Tr } from './types';

/**
 * What each notation looks like in words. One registry entry per node type and per event definition, so a
 * notation the video does not know cannot break it: anything unlisted falls back to "{type label}: {name}".
 */

type EventDefinition = NonNullable<El['eventDefinition']>;

const typeKey = (type: string) => `video.type.${type.replace(/^bpmn:/, '')}`;

/** i18n key of the label of every node type. The notation test checks that each one exists. */
export const NODE_LABEL_KEY: Record<NodeType, string> = {
  'bpmn:StartEvent': typeKey('bpmn:StartEvent'),
  'bpmn:EndEvent': typeKey('bpmn:EndEvent'),
  'bpmn:Task': typeKey('bpmn:Task'),
  'bpmn:UserTask': typeKey('bpmn:UserTask'),
  'bpmn:ServiceTask': typeKey('bpmn:ServiceTask'),
  'bpmn:ScriptTask': typeKey('bpmn:ScriptTask'),
  'bpmn:ManualTask': typeKey('bpmn:ManualTask'),
  'bpmn:SendTask': typeKey('bpmn:SendTask'),
  'bpmn:ReceiveTask': typeKey('bpmn:ReceiveTask'),
  'bpmn:BusinessRuleTask': typeKey('bpmn:BusinessRuleTask'),
  'bpmn:ExclusiveGateway': typeKey('bpmn:ExclusiveGateway'),
  'bpmn:InclusiveGateway': typeKey('bpmn:InclusiveGateway'),
  'bpmn:ComplexGateway': typeKey('bpmn:ComplexGateway'),
  'bpmn:ParallelGateway': typeKey('bpmn:ParallelGateway'),
  'bpmn:EventBasedGateway': typeKey('bpmn:EventBasedGateway'),
  'bpmn:IntermediateThrowEvent': typeKey('bpmn:IntermediateThrowEvent'),
  'bpmn:IntermediateCatchEvent': typeKey('bpmn:IntermediateCatchEvent'),
  'bpmn:DataObjectReference': typeKey('bpmn:DataObjectReference'),
  'bpmn:SubProcess': typeKey('bpmn:SubProcess'),
  'bpmn:Transaction': typeKey('bpmn:Transaction'),
  'bpmn:AdHocSubProcess': typeKey('bpmn:AdHocSubProcess'),
  'bpmn:CallActivity': typeKey('bpmn:CallActivity'),
  'bpmn:BoundaryEvent': typeKey('bpmn:BoundaryEvent'),
  'bpmn:TextAnnotation': typeKey('bpmn:TextAnnotation'),
  'bpmn:DataStoreReference': typeKey('bpmn:DataStoreReference'),
  'bpmn:Group': typeKey('bpmn:Group'),
};

export const EVENT_LABEL_KEY: Record<EventDefinition, string> = {
  message: 'video.evt.message',
  timer: 'video.evt.timer',
  signal: 'video.evt.signal',
  error: 'video.evt.error',
  escalation: 'video.evt.escalation',
  conditional: 'video.evt.conditional',
  link: 'video.evt.link',
  terminate: 'video.evt.terminate',
  compensate: 'video.evt.compensate',
  cancel: 'video.evt.cancel',
};

const isEvent = (type: string) => type.endsWith('Event');

/** The element's type in words ("Service task", "Timer boundary event"); unknown types read as the raw type. */
export function labelFor(el: Pick<El, 'type' | 'eventDefinition'>, tr: Tr): string {
  const base = (NODE_LABEL_KEY as Record<string, string | undefined>)[el.type];
  const typeLabel = base ? tr(base) : el.type.replace(/^bpmn:/, '');
  const def = el.eventDefinition && EVENT_LABEL_KEY[el.eventDefinition];
  if (!def || !isEvent(el.type)) return typeLabel;
  return tr('video.evt.fmt', { def: tr(def), type: typeLabel });
}

/** The name, or the type label for an element nobody named. */
export const nameOrType = (el: Pick<El, 'type' | 'name' | 'eventDefinition'>, tr: Tr): string =>
  el.name.trim() || labelFor(el, tr);

const UNITS: [string, string][] = [
  ['Y', 'year'],
  ['M', 'month'],
  ['W', 'week'],
  ['D', 'day'],
];
const TIME_UNITS: [string, string][] = [
  ['H', 'hour'],
  ['M', 'minute'],
  ['S', 'second'],
];

const DURATION =
  /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** "P3D" is "3 days", "PT1H30M" is "1 hour, 30 minutes". Anything that is not a duration comes back unchanged. */
export function timerWords(iso: string | undefined, tr: Tr): string {
  const value = (iso ?? '').trim();
  const m = DURATION.exec(value);
  if (!m || value === 'P' || value.endsWith('T')) return value;
  const parts: string[] = [];
  [...UNITS, ...TIME_UNITS].forEach(([, unit], i) => {
    const n = Number(m[i + 1]);
    if (m[i + 1] && n > 0) parts.push(tr(`video.time.${unit}.${n === 1 ? 'one' : 'other'}`, { n }));
  });
  return parts.length > 0 ? parts.join(', ') : value;
}

/** What a timer waits for, in words: a duration, a date or a repeating cycle. */
export function timerPhrase(timer: El['timer'], tr: Tr): string {
  if (!timer) return '';
  if (timer.type === 'duration') return timerWords(timer.value, tr);
  if (timer.type === 'date') return tr('video.timer.date', { value: timer.value });
  return tr('video.timer.cycle', { value: timer.value });
}

/** Parallel or sequential multi-instance; a standard loop is not one (it keeps its V1 look). */
export const multiOf = (el: Pick<El, 'loop'>): 'parallel' | 'sequential' | undefined =>
  el.loop?.type === 'parallel' || el.loop?.type === 'sequential' ? el.loop.type : undefined;

/** Chips for the notation details of a task: multi-instance, the process it calls, compensation. */
export function notationChips(el: El, tr: Tr): Chip[] {
  const chips: Chip[] = [];
  const mode = multiOf(el);
  if (mode) {
    chips.push({ k: tr('video.chip.multi'), v: tr(`video.multi.${mode}`) });
    if (el.loop?.cardinality) chips.push({ k: tr('video.chip.times'), v: el.loop.cardinality });
    if (el.loop?.completionCondition)
      chips.push({ k: tr('video.chip.until'), v: el.loop.completionCondition });
  }
  if (el.type === 'bpmn:CallActivity' && el.calledElement)
    chips.push({ k: tr('video.chip.calls'), v: el.calledElement });
  if (el.isForCompensation)
    chips.push({ k: tr('video.chip.undo'), v: tr('video.chip.compensation') });
  return chips;
}

/** The words appended to a step caption for its notation details. */
function notationTail(el: El, tr: Tr): string {
  const mode = multiOf(el);
  let tail = mode ? tr(`video.cap.multi.${mode}`) : '';
  if (el.type === 'bpmn:CallActivity' && el.calledElement)
    tail += tr('video.cap.calls', { name: el.calledElement });
  if (el.isForCompensation) tail += tr('video.cap.compensation');
  return tail;
}

export interface CaptionContext {
  lane: string;
  /** Number of form fields when the step is a User Task with a form. */
  formFields?: number;
  /** Message sent or received by the step, for the "sends/receives" tail. */
  sends?: string;
  receives?: string;
}

/**
 * The data caption of a step: lane, name and what kind of step it is. Events say what they wait for or signal;
 * every other type uses the generic form, so a notation without an entry is still narrated.
 */
export function captionFor(el: El, tr: Tr, ctx: CaptionContext): string {
  const name = nameOrType(el, tr);
  const lane = ctx.lane;
  const withLane = (text: string) => (lane ? tr('video.cap.lane', { lane, text }) : text);
  const tail = (ctx.sends ? tr('video.cap.sends', { msg: ctx.sends }) : '') + notationTail(el, tr);
  switch (el.type) {
    case 'bpmn:UserTask':
      return withLane(
        ctx.formFields
          ? tr('video.cap.form', { name, n: ctx.formFields }) + tail
          : tr('video.cap.userTask', { name }) + tail
      );
    case 'bpmn:IntermediateCatchEvent':
    case 'bpmn:IntermediateThrowEvent':
    case 'bpmn:BoundaryEvent': {
      const kind = el.type === 'bpmn:IntermediateThrowEvent' ? 'throw' : 'catch';
      if (el.eventDefinition === 'timer')
        return withLane(tr('video.cap.timer', { name, time: timerPhrase(el.timer, tr) }));
      if (el.eventDefinition)
        return withLane(
          tr(`video.cap.event.${kind}`, { name, def: tr(EVENT_LABEL_KEY[el.eventDefinition]) })
        );
      return withLane(tr('video.cap.generic', { type: labelFor(el, tr), name }));
    }
    default:
      return withLane(tr('video.cap.generic', { type: labelFor(el, tr), name }) + tail);
  }
}
