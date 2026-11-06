import { FORM_RE } from '../forms/formChatContext';

/**
 * The pre-check of the router for forms: does this prompt look like it is about the form of a User Task? Pure code,
 * English and Indonesian words, no model call. A prompt without a signal never costs a router call. It only decides
 * whether to ask; the router decides what the request is.
 */

export interface FormSignals {
  /** The prompt names forms itself: "form", "formulir", "field", "isian", "kolom". */
  formTerm: boolean;
  /** Words about fields and their settings: "required", "dropdown", "placeholder", "show only if". */
  fieldWords: number;
  /** The prompt is worth a router call. */
  hit: boolean;
}

export interface FormSignalsInput {
  /** A User Task is selected on the canvas: field words alone then count as a form request. */
  userTaskSelected: boolean;
  /** The diagram has at least one stored form: two field words then count without a selection. */
  hasForms?: boolean;
}

const FIELD_WORD = new RegExp(
  [
    'required',
    'wajib',
    'optional',
    'opsional',
    'dropdown',
    'pilihan',
    'opsi',
    'options?',
    'checkbox(?:es)?',
    'centang',
    'placeholder',
    'isian',
    'kolom',
    'label',
    'email',
    'telepon',
    'phone',
    'tanggal',
    'upload',
    'unggah',
    'lampiran',
    'show only',
    'only (?:if|when)',
    'tampilkan hanya',
    'hanya (?:jika|kalau|bila)',
  ]
    .map((word) => `\\b${word}\\b`)
    .join('|'),
  'gi',
);

// With a selected User Task one field word is enough. Without one, a diagram with forms needs two:
// single words such as "email" or "label" are common in prompts about the diagram itself.
export function formSignals(prompt: string, { userTaskSelected, hasForms = false }: FormSignalsInput): FormSignals {
  const formTerm = FORM_RE.test(prompt);
  const fieldWords = prompt.match(FIELD_WORD)?.length ?? 0;
  const needed = userTaskSelected ? 1 : hasForms ? 2 : Infinity;
  return { formTerm, fieldWords, hit: formTerm || fieldWords >= needed };
}
