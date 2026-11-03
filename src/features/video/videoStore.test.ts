import { beforeEach, describe, expect, it } from 'vitest';
import { loadVideoOptions, useVideoStore } from './videoStore';

const KEY = 'bpmn-ai-studio:video-options:v1';
beforeEach(() => localStorage.clear());

describe('video options persistence', () => {
  it('saves detail, height, fps and sfx but not ai', () => {
    useVideoStore.getState().setOptions({ height: 1080, fps: 60, sfx: false, ai: true });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      detail: 'summary',
      height: 1080,
      fps: 60,
      sfx: false,
    });
    expect(loadVideoOptions()).toMatchObject({ height: 1080, fps: 60, sfx: false });
  });

  it('falls back to the defaults for a corrupt value', () => {
    localStorage.setItem(KEY, '{not json');
    expect(loadVideoOptions()).toEqual({ detail: 'summary', height: 720, fps: 30, sfx: true });
    localStorage.setItem(KEY, JSON.stringify({ height: 4, fps: 60, detail: 'x', sfx: 'no' }));
    expect(loadVideoOptions()).toEqual({ detail: 'summary', height: 720, fps: 30, sfx: true });
  });
});
