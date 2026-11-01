import { describe, expect, it } from 'vitest';
import {
  HISTORY_CAP,
  addField,
  applyOp,
  applyTemplate,
  canRedo,
  canUndo,
  changeKind,
  duplicateField,
  historyReducer,
  initHistory,
  moveField,
  moveFieldBy,
  removeField,
  updateField,
  updateForm,
  type OpResult,
} from './formOps';
import { condCycleKeys } from './formConditions';
import { FormSpecSchema, createFormSpec, type FormSpec } from './formSpec';
import { field, form, ids, rng } from './testUtils';

const must = (r: OpResult): FormSpec => {
  if (!r.ok) throw new Error(`op failed: ${r.error} ${r.detail ?? ''}`);
  return r.spec;
};
const keys = (s: FormSpec) => s.fields.map((f) => f.key);
const opts = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
];

describe('addField', () => {
  it('appends with an id from code, origin user and a key from the label', () => {
    const s = must(
      addField(createFormSpec('t'), { kind: 'text', label: 'Start date' }, { newId: ids() })
    );
    expect(s.fields).toEqual([
      { id: 'n1', origin: 'user', key: 'startDate', kind: 'text', label: 'Start date' },
    ]);
  });

  it('makes the key unique when the label repeats', () => {
    let s = createFormSpec('t');
    for (let i = 0; i < 3; i++) s = must(addField(s, { kind: 'text', label: 'Note' }));
    expect(keys(s)).toEqual(['note', 'note2', 'note3']);
  });

  it('honors a given key, rejects a taken or invalid one', () => {
    const s = form([field('a')]);
    expect(must(addField(s, { kind: 'text', label: 'X', key: 'custom' })).fields[1].key).toBe(
      'custom'
    );
    expect(addField(s, { kind: 'text', label: 'X', key: 'a' })).toMatchObject({
      ok: false,
      error: 'keyTaken',
    });
    expect(addField(s, { kind: 'text', label: 'X', key: 'Not valid' })).toMatchObject({
      ok: false,
      error: 'keyInvalid',
    });
  });

  it('places by index (clamped) or after a field', () => {
    const s = form([field('a'), field('b'), field('c')]);
    expect(keys(must(addField(s, { kind: 'text', label: 'N' }, { index: 1 })))).toEqual([
      'a',
      'n',
      'b',
      'c',
    ]);
    expect(keys(must(addField(s, { kind: 'text', label: 'N' }, { index: -5 })))).toEqual([
      'n',
      'a',
      'b',
      'c',
    ]);
    expect(keys(must(addField(s, { kind: 'text', label: 'N' }, { index: 99 })))).toEqual([
      'a',
      'b',
      'c',
      'n',
    ]);
    expect(keys(must(addField(s, { kind: 'text', label: 'N' }, { afterId: 'id_b' })))).toEqual([
      'a',
      'b',
      'n',
      'c',
    ]);
  });

  it('needs options for choice kinds and returns the old state on failure', () => {
    const s = form([field('a')]);
    const r = addField(s, { kind: 'select', label: 'Pick' });
    expect(r).toMatchObject({ ok: false, error: 'optionsRequired' });
    expect(r.spec).toBe(s);
    expect(must(addField(s, { kind: 'select', label: 'Pick', options: opts })).fields).toHaveLength(
      2
    );
  });

  it('rejects a showIf that points at itself or at nothing', () => {
    const s = form([field('a')]);
    expect(
      addField(s, { kind: 'text', label: 'B', key: 'b', showIf: { field: 'b', op: 'filled' } })
    ).toMatchObject({ error: 'condSelf' });
    expect(
      addField(s, { kind: 'text', label: 'B', showIf: { field: 'ghost', op: 'filled' } })
    ).toMatchObject({ error: 'condRefMissing' });
    expect(
      must(addField(s, { kind: 'text', label: 'B', showIf: { field: 'a', op: 'filled' } }))
        .fields[1].showIf
    ).toBeDefined();
  });

  it('stops at the field limit', () => {
    let s = createFormSpec('t');
    for (let i = 0; i < 100; i++) s = must(addField(s, { kind: 'text', label: 'f' }));
    expect(addField(s, { kind: 'text', label: 'f' })).toMatchObject({ ok: false, error: 'limit' });
  });

  it('does not mutate the input', () => {
    const s = form([field('a')]);
    const copy = structuredClone(s);
    addField(s, { kind: 'text', label: 'B' });
    expect(s).toEqual(copy);
  });
});

