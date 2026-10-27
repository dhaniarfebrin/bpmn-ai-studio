import type { RichGraph } from './richGraphSchema';
import type { NormalizeWarning } from './richGraphNormalize';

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
  if (kind === 'StartEvent') return 'start';
  if (kind === 'EndEvent') return 'end';
  if (kind.endsWith('Event')) return 'event';
  if (kind.endsWith('Task') || kind === 'Task') return 'step';
  if (kind.endsWith('Gateway')) return 'decision';
  if (kind === 'SubProcess' || kind === 'Transaction' || kind === 'CallActivity') return 'sub-process';
  if (kind === 'TextAnnotation') return 'note';
  if (kind.startsWith('DataObject') || kind === 'DataStoreReference') return 'data';
  if (kind === 'Group') return 'group';
  return 'element';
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
  switch (warning.code) {
    case 'dangling-flow':
      return { text: 'A connection was removed because one of its ends is missing.', visible: true };
    case 'flow-cross-subprocess':
      return { text: 'A connection was removed because it crossed a sub-process boundary.', visible: true };
    case 'subprocess-unknown':
      return {
        text: `${quoted(id)} was moved out of something that is not a sub-process.`,
        visible: true,
      };
    case 'subprocess-cycle':
      return {
        text: `${quoted(id)} was moved out of a sub-process that contained itself.`,
        visible: true,
      };
    case 'boundary-unknown-host':
      return {
        text: `Boundary event ${quoted(id)} was detached because its host cannot carry one.`,
        visible: true,
      };
    case 'boundary-in-subprocess':
      return {
        text: `Boundary event ${quoted(id)} was moved out of a sub-process it cannot sit in.`,
        visible: true,
      };
    case 'group-missing':
      return { text: `${quoted(id)} refers to a group frame that does not exist.`, visible: true };
    case 'lane-parent-cycle':
      return { text: `Lane ${quoted(id)} was nested inside itself, so the nesting was removed.`, visible: true };
    case 'link-unpaired': {
      if (id) return { text: `Off-page link ${quoted(id)} has no link name.`, visible: true };
      const linkName = /^link (.+?): /.exec(warning.message)?.[1] ?? '';
      return { text: `Off-page link "${linkName}" has no matching partner.`, visible: true };
    }
    default:
      return { text: withElementNames(warning.message, graph), visible: true };
  }
}
