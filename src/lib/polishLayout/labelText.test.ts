import { describe, expect, it } from 'vitest';
import { labelBreaksWord, labelSize, labelSizes, taskTextFits, taskTextLines } from './labelText';

// Sizes measured in Chromium with bpmn-js 18 (label element bounds and drawn lines).
describe('labelSize', () => {
  it.each([
    ['Mulai', 27, 14],
    ['Disetujui?', 49, 14],
    ['Cuti Ditolak', 57, 14],
    ['Cuti Disetujui', 65, 14],
    ['Kuota Cukup?', 70, 14],
    ['Tidak', 27, 14],
  ])('%s is one line of %i px', (text, width, height) => {
    expect(labelSize(text)).toEqual({ width, height });
  });

  it('reserves the third line bpmn-js draws for "Kuota Tidak Cukup"', () => {
    // The label box is made for two lines (59 x 27) but the text is drawn again inside that
    // narrower box and wraps to three: Kuota / Tidak / Cukup.
    expect(labelSize('Kuota Tidak Cukup')).toEqual({ width: 59, height: 40 });
  });

  it('wraps at 90 px and never gets wider', () => {
    const size = labelSize('Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan');
    expect(size.width).toBeLessThanOrEqual(90);
    expect(size.height).toBeGreaterThan(14 * 2);
  });

  it('counts a line break as a new line', () => {
    expect(labelSize('a\nb\nc').height).toBe(Math.ceil(3 * 13.2));
  });

  it('cuts a word that is wider than the box', () => {
    const size = labelSize('Pneumonoultramicroscopicsilicovolcanoconiosis');
    expect(size.width).toBeLessThanOrEqual(90);
    expect(size.height).toBeGreaterThan(14);
  });

  it('treats CJK text as full width', () => {
    expect(labelSize('日本語のタスク').height).toBeGreaterThan(14);
  });

  it('always returns a positive box', () => {
    for (const text of ['x', ' ', '-', '--------------------------------------------------']) {
      const { width, height } = labelSize(text);
      expect(width).toBeGreaterThan(0);
      expect(height).toBeGreaterThan(0);
    }
  });
});

describe('labelSizes', () => {
  it('gives "Application received" one line instead of the "Applicatio" / "n received" bpmn-js draws at 90 px', () => {
    // Wrapped at 90 px the box is 54 px wide (the width of "Application"); drawn again in that box,
    // bpmn-js finds no space within its character budget and cuts the word.
    expect(labelSize('Application received')).toEqual({ width: 54, height: 27 });
    expect(labelBreaksWord('Application received', 54)).toBe(true);
    expect(labelSizes('Application received')).toEqual([{ width: 99, height: 14 }]);
    expect(labelBreaksWord('Application received', 99)).toBe(false);
  });

  it('prefers one wide line over three narrow ones, and keeps the narrow box as a fallback', () => {
    expect(labelSizes('Kuota Tidak Cukup')).toEqual([
      { width: 94, height: 14 },
      { width: 59, height: 40 },
    ]);
    expect(labelSizes('Approved by manager?')[0]).toEqual({ width: 115, height: 14 });
  });

  it('keeps the usual two-line label at 90 px first', () => {
    expect(labelSizes('Amount over the limit?')[0]).toEqual(labelSize('Amount over the limit?'));
    expect(labelSizes('Mulai')).toEqual([labelSize('Mulai')]);
  });

  it('gives a word wider than every box a box of its own width', () => {
    const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
    expect(labelBreaksWord(word, 90)).toBe(true);
    const [size] = labelSizes(word);
    expect(size.height).toBe(14);
    expect(labelBreaksWord(word, size.width)).toBe(false);
  });

  it('only offers boxes bpmn-js keeps as they are when it reads them back', () => {
    for (const text of ['Waiting on customer', 'Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan', 'Job offer accepted', 'a\nb']) {
      for (const size of labelSizes(text)) {
        expect(labelSize(text, size.width), text).toEqual(size);
        expect(labelBreaksWord(text, size.width), text).toBe(false);
      }
    }
  });
});

describe('task text', () => {
  it('wraps a task name at the task width less 7 px padding on each side, at 12 px', () => {
    expect(taskTextLines('Review', 100)).toEqual({ lines: 1, cut: false });
    expect(taskTextLines('Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan', 100).lines).toBeGreaterThan(2);
    expect(taskTextLines('Pneumonoultramicroscopicsilicovolcanoconiosis', 100).cut).toBe(true);
  });

  it('keeps the text of a task with a type icon to two lines at the default height', () => {
    const name = 'Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan';
    expect(taskTextFits('bpmn:UserTask', 'Review request', 100, 80)).toBe(true);
    expect(taskTextFits('bpmn:UserTask', name, 100, 80)).toBe(false);
    // Three lines clear the icon once the task is taller.
    expect(taskTextLines('Check the leave quota balance', 100).lines).toBe(3);
    expect(taskTextFits('bpmn:UserTask', 'Check the leave quota balance', 100, 80)).toBe(false);
    expect(taskTextFits('bpmn:UserTask', 'Check the leave quota balance', 100, 100)).toBe(true);
    expect(taskTextFits('bpmn:UserTask', 'Check the leave quota balance', 120, 80)).toBe(true);
  });

  it('lets a task without an icon fill its height, but never cut a word', () => {
    const name = 'Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan';
    expect(taskTextFits('bpmn:Task', name, 100, 80)).toBe(true);
    expect(taskTextFits('bpmn:Task', 'Pneumonoultramicroscopicsilicovolcanoconiosis', 100, 80)).toBe(false);
  });
});
