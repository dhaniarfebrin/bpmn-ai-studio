/**
 * The analyst-note fields of a step: a small fixed set per task type. A leaf module (no imports), so the
 * stored record can validate against it without pulling in the derivers.
 */
export const NOTE_FIELDS = {
  'bpmn:ServiceTask': ['input', 'output', 'onFailure', 'notes'],
  'bpmn:SendTask': ['channel', 'recipient', 'content'],
  'bpmn:UserTask': ['sla', 'assignment'],
} as const;

export type NoteField =
  | 'input'
  | 'output'
  | 'onFailure'
  | 'notes'
  | 'channel'
  | 'recipient'
  | 'content'
  | 'sla'
  | 'assignment';

export const ALL_NOTE_FIELDS: readonly NoteField[] = [
  'input',
  'output',
  'onFailure',
  'notes',
  'channel',
  'recipient',
  'content',
  'sla',
  'assignment',
];

/** The fields a task type takes; none for any other type. */
export function fieldsOf(type: string): readonly NoteField[] {
  return (NOTE_FIELDS as Record<string, readonly NoteField[]>)[type] ?? [];
}
