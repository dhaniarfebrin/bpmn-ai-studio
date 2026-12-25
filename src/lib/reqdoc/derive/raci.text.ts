/**
 * Wording of the RACI matrix: column heads and the two warnings, both languages. Same keys in both
 * (the type of `id` enforces it). `{task}` is the task name.
 */
const en = {
  'col.id': 'ID',
  'col.task': 'Task',
  'col.responsible': 'Responsible',
  'col.accountable': 'Accountable',
  'col.consulted': 'Consulted',
  'col.informed': 'Informed',
  'warn.noAccountable': '"{task}" has no Accountable person or role.',
  'warn.manyAccountable': '"{task}" has more than one Accountable ({names}); only one may be accountable.',
  'text.unnamed': '(unnamed)',
};

export type RaciTextKey = keyof typeof en;

const id: Record<RaciTextKey, string> = {
  'col.id': 'ID',
  'col.task': 'Tugas',
  'col.responsible': 'Responsible',
  'col.accountable': 'Accountable',
  'col.consulted': 'Consulted',
  'col.informed': 'Informed',
  'warn.noAccountable': '"{task}" belum punya Accountable (orang atau peran).',
  'warn.manyAccountable': '"{task}" punya lebih dari satu Accountable ({names}); hanya satu yang boleh accountable.',
  'text.unnamed': '(tanpa nama)',
};

export const RACI_TEXT: Record<'en' | 'id', Record<RaciTextKey, string>> = { en, id };
