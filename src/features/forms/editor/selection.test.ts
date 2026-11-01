import { describe, expect, it } from 'vitest';
import { nextSelection, pruneSelection } from './selection';

const order = ['a', 'b', 'c', 'd', 'e'];
const plain = { range: false, toggle: false };

describe('nextSelection', () => {
  it('a plain click selects only that field', () => {
    expect(nextSelection(['a', 'b'], order, 'c', plain)).toEqual(['c']);
  });

  it('Cmd/Ctrl toggles a field in and out and keeps the others', () => {
    expect(nextSelection(['a'], order, 'c', { range: false, toggle: true })).toEqual(['a', 'c']);
    expect(nextSelection(['a', 'c'], order, 'a', { range: false, toggle: true })).toEqual(['c']);
  });

  it('Shift selects the range from the last selected field, the clicked one last', () => {
    expect(nextSelection(['b'], order, 'd', { range: true, toggle: false })).toEqual([
      'b',
      'c',
      'd',
    ]);
    expect(nextSelection(['d'], order, 'b', { range: true, toggle: false })).toEqual([
      'c',
      'd',
      'b',
    ]);
  });

  it('Shift without a selection behaves like a plain click', () => {
    expect(nextSelection([], order, 'c', { range: true, toggle: false })).toEqual(['c']);
  });
});

describe('pruneSelection', () => {
  it('drops ids that left the form and keeps the same array otherwise', () => {
    const same = ['a', 'b'];
    expect(pruneSelection(same, order)).toBe(same);
    expect(pruneSelection(['a', 'zz'], order)).toEqual(['a']);
  });
});
