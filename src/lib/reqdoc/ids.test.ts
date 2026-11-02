import { describe, expect, it } from 'vitest';
import { assignIds, emptyRegistry, formatReqId, parseReqId, parseRegistry } from './ids';

describe('formatReqId / parseReqId', () => {
  it('pads to two digits and grows past 99', () => {
    expect(formatReqId('FR', 3)).toBe('FR-03');
    expect(formatReqId('DATA', 12)).toBe('DATA-12');
    expect(formatReqId('Q', 100)).toBe('Q-100');
  });

  it('reads an id back and rejects anything else', () => {
    expect(parseReqId('FR-03')).toEqual({ kind: 'FR', n: 3 });
    expect(parseReqId('DATA-100')).toEqual({ kind: 'DATA', n: 100 });
    for (const bad of ['FR-0', 'XX-01', 'fr-01', 'FR01', 'FR-', '', 'FR-01 ']) expect(parseReqId(bad)).toBeNull();
  });
});

describe('assignIds', () => {
  it('issues numbers in list order from 1', () => {
    const { ids } = assignIds(emptyRegistry(), 'FR', ['a', 'b', 'c']);
    expect([...ids]).toEqual([
      ['a', 'FR-01'],
      ['b', 'FR-02'],
      ['c', 'FR-03'],
    ]);
  });

  it('keeps the numbers of known sources and gives a new source the next free number', () => {
    const first = assignIds(emptyRegistry(), 'FR', ['a', 'b', 'c']);
    const second = assignIds(first.registry, 'FR', ['a', 'new', 'b', 'c']);
    expect(second.ids.get('a')).toBe('FR-01');
    expect(second.ids.get('b')).toBe('FR-02');
    expect(second.ids.get('c')).toBe('FR-03');
    expect(second.ids.get('new')).toBe('FR-04');
  });

  it('never reuses the number of a removed source', () => {
    const first = assignIds(emptyRegistry(), 'FR', ['a', 'b', 'c']);
    const afterRemove = assignIds(first.registry, 'FR', ['a', 'c']);
    expect(afterRemove.ids.get('c')).toBe('FR-03');
    const afterAdd = assignIds(afterRemove.registry, 'FR', ['a', 'c', 'd']);
    expect(afterAdd.ids.get('d')).toBe('FR-04');
  });

  it('does not reuse the highest number when the last source is removed', () => {
    const first = assignIds(emptyRegistry(), 'FR', ['a', 'b']);
    const removed = assignIds(first.registry, 'FR', ['a']);
    const added = assignIds(removed.registry, 'FR', ['a', 'c']);
    expect(added.ids.get('c')).toBe('FR-03');
  });

  it('gives a source that comes back its old number', () => {
    const first = assignIds(emptyRegistry(), 'FR', ['a', 'b']);
    const removed = assignIds(first.registry, 'FR', ['a']);
    const back = assignIds(removed.registry, 'FR', ['a', 'b']);
    expect(back.ids.get('b')).toBe('FR-02');
  });

  it('numbers each kind on its own and keeps the same source key apart per kind', () => {
    let reg = emptyRegistry();
    reg = assignIds(reg, 'FR', ['t1']).registry;
    const us = assignIds(reg, 'US', ['t1']);
    expect(us.ids.get('t1')).toBe('US-01');
    expect(assignIds(us.registry, 'FR', ['t1', 't2']).ids.get('t2')).toBe('FR-02');
  });

  it('does not change the registry it was given', () => {
    const reg = emptyRegistry();
    assignIds(reg, 'FR', ['a']);
    expect(reg).toEqual({ issued: {}, next: {} });
  });

  it('is stable for source keys that look like object keys', () => {
    const { ids } = assignIds(emptyRegistry(), 'FR', ['__proto__', 'constructor', 'a.b:c']);
    expect([...ids.values()]).toEqual(['FR-01', 'FR-02', 'FR-03']);
  });

  it('survives a JSON round trip', () => {
    const first = assignIds(emptyRegistry(), 'BR', ['g1', 'g2']);
    const stored = parseRegistry(JSON.parse(JSON.stringify(first.registry)));
    expect(stored).toEqual(first.registry);
    expect(assignIds(stored, 'BR', ['g1', 'g2', 'g3']).ids.get('g3')).toBe('BR-03');
  });
});

describe('parseRegistry', () => {
  it('gives an empty registry for anything that is not one', () => {
    for (const raw of [null, undefined, 5, 'x', [], {}]) expect(parseRegistry(raw)).toEqual(emptyRegistry());
  });

  it('drops bad entries and never lets next fall below an issued number', () => {
    const reg = parseRegistry({
      issued: { 'FR:a': 7, 'FR:b': 0, 'FR:c': 'x', 'ZZ:d': 1, nokind: 2 },
      next: { FR: 3, Q: -1 },
    });
    expect(reg.issued).toEqual({ 'FR:a': 7 });
    expect(reg.next).toEqual({ FR: 7 });
  });

  it('keeps a stored next that is above the issued numbers (retired numbers)', () => {
    const reg = parseRegistry({ issued: { 'FR:a': 1 }, next: { FR: 4 } });
    expect(reg.next.FR).toBe(4);
  });
});
