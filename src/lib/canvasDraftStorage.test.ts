import { beforeEach, describe, expect, it } from 'vitest';
import {
  CANVAS_DRAFT_STORAGE_KEY,
  clearCanvasDraft,
  loadCanvasDraft,
  markProgrammaticCanvasXml,
  saveCanvasDraftIfManual,
} from './canvasDraftStorage';

beforeEach(() => {
  localStorage.clear();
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
});
