import { describe, expect, it } from 'vitest';
import { outlineText, outlineTurn } from './outline';
import type { ChatMessage } from './types';

const asked: ChatMessage = { role: 'assistant', display: 'o', payload: 'o', outline: { request: 'draw RFS', text: '1. Plan' } };
const accepted = 'draw RFS\n\n[OUTLINE]\n1. Plan';

describe('outlineText', () => {
  const outline = { phases: ['Plan', 'Build'], decisions: [{ question: 'Permit granted?', onNo: 'close' }] };

  it('numbers the phases and lists each decision with what happens on no', () => {
    expect(outlineText(outline)).toBe('1. Plan\n2. Build\n- Permit granted? If no: close');
    expect(outlineText(outline, 'Jika tidak:')).toContain('- Permit granted? Jika tidak: close');
  });
});

describe('outlineTurn', () => {
  it('draws with the outline, without it, or with the changes, from picks in either language', () => {
    for (const pick of ['Draw this', 'Gambar ini']) expect(outlineTurn([asked], pick)).toBe(accepted);
    for (const pick of ['Skip, draw now', 'Lewati, gambar sekarang']) expect(outlineTurn([asked], pick)).toBe('draw RFS');
    expect(outlineTurn([asked], ' add a survey phase ')).toBe(`${accepted}\n\n[CHANGES]\nadd a survey phase`);
  });

  it('is null for a question, or when the last assistant message has no outline', () => {
    expect(outlineTurn([asked], 'why this order?')).toBeNull();
    expect(outlineTurn([], 'Draw this')).toBeNull();
    expect(outlineTurn([asked, { role: 'assistant', display: 'x', payload: 'x' }], 'Draw this')).toBeNull();
  });

  it('looks past the pick itself when the chat already holds it', () => {
    expect(outlineTurn([asked, { role: 'user', display: 'Draw this', payload: 'Draw this' }], 'Draw this')).toBe(accepted);
  });
});
