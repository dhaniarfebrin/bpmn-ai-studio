import type { RichGraph } from './richGraphSchema';
import type { NormalizeWarning } from './richGraphNormalize';
import { t } from '../i18n';

// Replaces whole-word ids with the element's name so users read "Review", not
// "task_3f". Ids without a name stay, so nothing becomes blank.
export function withElementNames(message: string, graph: RichGraph | null): string {
  if (!graph) return message;
  const named = new Map<string, string>();
  const add = (item: { id: string; name?: string }) => {
    if (item.name?.trim()) named.set(item.id, item.name.trim());
  };
  graph.elements.forEach(add);
  (graph.pools ?? []).forEach(add);
  (graph.lanes ?? []).forEach(add);
  // A flow has a label, not a name.
  for (const flow of graph.flows) if (flow.label?.trim()) named.set(flow.id, flow.label.trim());
  const ids = [...named.keys()].sort((a, b) => b.length - a.length);
  if (ids.length === 0) return message;
  const escaped = ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Ids contain letters, digits, _ and -; a word boundary would split on '-'.
  const re = new RegExp(`(?<![\\w-])(?:${escaped.join('|')})(?![\\w-])`, 'g');
  return message.replace(re, (id) => `"${named.get(id)}"`);
}

export function kindLabel(type: string): string {
  const kind = type.replace('bpmn:', '');
  if (kind === 'StartEvent') return t('kind.start');
  if (kind === 'EndEvent') return t('kind.end');
  if (kind.endsWith('Event')) return t('kind.event');
  if (kind.endsWith('Task') || kind === 'Task') return t('kind.step');
  if (kind.endsWith('Gateway')) return t('kind.decision');
  if (kind === 'SubProcess' || kind === 'Transaction' || kind === 'CallActivity') return t('kind.subprocess');
  if (kind === 'TextAnnotation') return t('kind.note');
  if (kind.startsWith('DataObject') || kind === 'DataStoreReference') return t('kind.data');
  if (kind === 'Group') return t('kind.group');
  return t('kind.element');
}

// Normalize repairs that only tidy structure; they are logged, never shown.
const COSMETIC_CODES = new Set([
  'lane-order',
  'lane-parent',
  'missing-lane',
  'orphan-lane',
  'kind-fix',
  'missing-pool',
  'orphan-pool',
  'message-same-pool',
  'sequence-cross-pool',
  'boundary-lane',
  'duplicate-id',
]);

// Repairs that drop or move content stay visible, as one plain sentence.
// Pass the graph the warnings came from so removed ids still resolve to names.
export function friendlyNormalizeWarning(
  warning: NormalizeWarning,
  graph: RichGraph | null,
): { text: string; visible: boolean } {
  if (COSMETIC_CODES.has(warning.code)) return { text: warning.message, visible: false };
  // Messages open with "<kind> <id>:"; the id is the element the repair touched.
  const id = /^(?:element|flow|lane) ([^:\s]+):/.exec(warning.message)?.[1] ?? '';
  const name = (fallback = id) => withElementNames(fallback, graph);
  const quoted = (value: string) => {
    const named = name(value);
    return named.startsWith('"') ? named : `"${named}"`;
  };
  // An empty id has nothing to quote, so the sentence gets a generic subject.
  const subject = () => (id ? quoted(id) : t('friendly.anElement'));
  switch (warning.code) {
    case 'dangling-flow':
      return { text: t('friendly.danglingFlow'), visible: true };
    case 'flow-cross-subprocess':
      return { text: t('friendly.flowCrossSubprocess'), visible: true };
    case 'subprocess-unknown':
      return { text: t('friendly.subprocessUnknown', { subject: subject() }), visible: true };
    case 'subprocess-cycle':
      return { text: t('friendly.subprocessCycle', { subject: subject() }), visible: true };
    case 'boundary-unknown-host':
      return {
        text: t('friendly.boundaryUnknownHost', {
          subject: id ? t('friendly.boundaryEvent', { name: quoted(id) }) : t('friendly.aBoundaryEvent'),
        }),
        visible: true,
      };
    case 'boundary-in-subprocess':
      return {
        text: t('friendly.boundaryInSubprocess', {
          subject: id ? t('friendly.boundaryEvent', { name: quoted(id) }) : t('friendly.aBoundaryEvent'),
        }),
        visible: true,
      };
    case 'group-missing':
      return { text: t('friendly.groupMissing', { subject: subject() }), visible: true };
    case 'lane-parent-cycle':
      return {
        text: t('friendly.laneParentCycle', {
          subject: id ? t('friendly.lane', { name: quoted(id) }) : t('friendly.aLane'),
        }),
        visible: true,
      };
    case 'link-unpaired': {
      if (id) return { text: t('friendly.linkNoName', { name: quoted(id) }), visible: true };
      const linkName = /^link (.+?): /.exec(warning.message)?.[1] ?? '';
      return { text: t('friendly.linkUnpaired', { name: linkName }), visible: true };
    }
    default:
      return { text: withElementNames(warning.message, graph), visible: true };
  }
}
