import type { RichGraph } from './richGraphSchema';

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
