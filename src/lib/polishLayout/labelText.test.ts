import { describe, expect, it } from 'vitest';
import { labelSize } from './labelText';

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