describe('updateField', () => {
  it('changes props and shares untouched fields', () => {
    const s = form([field('a'), field('b')]);
    const r = must(updateField(s, 'id_a', { label: 'Alpha', required: true }));
    expect(r.fields[0]).toMatchObject({ label: 'Alpha', required: true });
    expect(r.fields[1]).toBe(s.fields[1]);
  });

  it('undefined clears a prop, and an empty rules object disappears', () => {
    const s = form([field('a', { help: 'h', rules: { maxLength: 5 } })]);
    const r = must(updateField(s, 'id_a', { help: undefined, rules: {} }));
    expect(r.fields[0]).not.toHaveProperty('help');
    expect(r.fields[0]).not.toHaveProperty('rules');
  });

  it('is a no-op (same reference) when nothing changes', () => {
    const s = form([field('a', { rules: { maxLength: 5 } })]);
    expect(must(updateField(s, 'id_a', { label: 'a' }))).toBe(s);
    expect(must(updateField(s, 'id_a', { rules: { maxLength: 5 } }))).toBe(s);
  });

  it('marks an AI field edited, leaves user fields alone, never touches id or origin', () => {
    const s = form([field('a', { origin: 'ai' }), field('b')]);
    const r = must(updateField(s, 'id_a', { label: 'Mine' }));
    expect(r.fields[0]).toMatchObject({ origin: 'ai', edited: true });
    const u = must(updateField(s, 'id_b', { label: 'Mine' }));
    expect(u.fields[1]).not.toHaveProperty('edited');
    const forced = must(
      updateField(s, 'id_a', { id: 'hack', origin: 'user', label: 'x' } as never)
    );
    expect(forced.fields[0]).toMatchObject({ id: 'id_a', origin: 'ai' });
  });

  it('keeps min: 0', () => {
    const s = form([field('n', { kind: 'number' })]);
    expect(must(updateField(s, 'id_n', { rules: { min: 0 } })).fields[0].rules).toEqual({ min: 0 });
  });

  it('rejects an unknown id, a taken or invalid key', () => {
    const s = form([field('a'), field('b')]);
    expect(updateField(s, 'nope', { label: 'x' })).toMatchObject({ error: 'notFound' });
    expect(updateField(s, 'id_a', { key: 'b' })).toMatchObject({ error: 'keyTaken' });
    expect(updateField(s, 'id_a', { key: 'no good' })).toMatchObject({ error: 'keyInvalid' });
  });

  it('rename updates showIf references in the form and marks AI dependents edited', () => {
    const s = form([
      field('type'),
      field('why', { origin: 'ai', showIf: { field: 'type', op: 'filled' } }),
      field('other', { showIf: { field: 'type', op: 'filled' } }),
    ]);
    const r = must(updateField(s, 'id_type', { key: 'leaveType' }));
    expect(r.fields[1]).toMatchObject({ showIf: { field: 'leaveType' }, edited: true });
    expect(r.fields[2].showIf?.field).toBe('leaveType');
    expect(r.fields[2]).not.toHaveProperty('edited');
  });

  it('rejects a showIf to self, to a missing field, or one that makes a cycle', () => {
    const s = form([field('a'), field('b', { showIf: { field: 'a', op: 'filled' } })]);
    expect(updateField(s, 'id_a', { showIf: { field: 'a', op: 'filled' } })).toMatchObject({
      error: 'condSelf',
    });
    expect(updateField(s, 'id_a', { showIf: { field: 'ghost', op: 'filled' } })).toMatchObject({
      error: 'condRefMissing',
    });
    expect(updateField(s, 'id_a', { showIf: { field: 'b', op: 'filled' } })).toMatchObject({
      error: 'condCycle',
    });
  });

  it('rejects removing the last option of a choice field, and a bad rule value', () => {
    const s = form([field('a', { kind: 'select', options: opts }), field('n', { kind: 'number' })]);
    expect(updateField(s, 'id_a', { options: [] })).toMatchObject({
      ok: false,
      error: 'optionsRequired',
    });
    expect(updateField(s, 'id_n', { rules: { decimals: 99 } })).toMatchObject({
      ok: false,
      error: 'invalidField',
    });
    expect(must(updateField(s, 'id_a', { options: [opts[0]] })).fields[0].options).toHaveLength(1);
  });
});

