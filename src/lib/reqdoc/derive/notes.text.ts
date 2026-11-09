/**
 * Wording of the lines that analyst notes add to the document, both languages. Same keys in both
 * (the type of `id` enforces it). `{name}` is the step name, `{value}` the analyst's own text.
 */
const en = {
  'field.input': 'Input of "{name}": {value}',
  'field.output': 'Output of "{name}": {value}',
  'field.onFailure': 'When "{name}" fails: {value}',
  'field.notes': 'Notes on "{name}": {value}',
  'field.channel': '"{name}" sends its message through: {value}',
  'field.recipient': 'Recipient of "{name}": {value}',
  'field.content': 'Content sent by "{name}": {value}',
  'field.sla': 'Time limit (SLA) of "{name}": {value}',
  'field.assignment': 'Who gets "{name}": {value}',
  'answered': '{question} Answer: {value} (was {id})',
  'answered.noId': '{question} Answer: {value}',
  'nfr.value': '{name}: {value}',
  'text.unnamed': '(unnamed)',
};

export type NotesTextKey = keyof typeof en;

const id: Record<NotesTextKey, string> = {
  'field.input': 'Masukan "{name}": {value}',
  'field.output': 'Keluaran "{name}": {value}',
  'field.onFailure': 'Jika "{name}" gagal: {value}',
  'field.notes': 'Catatan untuk "{name}": {value}',
  'field.channel': '"{name}" mengirim pesannya lewat: {value}',
  'field.recipient': 'Penerima "{name}": {value}',
  'field.content': 'Isi yang dikirim "{name}": {value}',
  'field.sla': 'Batas waktu (SLA) "{name}": {value}',
  'field.assignment': 'Siapa yang menerima "{name}": {value}',
  'answered': '{question} Jawaban: {value} (sebelumnya {id})',
  'answered.noId': '{question} Jawaban: {value}',
  'nfr.value': '{name}: {value}',
  'text.unnamed': '(tanpa nama)',
};

export const NOTES_TEXT: Record<'en' | 'id', Record<NotesTextKey, string>> = { en, id };
