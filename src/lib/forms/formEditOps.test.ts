import { describe, expect, it } from 'vitest';
import { FORM_EDIT_LIMITS, isMutatingOp, parseFormEditOps } from './formEditOps';

const ok = (raw: unknown) => {
  const parsed = parseFormEditOps(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.ops;
};

describe('parseFormEditOps', () => {
  it('reads every op of the vocabulary', () => {
    const ops = ok([
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Email',
        after: 'f1',
        required: true,
        format: 'email',
        width: 'half',
      },
      { op: 'updateField', id: 'f2', label: 'New', clear: ['help'] },
      { op: 'changeKind', id: 'f2', kind: 'select', options: ['A', 'B'] },
      { op: 'removeField', id: 'f2' },
      { op: 'moveField', id: 'f2', after: 'start' },
      { op: 'setCondition', id: 'f2', when: { field: 'f1', op: 'eq', value: false } },
      { op: 'setCondition', id: 'f2', when: null },
      { op: 'updateForm', form: 't1', title: 'Leave', columns: 2 },
      { op: 'clarify', question: 'Which?', options: ['a'] },
      { op: 'unsupported', reason: 'no' },
    ]);
    expect(ops).toHaveLength(10);
  });

  it('is tolerant: yes/true strings, options as labels or objects, columns as text', () => {
    const [add, update, form] = ok([
      {
        op: 'addField',
        form: 't1',
        kind: 'select',
        label: 'Type',
        required: 'yes',
        options: ['A', { label: 'B' }],
      },
      { op: 'updateField', id: 'f1', required: 'no' },
      { op: 'updateForm', form: 't1', columns: '2' },
    ]);
    expect(add).toMatchObject({ required: true, options: ['A', 'B'] });
    expect(update).toMatchObject({ required: false });
    expect(form).toMatchObject({ columns: 2 });
  });

  it('keeps the op order and drops unknown properties', () => {
    const ops = ok([
      { op: 'removeField', id: 'f1', surprise: 1 },
      { op: 'removeField', id: 'f2' },
    ]);
    expect(ops.map((op) => (op as { id: string }).id)).toEqual(['f1', 'f2']);
    expect(ops[0]).not.toHaveProperty('surprise');
  });

  it('refuses a display field, an unknown kind and an unknown op', () => {
    for (const bad of [
      { op: 'addField', form: 't1', kind: 'display', label: 'x' },
      { op: 'changeKind', id: 'f1', kind: 'rating' },
      { op: 'rename', id: 'f1' },
    ]) {
      expect(parseFormEditOps([bad]).ok).toBe(false);
    }
  });

  it('wants exactly one of after and before, and something to change', () => {
    expect(parseFormEditOps([{ op: 'moveField', id: 'f1' }]).ok).toBe(false);
    expect(parseFormEditOps([{ op: 'moveField', id: 'f1', after: 'f2', before: 'f3' }]).ok).toBe(
      false
    );
    expect(parseFormEditOps([{ op: 'updateField', id: 'f1' }]).ok).toBe(false);
    expect(parseFormEditOps([{ op: 'updateForm', form: 't1' }]).ok).toBe(false);
  });

  it('names the first problems, with their path', () => {
    const parsed = parseFormEditOps([{ op: 'addField', form: 't1', kind: 'nope' }]);
    expect(parsed).toMatchObject({ ok: false });
    if (!parsed.ok) expect(parsed.error).toMatch(/^0\.kind/);
  });

  it('caps the number of ops', () => {
    const many = Array.from({ length: FORM_EDIT_LIMITS.ops + 1 }, () => ({
      op: 'removeField',
      id: 'f1',
    }));
    expect(parseFormEditOps(many).ok).toBe(false);
    expect(parseFormEditOps(many.slice(1)).ok).toBe(true);
  });

  it('tells changes from replies', () => {
    const [change, clarify, unsupported] = ok([
      { op: 'removeField', id: 'f1' },
      { op: 'clarify', question: 'Which?' },
      { op: 'unsupported', reason: 'no' },
    ]);
    expect([change, clarify, unsupported].map((op) => isMutatingOp(op!))).toEqual([
      true,
      false,
      false,
    ]);
  });
});