describe('changeKind', () => {
  it('drops props the new kind does not take and the default value', () => {
    const s = form([
      field('a', { placeholder: 'p', format: 'email', defaultValue: 'x', rules: { maxLength: 5 } }),
    ]);
    const r = must(changeKind(s, 'id_a', 'number'));
    expect(r.fields[0]).toEqual({
      id: 'id_a',
      origin: 'user',
      key: 'a',
      kind: 'number',
      label: 'a',
      placeholder: 'p',
    });
  });

  it('keeps rules the new kind takes', () => {
    const s = form([field('a', { kind: 'number', rules: { min: 1, max: 9, step: 1 } })]);
    expect(must(changeKind(s, 'id_a', 'currency')).fields[0].rules).toEqual({ min: 1, max: 9 });
  });

  it('needs options for a choice kind, from the field or the caller', () => {
    const s = form([field('a')]);
    expect(changeKind(s, 'id_a', 'radio')).toMatchObject({ ok: false, error: 'optionsRequired' });
    expect(must(changeKind(s, 'id_a', 'radio', { options: opts })).fields[0].options).toEqual(opts);
    const sel = form([field('a', { kind: 'select', options: opts })]);
    expect(must(changeKind(sel, 'id_a', 'radio')).fields[0].options).toEqual(opts);
    expect(must(changeKind(sel, 'id_a', 'text')).fields[0]).not.toHaveProperty('options');
  });

  it('is a no-op for the same kind, marks AI fields edited, and fails on unknown ids', () => {
    const s = form([field('a', { origin: 'ai' })]);
    expect(must(changeKind(s, 'id_a', 'text'))).toBe(s);
    expect(must(changeKind(s, 'id_a', 'textarea')).fields[0]).toMatchObject({
      kind: 'textarea',
      edited: true,
    });
    expect(changeKind(s, 'nope', 'text')).toMatchObject({ error: 'notFound' });
  });

  it('a divider keeps no input props', () => {
    const s = form([field('a', { required: true, help: 'h' })]);
    expect(must(changeKind(s, 'id_a', 'divider')).fields[0]).not.toHaveProperty('required');
  });
});

describe('removeField', () => {
  it('removes and clears showIf references, marking AI dependents edited', () => {
    const s = form([
      field('a'),
      field('b', { origin: 'ai', showIf: { field: 'a', op: 'filled' } }),
      field('c', { showIf: { field: 'a', op: 'filled' } }),
      field('d', { showIf: { field: 'b', op: 'filled' } }),
    ]);
    const r = must(removeField(s, 'id_a'));
    expect(keys(r)).toEqual(['b', 'c', 'd']);
    expect(r.fields[0]).not.toHaveProperty('showIf');
    expect(r.fields[0]).toMatchObject({ edited: true });
    expect(r.fields[1]).not.toHaveProperty('showIf');
    expect(r.fields[2]).toBe(s.fields[3]);
  });

  it('fails on an unknown id with the old state', () => {
    const s = form([field('a')]);
    const r = removeField(s, 'nope');
    expect(r).toMatchObject({ ok: false, error: 'notFound' });
    expect(r.spec).toBe(s);
  });
});

