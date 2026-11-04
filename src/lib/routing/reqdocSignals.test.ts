import { describe, expect, it } from 'vitest';
import { reqdocRequest } from './reqdocSignals';

describe('reqdocRequest', () => {
  it.each([
    'make a PRD',
    'Create a PRD for this process',
    'write a prd',
    'generate a PRD please',
    'draft the PRD',
    'buatkan dokumen kebutuhan',
    'buat PRD dari diagram ini',
    'bikin SRS',
    'tolong bikinkan dokumen SRS',
    'make a product requirements document from this',
    'create a software requirements specification',
    'buatkan spesifikasi kebutuhan perangkat lunak',
  ])('hits: %s', (prompt) => {
    expect(reqdocRequest(prompt)).not.toBeNull();
  });

  it.each([
    'what is a PRD?',
    "add a task 'Write PRD'",
    'tambah langkah tulis SRS',
    'rename Review to Verify',
    'make a lane for the PRD owner',
    'buat proses cuti',
    'create a leave request process',
    'the SRS is ready',
    'write a summary',
    '',
  ])('misses: %s', (prompt) => {
    expect(reqdocRequest(prompt)).toBeNull();
  });

  it('picks the template', () => {
    expect(reqdocRequest('make a PRD')).toEqual({ template: 'prd' });
    expect(reqdocRequest('buatkan dokumen kebutuhan')).toEqual({ template: 'prd' });
    expect(reqdocRequest('make an SRS')).toEqual({ template: 'srs' });
    expect(reqdocRequest('create a software requirements document')).toEqual({ template: 'srs' });
    expect(reqdocRequest('buat spesifikasi kebutuhan')).toEqual({ template: 'srs' });
  });
});
