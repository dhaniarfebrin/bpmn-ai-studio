import { describe, expect, it } from 'vitest';
import { digestHash, hashSlice, sectionHash } from './digest';
import { richLeaveInput } from './fixtures';

describe('hashSlice', () => {
  it('is stable and tells slices apart', () => {
    expect(hashSlice({ a: 1 })).toBe(hashSlice({ a: 1 }));
    expect(hashSlice({ a: 1 })).not.toBe(hashSlice({ a: 2 }));
  });
});

describe('digestHash', () => {
  it('ignores timestamps, canvas layout and engine data', () => {
    const input = richLeaveInput();
    const before = digestHash(input);
    input.graph.meta.updatedAt = '2030-01-01T00:00:00.000Z';
    input.graph.meta.editHistory.push({ timestamp: 't', prompt: 'p', summary: 's' });
    input.graph.elements[1] = {
      ...input.graph.elements[1],
      layout: { center: { x: 5, y: 5 }, scale: 1 },
      ext: { attrs: { 'camunda:topic': 'secret-topic' } },
    };
    expect(digestHash(input)).toBe(before);
  });

  it('changes when a step is renamed, a field changes or the decision changes', () => {
    const base = digestHash(richLeaveInput());
    const renamed = richLeaveInput();
    renamed.graph.elements[1] = { ...renamed.graph.elements[1], name: 'Request leave' };
    expect(digestHash(renamed)).not.toBe(base);

    const edited = richLeaveInput();
    edited.forms.t_form.fields[0] = { ...edited.forms.t_form.fields[0], label: 'Full name' };
    expect(digestHash(edited)).not.toBe(base);

    const decided = richLeaveInput();
    decided.dmn!.decisions[0] = { ...decided.dmn!.decisions[0], name: 'Leave routing' };
    expect(digestHash(decided)).not.toBe(base);
  });

  it('does not depend on the key order of the forms', () => {
    const a = richLeaveInput();
    const b = richLeaveInput();
    b.forms = Object.fromEntries(Object.entries(b.forms).reverse());
    expect(digestHash(a)).toBe(digestHash(b));
  });
});

describe('sectionHash', () => {
  const items = [{ text: 'x', refs: [], status: 'ok' as const, origin: 'derived' as const }];

  it('a derived section ignores the digest, an ai or mixed one follows it', () => {
    expect(sectionHash('derived', items, 'one')).toBe(sectionHash('derived', items, 'two'));
    expect(sectionHash('mixed', items, 'one')).not.toBe(sectionHash('mixed', items, 'two'));
    expect(sectionHash('ai', items, 'one')).not.toBe(sectionHash('ai', items, 'two'));
  });

  it('follows the items', () => {
    const other = [{ ...items[0], text: 'y' }];
    expect(sectionHash('derived', items, 'one')).not.toBe(sectionHash('derived', other, 'one'));
  });
});