describe('moveField', () => {
  const s = form([field('a'), field('b'), field('c'), field('d')]);

  it('moves to an index', () => {
    expect(keys(must(moveField(s, 'id_a', 2)))).toEqual(['b', 'c', 'a', 'd']);
    expect(keys(must(moveField(s, 'id_d', 0)))).toEqual(['d', 'a', 'b', 'c']);
  });

  it('clamps and treats same position as a no-op', () => {
    expect(keys(must(moveField(s, 'id_a', 99)))).toEqual(['b', 'c', 'd', 'a']);
    expect(must(moveField(s, 'id_b', 1))).toBe(s);
    expect(must(moveField(s, 'id_a', -3))).toBe(s);
  });

  it('moveFieldBy steps up and down and stops at the ends', () => {
    expect(keys(must(moveFieldBy(s, 'id_c', -1)))).toEqual(['a', 'c', 'b', 'd']);
    expect(keys(must(moveFieldBy(s, 'id_c', 1)))).toEqual(['a', 'b', 'd', 'c']);
    expect(must(moveFieldBy(s, 'id_a', -1))).toBe(s);
    expect(moveFieldBy(s, 'nope', 1)).toMatchObject({ error: 'notFound' });
  });
});

describe('duplicateField', () => {
  it('inserts a copy after the source with a new id and unique key, as a user field', () => {
    const s = form([field('a', { origin: 'ai', edited: true, label: 'A' }), field('b')]);
    const r = must(duplicateField(s, 'id_a', { newId: ids() }));
    expect(keys(r)).toEqual(['a', 'a2', 'b']);
    expect(r.fields[1]).toMatchObject({ id: 'n1', origin: 'user', label: 'A' });
    expect(r.fields[1]).not.toHaveProperty('edited');
  });

  it('fails for unknown ids', () => {
    expect(duplicateField(form([]), 'x')).toMatchObject({ error: 'notFound' });
  });
});

describe('applyTemplate', () => {
  it('inserts all drafts at once with unique keys', () => {
    const s = form([field('email')]);
    const r = must(
      applyTemplate(
        s,
        [
          { kind: 'text', label: 'Name', key: 'fullName' },
          { kind: 'text', label: 'Email', key: 'email', format: 'email' },
        ],
        { newId: ids() }
      )
    );
    expect(keys(r)).toEqual(['email', 'fullName', 'email2']);
    expect(r.fields.map((f) => f.id)).toEqual(['id_email', 'n1', 'n2']);
  });

  it('remaps a showIf between drafts when a key was renamed', () => {
    const s = form([field('decision')]);
    const r = must(
      applyTemplate(s, [
        { kind: 'boolean', label: 'Decision', key: 'decision' },
        {
          kind: 'textarea',
          label: 'Note',
          key: 'note',
          showIf: { field: 'decision', op: 'eq', value: false },
        },
      ])
    );
    expect(r.fields[2].showIf?.field).toBe('decision2');
  });

  it('is all or nothing', () => {
    const s = form([field('a')]);
    const r = applyTemplate(s, [
      { kind: 'text', label: 'Ok' },
      { kind: 'select', label: 'Bad' },
    ]);
    expect(r).toMatchObject({ ok: false, error: 'optionsRequired' });
    expect(r.spec).toBe(s);
    expect(
      applyTemplate(s, [{ kind: 'text', label: 'X', showIf: { field: 'ghost', op: 'filled' } }])
    ).toMatchObject({ error: 'condRefMissing' });
  });

  it('an empty template is a no-op, and placement works', () => {
    const s = form([field('a'), field('b')]);
    expect(must(applyTemplate(s, []))).toBe(s);
    expect(
      keys(
        must(
          applyTemplate(
            s,
            [
              { kind: 'text', label: 'X' },
              { kind: 'text', label: 'Y' },
            ],
            { index: 1 }
          )
        )
      )
    ).toEqual(['a', 'x', 'y', 'b']);
  });
});

