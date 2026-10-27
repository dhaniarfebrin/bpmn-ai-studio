import { beforeEach, describe, expect, it } from 'vitest';
import {
  SCOPED_BASE_KEYS,
  createDiagram,
  deleteDiagram,
  diagramFileName,
  getActiveDiagramId,
  listDiagrams,
  renameDiagram,
  scopedKey,
  setActiveDiagramId,
} from './workspace';

beforeEach(() => {
  localStorage.clear();
});

describe('workspace', () => {
  it('starts with one default diagram', () => {
    expect(listDiagrams()).toEqual([
      { id: 'default', name: 'Untitled diagram', updatedAt: expect.any(String) },
    ]);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('scopes keys by active diagram', () => {
    expect(scopedKey('k')).toBe('k');
    const { id } = createDiagram('Second');
    setActiveDiagramId(id);
    expect(scopedKey('k')).toBe(`k@${id}`);
  });

  it('deleteDiagram removes all four scoped keys', () => {
    const { id } = createDiagram('Second');
    for (const base of SCOPED_BASE_KEYS) localStorage.setItem(scopedKey(base, id), 'x');
    deleteDiagram(id);
    for (const base of SCOPED_BASE_KEYS) expect(localStorage.getItem(scopedKey(base, id))).toBeNull();
    expect(listDiagrams().map((d) => d.id)).toEqual(['default']);
  });

  it('deleting the active diagram activates the first remaining one', () => {
    const { id } = createDiagram('Second');
    setActiveDiagramId(id);
    deleteDiagram(id);
    expect(getActiveDiagramId()).toBe('default');
  });

  it('refuses to delete the last diagram', () => {
    expect(() => deleteDiagram('default')).toThrow('Cannot delete the last diagram.');
  });

  it('slugs the active name for export file names', () => {
    renameDiagram('default', 'Cuti Karyawan!');
    expect(diagramFileName('bpmn')).toBe('cuti-karyawan.bpmn');
  });

  it('falls back to diagram when the slug is empty', () => {
    const { id } = createDiagram('日本語');
    setActiveDiagramId(id);
    expect(diagramFileName('svg')).toBe('diagram.svg');
  });
});
