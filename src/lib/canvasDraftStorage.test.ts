import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStoragePort } from './storagePort';
import { memoryStoragePort } from './testing/memoryStoragePort';
import {
  CANVAS_DRAFT_STORAGE_KEY,
  clearCanvasDraft,
  loadCanvasDraft,
  markProgrammaticCanvasXml,
  runProgrammaticRender,
  saveCanvasDraftIfManual,
} from './canvasDraftStorage';
import { createDiagram, resetPageState, scopedKey, setActiveDiagramId } from './workspace';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  markProgrammaticCanvasXml(null);
});

describe('canvasDraftStorage', () => {
  it('saves and reloads a manual draft for the same graph revision', () => {
    expect(saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1')).toBe(true);
    expect(loadCanvasDraft('rev-1')).toBe('<xml>manual</xml>');
    expect(localStorage.getItem(CANVAS_DRAFT_STORAGE_KEY)).toContain('rev-1');
  });

  it('ignores XML written by the app itself', () => {
    markProgrammaticCanvasXml('<xml>programmatic</xml>');
    expect(saveCanvasDraftIfManual('<xml>programmatic</xml>', 'rev-1')).toBe(false);
    expect(loadCanvasDraft('rev-1')).toBeNull();
  });

  it('ignores saves that finish while a programmatic render runs, even before the XML is marked', async () => {
    await runProgrammaticRender(async () => {
      // The render's own change event started this save; the XML is not marked yet.
      expect(saveCanvasDraftIfManual('<xml>render</xml>', 'rev-1')).toBe(false);
      markProgrammaticCanvasXml('<xml>render</xml>');
    });
    expect(loadCanvasDraft('rev-1')).toBeNull();
    expect(saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1')).toBe(true);
  });

  it('re-enables saves when the programmatic render throws', async () => {
    await expect(
      runProgrammaticRender(async () => {
        throw new Error('render failed');
      }),
    ).rejects.toThrow('render failed');
    expect(saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1')).toBe(true);
  });

  it('drops a draft that belongs to an older graph revision', () => {
    saveCanvasDraftIfManual('<xml>old</xml>', 'rev-1');
    expect(loadCanvasDraft('rev-2')).toBeNull();
    expect(localStorage.getItem(CANVAS_DRAFT_STORAGE_KEY)).toBeNull();
  });

  it('drops malformed drafts and clears them explicitly', () => {
    localStorage.setItem(CANVAS_DRAFT_STORAGE_KEY, '{not json');
    expect(loadCanvasDraft('rev-1')).toBeNull();

    saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1');
    clearCanvasDraft();
    expect(localStorage.getItem(CANVAS_DRAFT_STORAGE_KEY)).toBeNull();
  });

  it('writes to the diagram it was given, even after the active diagram changed', () => {
    const a = createDiagram('A');
    const b = createDiagram('B');
    setActiveDiagramId(a.id);
    // A's canvas captured its id at mount; the switch to B happens before pagehide.
    setActiveDiagramId(b.id);
    localStorage.setItem(scopedKey(CANVAS_DRAFT_STORAGE_KEY, b.id), 'pending-b');
    expect(saveCanvasDraftIfManual('<xml>a</xml>', 'rev-1', a.id)).toBe(true);
    expect(localStorage.getItem(scopedKey(CANVAS_DRAFT_STORAGE_KEY, a.id))).toContain('<xml>a</xml>');
    expect(localStorage.getItem(scopedKey(CANVAS_DRAFT_STORAGE_KEY, b.id))).toBe('pending-b');
  });
});

describe('through the storage port', () => {
  afterEach(() => setStoragePort(null));

  it('writes, loads and clears the draft in the installed port only', () => {
    const port = memoryStoragePort();
    setStoragePort(port);
    expect(saveCanvasDraftIfManual('<x/>', 't')).toBe(true);
    expect(port.data.has(scopedKey(CANVAS_DRAFT_STORAGE_KEY))).toBe(true);
    expect(localStorage.getItem(scopedKey(CANVAS_DRAFT_STORAGE_KEY))).toBeNull();
    expect(loadCanvasDraft('t')).toBe('<x/>');
    expect(loadCanvasDraft('other')).toBeNull();
    expect(port.data.has(scopedKey(CANVAS_DRAFT_STORAGE_KEY))).toBe(false);
    saveCanvasDraftIfManual('<y/>', 't');
    clearCanvasDraft();
    expect(port.data.has(scopedKey(CANVAS_DRAFT_STORAGE_KEY))).toBe(false);
  });
});