describe('updateForm', () => {
  it('sets title, description, submit label, columns and the AI lock', () => {
    const s = must(
      updateForm(createFormSpec('t'), {
        title: 'Leave',
        description: 'Ask for leave',
        submitLabel: 'Send',
        columns: 2,
        locked: true,
      })
    );
    expect(s).toMatchObject({
      title: 'Leave',
      description: 'Ask for leave',
      submitLabel: 'Send',
      columns: 2,
      meta: { locked: true },
    });
    const open = must(updateForm(s, { locked: false }));
    expect(open.meta).toEqual({});
  });

  it('clears a value with undefined, no-ops when equal, rejects invalid values', () => {
    const s = must(updateForm(createFormSpec('t'), { title: 'T' }));
    expect(s.title).toBe('T');
    expect(must(updateForm(s, { title: undefined }))).not.toHaveProperty('title');
    expect(must(updateForm(s, { title: 'T' }))).toBe(s);
    expect(updateForm(s, { title: 'x'.repeat(200) })).toMatchObject({
      ok: false,
      error: 'invalidForm',
    });
    expect(updateForm(s, { columns: 3 as never })).toMatchObject({ ok: false });
  });
});

describe('property: random op sequences keep the form valid', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
      let s = createFormSpec('t');
      let counter = 0;
      const newId = () => `p${++counter}`;
      const kinds = ['text', 'number', 'date', 'boolean', 'textarea'] as const;
      for (let step = 0; step < 150; step++) {
        const target = s.fields.length ? pick(s.fields) : undefined;
        const roll = rand();
        let r: OpResult;
        if (roll < 0.3 || !target)
          r = addField(
            s,
            { kind: pick(kinds), label: pick(['Note', 'Date', 'Amount', 'Name']) },
            { index: Math.floor(rand() * 8), newId }
          );
        else if (roll < 0.45) r = removeField(s, target.id);
        else if (roll < 0.6) r = moveField(s, target.id, Math.floor(rand() * s.fields.length));
        else if (roll < 0.7) r = duplicateField(s, target.id, { newId });
        else if (roll < 0.8)
          r = updateField(s, target.id, {
            label: `L${step}`,
            key: rand() < 0.3 ? pick(['x', 'y', 'z', 'note']) : target.key,
          });
        else if (roll < 0.9)
          r = updateField(s, target.id, { showIf: { field: pick(s.fields).key, op: 'filled' } });
        else
          r = applyTemplate(
            s,
            [
              { kind: 'text', label: 'T1', key: 'tpl' },
              { kind: 'text', label: 'T2', key: 'tpl2', showIf: { field: 'tpl', op: 'filled' } },
            ],
            { newId }
          );
        expect(r).toBeDefined();
        if (!r.ok) expect(r.spec).toBe(s);
        s = r.spec;
        const parsed = FormSpecSchema.safeParse(s);
        expect(parsed.success, parsed.success ? '' : parsed.error.issues[0].message).toBe(true);
        expect(new Set(s.fields.map((f) => f.id)).size).toBe(s.fields.length);
        expect(new Set(s.fields.map((f) => f.key)).size).toBe(s.fields.length);
        expect(condCycleKeys(s.fields)).toEqual([]);
        for (const f of s.fields) {
          if (f.showIf)
            expect(s.fields.some((o) => o.key === f.showIf!.field && o.id !== f.id)).toBe(true);
        }
      }
    });
  }

  it('an edited AI field survives any op that does not target it, unchanged', () => {
    const rand = rng(99);
    let s = form([
      field('a', { origin: 'ai', edited: true, label: 'Mine' }),
      field('b'),
      field('c'),
    ]);
    const snapshot = structuredClone(s.fields[0]);
    let counter = 0;
    for (let i = 0; i < 60; i++) {
      const others = s.fields.filter((f) => f.id !== 'id_a');
      const t = others.length ? others[Math.floor(rand() * others.length)] : undefined;
      const r =
        !t || rand() < 0.4
          ? addField(
              s,
              { kind: 'text', label: 'N' },
              { index: Math.floor(rand() * 6), newId: () => `q${++counter}` }
            )
          : rand() < 0.5
            ? moveField(s, t.id, Math.floor(rand() * s.fields.length))
            : removeField(s, t.id);
      s = r.spec;
    }
    expect(s.fields.find((f) => f.id === 'id_a')).toEqual(snapshot);
  });
});

