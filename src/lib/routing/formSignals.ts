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

export function formSignals(prompt: string, { userTaskSelected }: FormSignalsInput): FormSignals {
  const formTerm = FORM_RE.test(prompt);
  const fieldWords = prompt.match(FIELD_WORD)?.length ?? 0;
  return { formTerm, fieldWords, hit: formTerm || (userTaskSelected && fieldWords >= 1) };
}
