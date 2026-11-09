import { describe, expect, it } from 'vitest';
import { isBareRequest } from './bareRequest';

describe('isBareRequest', () => {
  it.each(['buat diagram', 'make a process', 'bpmn', 'tolong buatkan proses dong', 'Create a new diagram!', 'buat proses baru', 'buatin diagram dong', 'bikin diagram aja', 'gambarin proses ya', 'tolong bikinin alur', 'bikinin proses nih', 'buatlah diagram', 'gambarin prosesnya dong', 'bikin diagramnya ya'])(
    'treats "%s" as bare',
    (p) => expect(isBareRequest(p)).toBe(true),
  );
  it.each(['leave request', 'buat proses cuti', 'order to cash', 'make a process for hiring', 'a', 'ok', 'hr', 'cuti', 'kyc', 'make a "x" process', 'proses 1', '', 'bikin proses cuti ya', 'bikinin alur pembelian dong', 'ya', 'bikin prosesnya cuti ya'])(
    'treats "%s" as not bare',
    (p) => expect(isBareRequest(p)).toBe(false),
  );
});
