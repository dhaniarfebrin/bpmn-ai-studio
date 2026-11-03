import { describe, expect, it } from 'vitest';
import { fitRows, visibleBranches } from './layout';

// The decision card: 4 branches of pitch 126, floor 96, 40 px for the "+n more" line.
describe('fitRows', () => {
  it('keeps the ideal pitch when everything fits', () => {
    expect(fitRows(4, 600, 126, 96, 40)).toEqual({ rows: 4, pitch: 126, more: 0 });
  });

  it('shrinks the pitch down to the floor before leaving rows out', () => {
    expect(fitRows(4, 400, 126, 96, 40)).toEqual({ rows: 4, pitch: 100, more: 0 });
  });

  it('leaves rows out below the floor and keeps room for the pill (4 branches, 2-line title)', () => {
    // 418 free for a one-line title; a two-line title takes 42 more
    expect(fitRows(4, 418 - 42 - 60, 126, 96, 40)).toEqual({ rows: 2, pitch: 96, more: 2 });
  });

  it('keeps the pill room even when all rows fit if asked (8 fields, 4 shown, more behind)', () => {
    expect(fitRows(4, 440, 108, 94, 40, true)).toEqual({ rows: 4, pitch: 100, more: 0 });
    expect(fitRows(4, 400, 108, 94, 40, true)).toEqual({ rows: 3, pitch: 94, more: 1 });
  });

  it('shows nothing when no height is left', () => {
    expect(fitRows(8, 0, 108, 94, 40)).toEqual({ rows: 0, pitch: 94, more: 8 });
    expect(fitRows(8, -50, 108, 94, 40)).toEqual({ rows: 0, pitch: 94, more: 8 });
  });

  it('is fine with no rows at all', () => {
    expect(fitRows(0, 300, 108, 94)).toEqual({ rows: 0, pitch: 108, more: 0 });
  });
});

describe('visibleBranches', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((flowId) => ({ flowId }));

  it('lists the first branches in order', () => {
    expect(visibleBranches(six, 'b', 4).map((b) => b.flowId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps the chosen branch when it is the 6th of 6: it takes the last slot', () => {
    expect(visibleBranches(six, 'f', 4).map((b) => b.flowId)).toEqual(['a', 'b', 'c', 'f']);
    expect(visibleBranches(six, 'f', 1).map((b) => b.flowId)).toEqual(['f']);
  });

  it('shows nothing when no row fits', () => {
    expect(visibleBranches(six, 'f', 0)).toEqual([]);
  });
});
