import { describe, expect, it } from 'vitest';
import routing from '../../../eval/routing.json';
import { formSignals } from './formSignals';

const on = { userTaskSelected: true };
const off = { userTaskSelected: false };

describe('formSignals', () => {
  it.each([
    'make the form for Submit leave',
    'add a field for the reason',
    'buat formulir untuk Ajukan cuti',
    'tambah isian alasan',
    'hapus kolom telepon',
    'tolong bikinin formnya dong buat yang isi pengajuan cuti, ada nama sama tanggal',
    'tambahin isiannya ya',
    'formulirnya diganti',
  ])('hits on a form term: %s', (prompt) => {
    const signals = formSignals(prompt, off);
    expect(signals.formTerm).toBe(true);
    expect(signals.hit).toBe(true);
  });

  it.each([
    'make the email required',
    'jadikan wajib',
    'change it to a dropdown with options Yes and No',
    'ubah jadi pilihan ganda',
    'add a placeholder',
    'show only if the type is Other',
    'tampilkan hanya jika tipe Lainnya',
    'tambah checkbox setuju',
    'wajib upload lampiran',
  ])('hits on field words when a User Task is selected: %s', (prompt) => {
    expect(formSignals(prompt, on).hit).toBe(true);
  });

  it('needs a selected User Task for field words alone', () => {
    const signals = formSignals('make the email required', off);
    expect(signals.formTerm).toBe(false);
    expect(signals.fieldWords).toBeGreaterThanOrEqual(2);
    expect(signals.hit).toBe(false);
  });

  it('counts two field words as a signal when the diagram has forms, even with nothing selected', () => {
    expect(formSignals('make the email required', { userTaskSelected: false, hasForms: true }).hit).toBe(true);
    expect(formSignals('jadikan email wajib', { userTaskSelected: false, hasForms: true }).hit).toBe(true);
  });

  it('does not count one field word without a selection, even when the diagram has forms', () => {
    const input = { userTaskSelected: false, hasForms: true };
    expect(formSignals('rename the email task', input).hit).toBe(false);
    expect(formSignals('add a label to the pool', input).hit).toBe(false);
    expect(formSignals('make the email required', { userTaskSelected: false, hasForms: false }).hit).toBe(false);
  });

  it('counts the field words', () => {
    expect(formSignals('email and phone, both optional', on).fieldWords).toBe(3);
    expect(formSignals('add a task called Notify customer', on).fieldWords).toBe(0);
  });

  it.each(['add a task called Notify customer', 'tambah langkah setelah Review', 'rename Review to Approve'])(
    'does not hit a plain diagram prompt: %s',
    (prompt) => {
      expect(formSignals(prompt, on).hit).toBe(false);
      expect(formSignals(prompt, off).hit).toBe(false);
    },
  );

  it('does not match inside a longer word', () => {
    expect(formSignals('transform the platform', on).hit).toBe(false);
    expect(formSignals('perform the reform', on).formTerm).toBe(false);
  });
});

describe('form gate on eval/routing.json', () => {
  type Case = { id: string; prompt: string; gate: boolean; kind: string };
  const cases = routing.cases as Case[];

  it('makes no router call for a plain diagram prompt (no form term, no selection)', () => {
    const called = cases
      .filter((item) => item.kind === 'bpmn')
      .filter((item) => formSignals(item.prompt, off).hit)
      .map((item) => item.id);
    expect(called).toEqual([]);
  });
});
