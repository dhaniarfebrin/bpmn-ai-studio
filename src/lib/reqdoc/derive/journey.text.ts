/**
 * Wording of the SRS journey cards: how a card is reached and where the process goes next. Same
 * keys in both languages; the type of `id` enforces it. `{target}` is "3. Step title".
 */
const en = {
  'general.title': 'Requirements without a step',
  'target.back': 'back to {target}',
  'target.join': 'joins {target}',
  'next.to': 'Next: {target}',
  'next.toIf': 'If "{label}": {target}',
  'next.parallel': 'At the same time: {target}',
  'next.exception': 'On "{event}": {target}',
  'via.branch': 'From {target}, answer "{label}"',
  'via.split': 'A branch of {target}',
  'via.parallel': 'In parallel, from {target}',
  'via.exception': 'Exception "{event}" of {target}',
  'via.unreached': 'Not reached from a start event',
};

export type JourneyTextKey = keyof typeof en;

const id: Record<JourneyTextKey, string> = {
  'general.title': 'Kebutuhan tanpa langkah',
  'target.back': 'kembali ke {target}',
  'target.join': 'bergabung di {target}',
  'next.to': 'Berikutnya: {target}',
  'next.toIf': 'Jika "{label}": {target}',
  'next.parallel': 'Bersamaan: {target}',
  'next.exception': 'Pada "{event}": {target}',
  'via.branch': 'Dari {target}, jawaban "{label}"',
  'via.split': 'Satu cabang dari {target}',
  'via.parallel': 'Paralel, dari {target}',
  'via.exception': 'Pengecualian "{event}" pada {target}',
  'via.unreached': 'Tidak dicapai dari start event',
};

export const JOURNEY_TEXT: Record<'en' | 'id', Record<JourneyTextKey, string>> = { en, id };
