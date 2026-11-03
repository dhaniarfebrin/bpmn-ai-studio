import { describe, expect, it, vi } from 'vitest';
import { breakWord, fitText, memo } from './textFit';

const w = (s: string) => Array.from(s).length * 10;

describe('fitText', () => {
  it('returns the text unchanged when it fits', () => {
    expect(fitText('hello', 50, w)).toBe('hello');
  });
  it('cuts with an ellipsis and stays within maxW', () => {
    const out = fitText('hello world', 70, w);
    expect(out.endsWith('…')).toBe(true);
    expect(w(out)).toBeLessThanOrEqual(70);
    expect(out).toBe('hello…');
  });
  it('never splits a surrogate pair', () => {
    const out = fitText('😀😀😀😀😀😀', 45, w);
    expect(out).toBe('😀😀😀…');
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
  it('returns only the ellipsis when nothing fits', () => {
    expect(fitText('hello', 5, w)).toBe('…');
    expect(fitText('hello', 0, w)).toBe('…');
  });
});

describe('memo', () => {
  it('computes once per key', () => {
    const fn = vi.fn((s: string) => s.toUpperCase());
    const m = memo((s: string) => s, fn);
    expect(m('a')).toBe('A');
    expect(m('a')).toBe('A');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('clears past the limit', () => {
    const fn = vi.fn((s: string) => s);
    const m = memo((s: string) => s, fn, 2);
    m('a'); m('b'); m('c'); m('a');
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('breakWord', () => {
  it('keeps every character, fits maxW and never splits a surrogate pair', () => {
    const word = 'ab😀cd😀😀efghij'.repeat(3);
    const parts = breakWord(word, 45, w);
    expect(parts.join('')).toBe(word);
    for (const p of parts) {
      expect(w(p)).toBeLessThanOrEqual(45);
      expect(p).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
    }
  });
  it('returns a short word as it is', () => {
    expect(breakWord('hi', 45, w)).toEqual(['hi']);
  });
});
