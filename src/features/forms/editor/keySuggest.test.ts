import { describe, expect, it } from 'vitest';
import { isValidKey } from '@/lib/forms/formSpec';
import { nonEnglishWords, suggestKey } from './keySuggest';

describe('suggestKey', () => {
  it('camelCases an English label', () => {
    expect(suggestKey('Start date')).toBe('startDate');
    expect(suggestKey('Leave type')).toBe('leaveType');
  });

  it('translates known Indonesian words and turns the phrase around', () => {
    expect(suggestKey('Tanggal mulai')).toBe('startDate');
    expect(suggestKey('Nama lengkap')).toBe('fullName');
    expect(suggestKey('Nomor telepon')).toBe('phoneNumber');
    expect(suggestKey('Catatan atasan')).toBe('managerNote');
  });

  it('drops filler words and keeps unknown words as they are', () => {
    expect(suggestKey('Alasan untuk cuti')).toBe('leaveReason');
    expect(suggestKey('Referensi proyek')).toBe('referensiProyek');
  });

  it('always gives a valid key, even for a label with no letters', () => {
    for (const label of ['', '123', '???', 'Ñandú día', '日本語'])
      expect(isValidKey(suggestKey(label, 'field'))).toBe(true);
  });
});

describe('nonEnglishWords', () => {
  it('finds Indonesian words in a camelCase key', () => {
    expect(nonEnglishWords('tanggalMulai')).toEqual(['tanggal', 'mulai']);
    expect(nonEnglishWords('alamat')).toEqual(['alamat']);
  });

  it('leaves an English key alone', () => {
    expect(nonEnglishWords('startDate')).toEqual([]);
    expect(nonEnglishWords('nominal')).toEqual([]);
  });
});
