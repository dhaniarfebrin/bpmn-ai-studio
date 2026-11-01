import { describe, expect, it } from 'vitest';
import { mergeForm } from './formMerge';
import {
  FormSpecSchema,
  type AiField,
  type AiTaskForm,
  type Field,
  type FormSpec,
} from './formSpec';
import { field, form, ids, rng } from './testUtils';

const ai = (key: string, patch: Partial<AiField> = {}): AiField => ({
  key,
  kind: 'text',
  label: key,
  ...patch,
});
const out = (...fields: AiField[]): AiTaskForm => ({ taskId: 't1', fields });
const aiField = (key: string, patch: Partial<Field> = {}) => field(key, { origin: 'ai', ...patch });
const keys = (spec: FormSpec) => spec.fields.map((f) => f.key);

describe('mergeForm without a stored form', () => {
  it('creates the form: every field new, ids by code', () => {
    const r = mergeForm(undefined, out(ai('a'), ai('b')), {
      newId: ids('n'),
      now: 5,
      model: 'm',
      contextHash: 'h',
    });
    expect(r.spec.fields.map((f) => [f.id, f.key, f.origin])).toEqual([
      ['n1', 'a', 'ai'],
      ['n2', 'b', 'ai'],
    ]);
    expect(r.spec.meta).toEqual({ generatedAt: 5, model: 'm', contextHash: 'h' });
    expect(r.summary).toEqual({ added: 2, updated: 0, removed: 0, kept: 0 });
    expect(FormSpecSchema.safeParse(r.spec).success).toBe(true);
  });
});

describe('mergeForm into a stored form', () => {
  it('keeps user fields and edited AI fields exactly as they are', () => {
    const user = field('note', { label: 'My own label', required: true });
    const edited = aiField('a', { label: 'Edited by hand', edited: true });
    const base = form([edited, user]);
    const r = mergeForm(base, out(ai('a', { label: 'AI wording' }), ai('note', { label: 'AI' })));
    expect(r.spec.fields).toEqual([edited, user]);
    expect(r.summary).toEqual({ added: 0, updated: 0, removed: 0, kept: 2 });
  });

  it('updates an unedited AI field in place and keeps its id', () => {
    const base = form([aiField('a', { label: 'Old' })]);
    const r = mergeForm(base, out(ai('a', { label: 'New', required: true })));
    expect(r.spec.fields).toEqual([
      { id: 'id_a', origin: 'ai', key: 'a', kind: 'text', label: 'New', required: true },
    ]);
    expect(r.updatedIds).toEqual(['id_a']);
  });

  it('does not count an identical field as updated', () => {
    const base = form([aiField('a')]);
    const r = mergeForm(base, out(ai('a')));
    expect(r.summary.updated).toBe(0);
    expect(r.spec.fields).toEqual(base.fields);
  });

  it('removes an unedited AI field the AI dropped, and lists it', () => {
    const base = form([aiField('a'), aiField('b')]);
    const r = mergeForm(base, out(ai('a')));
    expect(keys(r.spec)).toEqual(['a']);
    expect(r.removed.map((f) => f.key)).toEqual(['b']);
    expect(r.summary.removed).toBe(1);
  });

  it('keeps a dropped AI field that a kept field depends on', () => {
    const base = form([
      aiField('type', { kind: 'select', options: [{ value: 'x', label: 'X' }] }),
      field('other', { showIf: { field: 'type', op: 'eq', value: 'x' } }),
    ]);
    const r = mergeForm(base, out(ai('other')));
    expect(keys(r.spec)).toEqual(['type', 'other']);
    expect(r.removed).toEqual([]);
  });

  it('inserts a new key after the field that precedes it in the AI output', () => {
    const base = form([aiField('a'), field('mine'), aiField('c')]);
    const r = mergeForm(base, out(ai('a'), ai('b'), ai('c')), { newId: ids('n') });
    expect(keys(r.spec)).toEqual(['a', 'b', 'mine', 'c']);
    expect(r.addedIds).toEqual(['n1']);
  });

  it('puts a new first field at the top', () => {
    const base = form([aiField('a')]);
    expect(keys(mergeForm(base, out(ai('z'), ai('a'))).spec)).toEqual(['z', 'a']);
  });

  it('ignores a new AI field whose key a kept field already uses', () => {
    const base = form([field('amount', { kind: 'number' })]);
    const r = mergeForm(base, out(ai('amount', { kind: 'text' })));
    expect(r.spec.fields).toEqual(base.fields);
  });

  it('skips a locked form unless forced', () => {
    const base = { ...form([aiField('a')]), meta: { locked: true } };
    const r = mergeForm(base, out(ai('a'), ai('b')));
    expect(r.skipped).toBe('locked');
    expect(r.spec).toBe(base);
    expect(mergeForm(base, out(ai('a'), ai('b')), { force: true }).spec.fields).toHaveLength(2);
  });

  it('keeps form settings and the lock, and stamps the generation', () => {
    const base: FormSpec = {
      ...form([aiField('a')]),
      title: 'My title',
      meta: { locked: false, generatedAt: 1, contextHash: 'old' },
    };
    const r = mergeForm(base, out(ai('a')), { now: 9, contextHash: 'new' });
    expect(r.spec.title).toBe('My title');
    expect(r.spec.meta).toEqual({ locked: false, generatedAt: 9, contextHash: 'new' });
  });

  it('cuts a condition cycle on the AI side, never on a kept field', () => {
    const base = form([field('a', { showIf: { field: 'b', op: 'filled' } }), aiField('b')]);
    const r = mergeForm(base, out(ai('a'), ai('b', { showIf: { field: 'a', op: 'filled' } })));
    expect(r.spec.fields[0].showIf).toEqual({ field: 'b', op: 'filled' });
    expect(r.spec.fields[1].showIf).toBeUndefined();
  });
});

describe('property: edited and user fields never change', () => {
  const KINDS = ['text', 'textarea', 'number', 'date', 'boolean'] as const;
  it('over random stored forms and random AI output', () => {
    const rand = rng(7);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
    for (let round = 0; round < 200; round++) {
      const pool = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
      const stored = pool
        .filter(() => rand() < 0.6)
        .map((key, i): Field => {
          const kind = pick(KINDS);
          const roll = rand();
          if (roll < 0.35) return field(key, { kind, label: `user ${i}` });
          if (roll < 0.6) return aiField(key, { kind, label: `edited ${i}`, edited: true });
          return aiField(key, { kind, label: `ai ${i}` });
        });
      const base = form(stored);
      const aiOut = pool
        .filter(() => rand() < 0.6)
        .map((key) => ai(key, { kind: pick(KINDS), label: `new ${key}`, required: rand() < 0.5 }));
      if (aiOut.length === 0) continue;
      const r = mergeForm(base, out(...aiOut), { newId: ids(`r${round}_`) });
      const protectedBefore = stored.filter((f) => f.origin === 'user' || f.edited);
      for (const f of protectedBefore) expect(r.spec.fields).toContainEqual(f);
      // Relative order of kept fields is unchanged.
      const order = (fields: Field[]) =>
        fields.filter((f) => protectedBefore.some((p) => p.id === f.id)).map((f) => f.id);
      expect(order(r.spec.fields)).toEqual(order(stored));
      expect(FormSpecSchema.safeParse(r.spec).success).toBe(true);
    }
  });
});