describe('history', () => {
  const a = form([field('a')]);
  const b = must(addField(a, { kind: 'text', label: 'B' }));
  const c = must(addField(b, { kind: 'text', label: 'C' }));

  it('commit, undo, redo', () => {
    let h = initHistory(a);
    expect(canUndo(h)).toBe(false);
    h = historyReducer(h, { type: 'commit', spec: b });
    h = historyReducer(h, { type: 'commit', spec: c });
    expect(h.present).toBe(c);
    h = historyReducer(h, { type: 'undo' });
    expect(h.present).toBe(b);
    expect(canRedo(h)).toBe(true);
    h = historyReducer(h, { type: 'undo' });
    expect(h.present).toBe(a);
    expect(historyReducer(h, { type: 'undo' })).toBe(h);
    h = historyReducer(h, { type: 'redo' });
    h = historyReducer(h, { type: 'redo' });
    expect(h.present).toBe(c);
    expect(historyReducer(h, { type: 'redo' })).toBe(h);
  });

  it('a new commit clears redo', () => {
    let h = historyReducer(initHistory(a), { type: 'commit', spec: b });
    h = historyReducer(h, { type: 'undo' });
    h = historyReducer(h, { type: 'commit', spec: c });
    expect(h.future).toEqual([]);
  });

  it('committing the same spec adds no step', () => {
    const h = initHistory(a);
    expect(historyReducer(h, { type: 'commit', spec: a })).toBe(h);
  });

  it('keeps at most HISTORY_CAP undo steps and drops the oldest', () => {
    let h = initHistory(a);
    const specs: FormSpec[] = [a];
    for (let i = 0; i < HISTORY_CAP + 20; i++) {
      const next = must(addField(h.present, { kind: 'text', label: 'x' }));
      specs.push(next);
      h = historyReducer(h, { type: 'commit', spec: next });
    }
    expect(h.past).toHaveLength(HISTORY_CAP);
    expect(h.past[0]).toBe(specs[specs.length - 1 - HISTORY_CAP]);
    // Structural sharing: unchanged fields are the same objects across steps.
    expect(h.present.fields[0]).toBe(a.fields[0]);
  });

  it('coalesces consecutive commits with the same key into one undo step', () => {
    let h = initHistory(a);
    let cur = a;
    for (const label of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
      cur = must(updateField(cur, 'id_a', { label }));
      h = historyReducer(h, { type: 'commit', spec: cur, coalesce: 'label:id_a' });
    }
    expect(h.past).toHaveLength(1);
    expect(h.present.fields[0].label).toBe('Hello');
    h = historyReducer(h, { type: 'undo' });
    expect(h.present).toBe(a);
    // After undo/redo coalescing starts over.
    h = historyReducer(h, { type: 'redo' });
    const next = must(updateField(h.present, 'id_a', { label: 'World' }));
    h = historyReducer(h, { type: 'commit', spec: next, coalesce: 'label:id_a' });
    expect(h.past).toHaveLength(2);
    const other = must(updateField(next, 'id_a', { help: 'x' }));
    h = historyReducer(h, { type: 'commit', spec: other, coalesce: 'help:id_a' });
    expect(h.past).toHaveLength(3);
  });

  it('reset starts a fresh history', () => {
    let h = historyReducer(initHistory(a), { type: 'commit', spec: b });
    h = historyReducer(h, { type: 'reset', spec: c });
    expect(h).toEqual({ past: [], present: c, future: [] });
  });

  it('applyOp commits successes and leaves history alone on failure or no-op', () => {
    const h = initHistory(a);
    const good = applyOp(h, (s) => addField(s, { kind: 'text', label: 'B' }));
    expect(good.result.ok).toBe(true);
    expect(good.history.past).toHaveLength(1);
    const bad = applyOp(h, (s) => removeField(s, 'nope'));
    expect(bad.result.ok).toBe(false);
    expect(bad.history).toBe(h);
    const noop = applyOp(h, (s) => moveField(s, 'id_a', 0));
    expect(noop.history).toBe(h);
  });
});
