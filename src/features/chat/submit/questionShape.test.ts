import { describe, expect, it } from 'vitest';
import { looksLikeQuestion, needsIntentCheck } from './questionShape';

// On a diagram: shape only sends the prompt to the classifier, which decides.
const SHAPED_ON_DIAGRAM = [
  'kasih saran perbaikan untuk proses ini',
  'review diagram ini',
  'analisa bottleneck proses ini',
  'rangkum proses ini',
  'sebutkan langkah yang dikerjakan HR',
  'suggest improvements for this process',
  'is this process correct',
  'list the steps of HR',
  'tolong cek apakah alurnya sudah benar',
  'cekin alurnya dong',
  'analisanya gimana',
  'evaluasi proses cuti',
  'periksa diagram ini',
  'ringkasan proses ini',
  'menurutmu sudah bagus',
  'kok ada dua end event',
  'recommend a better flow',
  'please analyze this',
  'assess the risks in this flow',
  'give me a summary of the process',
  'overview of the diagram',
  'tell me what HR does',
  'show me the approval steps',
  'are there any gaps',
  'should we add a timer',
  'does the manager approve first',
  'can you check the flow',
  'what happens after Start',
  'tambahkan langkah cek dokumen',
  'add a review step after approval',
  'ada apa setelah approval',
  'buatkan form untuk Submit',
];

const PLAIN_EDITS = ['tambah approval manager', 'hapus task kedua', 'add a task called Notify customer', 'rename Submit to Send', 'ubah nama lane HR jadi Personalia'];

describe('looksLikeQuestion on a diagram', () => {
  it.each(SHAPED_ON_DIAGRAM)('is question-shaped: %s', (prompt) => {
    expect(looksLikeQuestion(prompt, true)).toBe(true);
  });

  it.each(PLAIN_EDITS)('is not question-shaped: %s', (prompt) => {
    expect(looksLikeQuestion(prompt, true)).toBe(false);
  });

  it('counts a question mark', () => {
    expect(looksLikeQuestion('task ini perlu?', true)).toBe(true);
  });

  it('does not take a word that only starts with an English yes/no word', () => {
    expect(looksLikeQuestion('document the final step as Archive', true)).toBe(false);
  });
});

describe('looksLikeQuestion on an empty canvas', () => {
  it.each([
    'apa itu BPMN',
    'what is a lane',
    'what are gateways',
    'bedanya lane dan pool apa',
    'perbedaan task dan subprocess',
    'difference between XOR and AND',
    'artinya event gateway',
    'meaning of a boundary event',
    'does it support DMN',
    'apakah bisa ekspor ke Camunda',
  ])('is shaped: %s', (prompt) => {
    expect(looksLikeQuestion(prompt, false)).toBe(true);
  });

  it.each([
    'jelaskan proses cuti: karyawan mengajukan cuti, atasan menyetujui',
    'describe a leave process where the employee asks and the manager approves',
    'explain the refund flow: customer requests, the clerk files it',
    'buat proses cuti karyawan',
    'review diagram ini',
  ])('is not shaped: %s', (prompt) => {
    expect(looksLikeQuestion(prompt, false)).toBe(false);
  });
});

describe('needsIntentCheck', () => {
  it.each([
    'tambah approval manager',
    'hapus task kedua',
    'tambahin dong yg buat approval nya',
    'tolong dong bikinin kalo ditolak balik ke karyawan',
    'ganti HR jadi Finance',
    'add a task called Notify customer',
    'please rename Submit to Send',
    'insert a notification task after approval',
    'swap the order of HR and supervisor',
  ])('skips the classifier for a clear edit command: %s', (prompt) => {
    expect(needsIntentCheck(prompt, true)).toBe(false);
  });

  it.each([
    'bagus nggak alurnya',
    'gmn kalo ditolak',
    'knp ada approval 2x',
    'hmm kayanya kurang deh alurnya',
    'walk me through this process',
    'perbaiki proses ini',
    'improve this process',
    'yg kedua ga usah dipake',
    'approval nya jadi 2 tingkat ya',
    'ya, lakukan itu',
    // An edit verb does not make a prompt a command when it also carries question or advice words.
    'tambahkan saran perbaikan untuk proses ini',
    'tambahkan langkah cek dokumen',
    'add a review step after approval',
    'tambah approval manager?',
    'document the final step as Archive',
  ])('takes the classifier first: %s', (prompt) => {
    expect(needsIntentCheck(prompt, true)).toBe(true);
  });

  it('on an empty canvas follows the question shape', () => {
    expect(needsIntentCheck('apa itu BPMN', false)).toBe(true);
    expect(needsIntentCheck('buat proses cuti karyawan', false)).toBe(false);
  });

  it('ignores a quoted element name when it decides whether a clear edit command needs the intent check', () => {
    expect(needsIntentCheck("Add a service task named 'Notify Legal' after 'Manual check' and connect it.", true)).toBe(false);
    expect(needsIntentCheck('Rename "Review application" to "Check application"', true)).toBe(false);
    // Words outside the quotes still count, and so does a question mark.
    expect(needsIntentCheck("Add a task 'Check' and tell me what you think", true)).toBe(true);
    expect(needsIntentCheck("Add a task 'Check'. Is that right?", true)).toBe(true);
    // An apostrophe inside a word is not a quote.
    expect(needsIntentCheck("Add a task but don't review it, it's fine", true)).toBe(true);
  });
});
