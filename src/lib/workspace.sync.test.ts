import { beforeEach, describe, expect, it } from 'vitest';
import { saveRichGraph } from './richGraphStorage';
import { blackBoxGraph } from './testing/blackBoxGraph';
import {
  applyRemoteDiagram,
  buildSyncPayload,
  isSyncPayloadEmpty,
  listDiagrams,
  resetPageState,
  scopedKey,
} from './workspace';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

describe('buildSyncPayload', () => {
  it('holds name, graph, forms, decisions and requirements but no chat and no canvas draft', () => {
    saveRichGraph(blackBoxGraph());
    localStorage.setItem('bpmn-studio.chat.v1', JSON.stringify([{ role: 'user', display: 'hi', payload: 'hi' }]));
    const payload = buildSyncPayload('default')!;
    expect(Object.keys(payload).sort()).toEqual(['dmn', 'forms', 'name', 'reqdoc', 'richGraph']);
    expect(payload.richGraph).toEqual(blackBoxGraph());
    expect(JSON.stringify(payload)).not.toContain('"hi"');
  });
  it('is null for an unknown diagram and empty for a blank one', () => {
    expect(buildSyncPayload('nope')).toBeNull();
    expect(isSyncPayloadEmpty(buildSyncPayload('default')!)).toBe(true);
    saveRichGraph(blackBoxGraph());
    expect(isSyncPayloadEmpty(buildSyncPayload('default')!)).toBe(false);
  });
});

describe('applyRemoteDiagram', () => {
  it('adds a validated document as a new diagram', () => {
    const entry = applyRemoteDiagram({ name: 'Remote', richGraph: blackBoxGraph() })!;
    expect(listDiagrams().map((d) => d.id)).toContain(entry.id);
    expect(entry.name).toBe('Remote');
  });
  it('rejects a document whose graph fails validation, and one with nothing in it', () => {
    expect(applyRemoteDiagram({ name: 'x', richGraph: { nodes: 'nope' } })).toBeNull();
    expect(applyRemoteDiagram({ name: 'x' })).toBeNull();
    expect(applyRemoteDiagram('not an object')).toBeNull();
    expect(listDiagrams()).toHaveLength(1);
  });
  it('replaces the content of an existing diagram and keeps its chat', () => {
    saveRichGraph(blackBoxGraph());
    localStorage.setItem(scopedKey('bpmn-studio.chat.v1'), '[{"role":"user","display":"keep","payload":"keep"}]');
    const entry = applyRemoteDiagram({ name: 'Server name', richGraph: blackBoxGraph() }, 'default')!;
    expect(entry.id).toBe('default');
    expect(listDiagrams()).toHaveLength(1);
    expect(listDiagrams()[0].name).toBe('Server name');
    expect(localStorage.getItem(scopedKey('bpmn-studio.chat.v1'))).toContain('keep');
  });
  it('returns null when asked to replace a diagram that does not exist', () => {
    expect(applyRemoteDiagram({ name: 'x', richGraph: blackBoxGraph() }, 'ghost')).toBeNull();
  });
});
