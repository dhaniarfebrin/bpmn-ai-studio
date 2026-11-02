import { describe, expect, it } from 'vitest';
import { fnv1a as fromContext } from './forms/formContext';
import { fnv1a } from './hash';

describe('fnv1a', () => {
  it('gives 8 hex digits and known FNV-1a values', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('a')).toBe('e40c292c');
    expect(fnv1a('foobar')).toBe('bf9cf968');
  });

  it('changes when the text changes', () => {
    expect(fnv1a('task one')).not.toBe(fnv1a('task two'));
  });

  it('is the same function formContext re-exports', () => {
    expect(fromContext).toBe(fnv1a);
  });
});
