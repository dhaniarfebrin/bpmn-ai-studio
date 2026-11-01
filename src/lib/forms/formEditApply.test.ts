import { describe, expect, it } from 'vitest';
import { applyFormEdit, buildAliases, optionsFor, type EditTarget } from './formEditApply';
import { FormEditOpsSchema, type FormEditOp } from './formEditOps';
import { FormSpecSchema, type Field } from './formSpec';
import { field, form, ids } from './testUtils';

// Parses ops through the schema, so a test writes them the way the model does.
const ops = (...raw: Record<string, unknown>[]): FormEditOp[] => FormEditOpsSchema.parse(raw);

const leave: Field[] = [
  field('startDate', { kind: 'date', label: 'Start date', origin: 'ai' }),
  field('approved', { kind: 'boolean', label: 'Approve?', origin: 'ai' }),
  field('note', {
    kind: 'textarea',
    label: 'Note',
    origin: 'ai',
    showIf: { field: 'approved', op: 'eq', value: false },
  }),
  field('leaveType', {
    kind: 'select',
    label: 'Leave type',
    origin: 'ai',
    options: [
      { value: 'annual', label: 'Annual' },
      { value: 'sick', label: 'Sick' },
    ],
  }),
];
const t1: EditTarget = { taskId: 'task1', task: 'Review', form: form(leave, 'task1') };
const t2: EditTarget = {
  taskId: 'task2',
  task: 'Fill',
  form: form([field('name', { origin: 'ai', label: 'Name' })], 'task2'),
};
const empty: EditTarget = { taskId: 'task3', task: 'Empty' };

// Aliases for [t1, t2, empty]: t1 f1..f4 (startDate, approved, note, leaveType), t2 f5 (name), t3 none.
function run(raw: Record<string, unknown>[], targets: EditTarget[] = [t1, t2, empty]) {
  return applyFormEdit(targets, buildAliases(targets), ops(...raw), { newId: ids('new') });
}
function good(raw: Record<string, unknown>[], targets?: EditTarget[]) {
  const result = run(raw, targets);
  if (!result.ok) throw new Error(`op ${result.opIndex}: ${result.text}`);
  return result;
}
const specOf = (result: ReturnType<typeof good>, taskId = 'task1') =>
  result.forms.find((f) => f.taskId === taskId)!;

describe('aliases', () => {
  it('numbers forms t1.. and fields f1.. across all forms, in order', () => {
    const aliases = buildAliases([t1, t2, empty]);
    expect([...aliases.forms]).toEqual([
      ['t1', 'task1'],
      ['t2', 'task2'],
      ['t3', 'task3'],
    ]);
    expect(aliases.fields.get('f2')).toEqual({ taskId: 'task1', id: 'id_approved' });
    expect(aliases.fields.get('f5')).toEqual({ taskId: 'task2', id: 'id_name' });
    expect(aliases.fields.has('f6')).toBe(false);
  });
});

describe('addField', () => {
  it('adds after an alias, with a key made from the label and the AI as origin', () => {
    const result = good([
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Email',
        after: 'f1',
        required: true,
        format: 'email',
      },
    ]);
    const spec = specOf(result);
    expect(spec.fields.map((f) => f.key)).toEqual([
      'startDate',
      'email',
      'approved',
      'note',
      'leaveType',
    ]);
    expect(spec.fields[1]).toMatchObject({
      id: 'new1',
      origin: 'ai',
      required: true,
      format: 'email',
    });
    expect(FormSpecSchema.safeParse(spec).success).toBe(true);
    expect(result.changes).toEqual([{ kind: 'added', taskId: 'task1', label: 'Email', what: [] }]);
  });

  it('gives every added field origin ai, also when a later op in the reply changes it, and a new form too', () => {
    const result = good([
      { op: 'addField', form: 't1', kind: 'text', label: 'Email' },
      { op: 'addField', form: 't3', kind: 'text', label: 'Reason' },
    ]);
    const added = specOf(result).fields.find((f) => f.key === 'email')!;
    expect(added.origin).toBe('ai');
    expect(added.edited).toBeUndefined();
    expect(specOf(result, 'task3').fields[0]).toMatchObject({ origin: 'ai' });
    // Existing fields keep their origin.
    expect(specOf(result).fields.filter((f) => f.origin !== 'ai')).toEqual([]);
  });

  it('keeps a hand-written field user-owned when the reply changes it', () => {
    const mine: EditTarget = {
      taskId: 'task4',
      task: 'Mine',
      form: form([field('phone', { origin: 'user', label: 'Phone' })], 'task4'),
    };
    const result = good([{ op: 'updateField', id: 'f1', label: 'Phone number' }], [mine]);
    expect(specOf(result, 'task4').fields[0]).toMatchObject({ origin: 'user', label: 'Phone number' });
  });

  it('puts the field at the start or the end', () => {
    expect(
      specOf(good([{ op: 'addField', form: 't1', kind: 'text', label: 'A', after: 'start' }]))
        .fields[0]!.key
    ).toBe('a');
    expect(
      specOf(good([{ op: 'addField', form: 't1', kind: 'text', label: 'Z' }])).fields.at(-1)!.key
    ).toBe('z');
  });

  it('turns option labels into values and rejects options on a text field', () => {
    const spec = specOf(
      good([
        {
          op: 'addField',
          form: 't1',
          kind: 'select',
          label: 'Mode',
          options: ['Full day', 'Half day', 'full day'],
        },
      ])
    );
    expect(spec.fields.at(-1)!.options).toEqual([
      { value: 'fullDay', label: 'Full day' },
      { value: 'halfDay', label: 'Half day' },
    ]);
    const bad = run([{ op: 'addField', form: 't1', kind: 'text', label: 'Mode', options: ['A'] }]);
    expect(bad).toMatchObject({ ok: false, opIndex: 0 });
  });

  it('creates the form of a task that has none, and reports it as new', () => {
    const result = good([{ op: 'addField', form: 't3', kind: 'text', label: 'Reason' }]);
    expect(result.newForms).toEqual(['task3']);
    expect(specOf(result, 'task3')).toMatchObject({ taskId: 'task3', fields: [{ key: 'reason' }] });
  });

  it('writes no form for a task whose ops add nothing', () => {
    const result = good([{ op: 'updateForm', form: 't3', title: 'Hello' }]);
    expect(result.forms).toEqual([]);
    expect(result.newForms).toEqual([]);
  });

  it('keeps a valid free key and falls back to a made one, with a diagnostic', () => {
    const own = specOf(
      good([{ op: 'addField', form: 't1', kind: 'text', label: 'Email', key: 'workEmail' }])
    );
    expect(own.fields.at(-1)!.key).toBe('workEmail');
    const result = good([
      { op: 'addField', form: 't1', kind: 'text', label: 'X', key: 'Work Email' },
      { op: 'addField', form: 't1', kind: 'text', label: 'Y', key: 'approved' },
    ]);
    expect(
      specOf(result)
        .fields.slice(-2)
        .map((f) => f.key)
    ).toEqual(['workEmail', 'approved2']);
    expect(result.diagnostics.map((d) => d.code)).toEqual(['keyFallback', 'keyFallback']);
  });

  it('adds a field with a condition on another field, by alias, with yes/no and labels mapped', () => {
    const result = good([
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Why',
        showIf: { field: 'f2', op: 'eq', value: 'no' },
      },
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Proof',
        showIf: { field: 'f4', op: 'eq', value: 'sick' },
      },
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Doc',
        showIf: { field: 'f4', op: 'in', value: ['sick', 'ANNUAL'] },
      },
    ]);
    expect(
      specOf(result)
        .fields.slice(-3)
        .map((f) => f.showIf)
    ).toEqual([
      { field: 'approved', op: 'eq', value: false },
      { field: 'leaveType', op: 'eq', value: 'sick' },
      { field: 'leaveType', op: 'in', value: ['sick', 'annual'] },
    ]);
  });

  it('refuses a condition on a field of another form', () => {
    const bad = run([
      {
        op: 'addField',
        form: 't1',
        kind: 'text',
        label: 'Why',
        showIf: { field: 'f5', op: 'filled' },
      },
    ]);
    expect(bad).toMatchObject({ ok: false });
    if (!bad.ok) expect(bad.text).toContain('another form');
  });

  it('refuses an unknown form and an unknown anchor', () => {
    expect(run([{ op: 'addField', form: 't9', kind: 'text', label: 'A' }])).toMatchObject({
      ok: false,
      text: 'unknown form "t9"',
    });
    expect(
      run([{ op: 'addField', form: 't1', kind: 'text', label: 'A', after: 'f99' }])
    ).toMatchObject({ ok: false });
    expect(
      run([{ op: 'addField', form: 't1', kind: 'text', label: 'A', after: 'f5' }])
    ).toMatchObject({ ok: false });
  });
});

describe('updateField', () => {
  it('changes label and required, marks an AI field edited and reports it as updated', () => {
    const result = good([
      { op: 'updateField', id: 'f2', label: 'Approve this request?', required: true },
    ]);
    expect(specOf(result).fields[1]).toMatchObject({
      label: 'Approve this request?',
      required: true,
      edited: true,
      key: 'approved',
    });
    expect(result.changes).toEqual([
      {
        kind: 'updated',
        taskId: 'task1',
        label: 'Approve this request?',
        what: ['label', 'required'],
      },
    ]);
  });

  it('makes a field optional by dropping the flag', () => {
    const target: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: form([field('a', { required: true })], 'task1'),
    };
    expect(
      specOf(good([{ op: 'updateField', id: 'f1', required: false }], [target])).fields[0]
    ).not.toHaveProperty('required');
  });

  it('replaces options by label: unchanged labels keep their value, new ones get one, a stale default goes', () => {
    const target: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: form([{ ...leave[3]!, defaultValue: 'sick' }], 'task1'),
    };
    const spec = specOf(
      good([{ op: 'updateField', id: 'f1', options: ['annual', 'Unpaid leave'] }], [target])
    );
    expect(spec.fields[0]!.options).toEqual([
      { value: 'annual', label: 'annual' },
      { value: 'unpaidLeave', label: 'Unpaid leave' },
    ]);
    expect(spec.fields[0]).not.toHaveProperty('defaultValue');
    const kept = specOf(
      good([{ op: 'updateField', id: 'f1', options: ['Sick', 'Annual', 'Other'] }], [target])
    );
    expect(kept.fields[0]!.options!.map((o) => o.value)).toEqual(['sick', 'annual', 'other']);
    expect(kept.fields[0]!.defaultValue).toBe('sick');
  });

  it('refuses options on a field that takes none', () => {
    expect(run([{ op: 'updateField', id: 'f1', options: ['A'] }])).toMatchObject({ ok: false });
  });

  it('renames the key and moves the conditions that read it', () => {
    const spec = specOf(good([{ op: 'updateField', id: 'f2', key: 'managerApproved' }]));
    expect(spec.fields[1]!.key).toBe('managerApproved');
    expect(spec.fields[2]!.showIf!.field).toBe('managerApproved');
  });

  it('merges rules and clears what is asked', () => {
    const target: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: form(
        [field('a', { kind: 'text', help: 'h', placeholder: 'p', rules: { minLength: 2 } })],
        'task1'
      ),
    };
    const merged = specOf(
      good([{ op: 'updateField', id: 'f1', rules: { maxLength: 10 }, clear: ['help'] }], [target])
    ).fields[0]!;
    expect(merged.rules).toEqual({ minLength: 2, maxLength: 10 });
    expect(merged).not.toHaveProperty('help');
    expect(
      specOf(good([{ op: 'updateField', id: 'f1', clear: ['rules', 'placeholder'] }], [target]))
        .fields[0]
    ).not.toHaveProperty('rules');
  });

  it('refuses a custom pattern and a rule the kind does not take', () => {
    expect(run([{ op: 'updateField', id: 'f1', rules: { pattern: '^a$' } }])).toMatchObject({
      ok: false,
    });
    expect(run([{ op: 'updateField', id: 'f1', rules: { minLength: 2 } }])).toMatchObject({
      ok: false,
    });
  });

  it('leaves a display field alone', () => {
    const target: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: form([field('x', { kind: 'display', sourceTaskId: 'task9' })], 'task1'),
    };
    const bad = run([{ op: 'updateField', id: 'f1', label: 'Z' }], [target]);
    expect(bad).toMatchObject({ ok: false });
    if (!bad.ok) expect(bad.text).toContain('read-only');
    expect(run([{ op: 'changeKind', id: 'f1', kind: 'text' }], [target])).toMatchObject({
      ok: false,
    });
  });

  it('reports no change when the field already matches', () => {
    const result = good([{ op: 'updateField', id: 'f1', label: 'Start date' }]);
    expect(result.forms).toEqual([]);
    expect(result.changes).toEqual([]);
  });
});

describe('changeKind, removeField, moveField', () => {
  it('turns a field into a dropdown with options', () => {
    const spec = specOf(
      good([{ op: 'changeKind', id: 'f1', kind: 'select', options: ['Today', 'Tomorrow'] }])
    );
    expect(spec.fields[0]).toMatchObject({
      kind: 'select',
      options: [
        { value: 'today', label: 'Today' },
        { value: 'tomorrow', label: 'Tomorrow' },
      ],
    });
  });

  it('needs options for a choice kind', () => {
    expect(run([{ op: 'changeKind', id: 'f1', kind: 'select' }])).toMatchObject({ ok: false });
  });

  it('removes a field and the condition that read it', () => {
    const result = good([{ op: 'removeField', id: 'f2' }]);
    const spec = specOf(result);
    expect(spec.fields.map((f) => f.key)).toEqual(['startDate', 'note', 'leaveType']);
    expect(spec.fields[1]).not.toHaveProperty('showIf');
    expect(result.changes.map((c) => [c.kind, c.label])).toEqual([
      ['removed', 'Approve?'],
      ['updated', 'Note'],
    ]);
  });

  it.each([
    [{ id: 'f4', after: 'start' }, ['leaveType', 'startDate', 'approved', 'note']],
    [{ id: 'f1', after: 'f3' }, ['approved', 'note', 'startDate', 'leaveType']],
    [{ id: 'f4', before: 'f2' }, ['startDate', 'leaveType', 'approved', 'note']],
    [{ id: 'f1', before: 'f1x' }, null],
    [{ id: 'f1', after: 'f1' }, null],
  ])('moves %j', (move, expected) => {
    const result = run([{ op: 'moveField', ...move }]);
    if (!expected) return expect(result.ok).toBe(false);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(specOf(result as ReturnType<typeof good>).fields.map((f) => f.key)).toEqual(expected);
  });

  it('names only the moved field in the changes, and nothing for a move that changes nothing', () => {
    expect(good([{ op: 'moveField', id: 'f4', after: 'start' }]).changes).toEqual([
      { kind: 'moved', taskId: 'task1', label: 'Leave type', what: [] },
    ]);
    expect(good([{ op: 'moveField', id: 'f1', before: 'f2' }]).changes).toEqual([]);
  });
});

describe('setCondition', () => {
  it('sets a condition by alias with a boolean from "yes"', () => {
    const spec = specOf(
      good([{ op: 'setCondition', id: 'f4', when: { field: 'f2', op: 'eq', value: 'yes' } }])
    );
    expect(spec.fields[3]!.showIf).toEqual({ field: 'approved', op: 'eq', value: true });
  });

  it('removes a condition with null', () => {
    expect(
      specOf(good([{ op: 'setCondition', id: 'f3', when: null }])).fields[2]
    ).not.toHaveProperty('showIf');
  });

  it('refuses a self reference, a missing value and a cycle', () => {
    expect(
      run([{ op: 'setCondition', id: 'f1', when: { field: 'f1', op: 'filled' } }])
    ).toMatchObject({ ok: false });
    expect(run([{ op: 'setCondition', id: 'f1', when: { field: 'f2', op: 'eq' } }])).toMatchObject({
      ok: false,
    });
    const cycle = run([{ op: 'setCondition', id: 'f2', when: { field: 'f3', op: 'filled' } }]);
    expect(cycle).toMatchObject({ ok: false });
    if (!cycle.ok) expect(cycle.text).toContain('condCycle');
  });
});

describe('updateForm', () => {
  it('sets the title and columns, and an empty text clears one', () => {
    const titled: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: { ...form(leave, 'task1'), description: 'old' },
    };
    const result = good(
      [{ op: 'updateForm', form: 't1', title: 'Leave request', columns: 2, description: '' }],
      [titled]
    );
    const spec = specOf(result);
    expect(spec).toMatchObject({ title: 'Leave request', columns: 2 });
    expect(spec).not.toHaveProperty('description');
    expect(result.changes).toEqual([
      { kind: 'form', taskId: 'task1', what: ['title', 'description', 'columns'] },
    ]);
  });

  it('cannot lock a form: the lock is not in the vocabulary', () => {
    const [op] = ops({ op: 'updateForm', form: 't1', title: 'X', locked: true });
    expect(op).not.toHaveProperty('locked');
  });
});

describe('all or nothing', () => {
  it('returns nothing for any form when a later op fails, naming the op', () => {
    const result = run([
      { op: 'addField', form: 't1', kind: 'text', label: 'A' },
      { op: 'addField', form: 't2', kind: 'text', label: 'B' },
      { op: 'removeField', id: 'f99' },
    ]);
    expect(result).toEqual({ ok: false, opIndex: 2, text: 'unknown field "f99"' });
  });

  it('changes several forms in one run', () => {
    const result = good([
      { op: 'addField', form: 't1', kind: 'text', label: 'A' },
      { op: 'updateField', id: 'f5', label: 'Full name' },
    ]);
    expect(result.forms.map((f) => f.taskId)).toEqual(['task1', 'task2']);
  });

  it('refuses a field removed earlier in the same reply', () => {
    const result = run([
      { op: 'removeField', id: 'f1' },
      { op: 'updateField', id: 'f1', label: 'X' },
    ]);
    expect(result).toMatchObject({ ok: false, opIndex: 1 });
  });

  it('never mutates the input forms', () => {
    const before = JSON.stringify([t1, t2]);
    good([
      { op: 'removeField', id: 'f1' },
      { op: 'updateField', id: 'f5', label: 'Z' },
    ]);
    expect(JSON.stringify([t1, t2])).toBe(before);
  });
});

describe('the protected-field report', () => {
  const mixed: EditTarget = {
    taskId: 'task1',
    task: 'R',
    form: form(
      [
        field('mine', { origin: 'user', label: 'Phone' }),
        field('edited', { origin: 'ai', edited: true, label: 'Reason' }),
        field('plain', { origin: 'ai', label: 'Plain' }),
      ],
      'task1'
    ),
  };

  it('lists user and edited fields that an op changed or removed, and not AI ones', () => {
    const result = good(
      [
        { op: 'updateField', id: 'f1', label: 'Mobile' },
        { op: 'removeField', id: 'f2' },
        { op: 'updateField', id: 'f3', label: 'Other' },
      ],
      [mixed]
    );
    expect(result.touchedProtected).toEqual([
      { taskId: 'task1', label: 'Phone' },
      { taskId: 'task1', label: 'Reason' },
    ]);
  });

  it('is empty when only AI fields change, or a protected field is only added or moved', () => {
    expect(
      good([{ op: 'updateField', id: 'f3', label: 'Other' }], [mixed]).touchedProtected
    ).toEqual([]);
    expect(good([{ op: 'moveField', id: 'f1', after: 'f3' }], [mixed]).touchedProtected).toEqual(
      []
    );
    expect(
      good([{ op: 'addField', form: 't1', kind: 'text', label: 'New' }], [mixed]).touchedProtected
    ).toEqual([]);
  });
});

describe('limits', () => {
  it('refuses a field past the form limit', () => {
    const full: EditTarget = {
      taskId: 'task1',
      task: 'R',
      form: form(
        Array.from({ length: 100 }, (_, i) => field(`k${i}`)),
        'task1'
      ),
    };
    const bad = run([{ op: 'addField', form: 't1', kind: 'text', label: 'One more' }], [full]);
    expect(bad).toMatchObject({ ok: false });
    if (!bad.ok) expect(bad.text).toContain('limit');
  });
});

describe('optionsFor', () => {
  it('keeps values, makes unique values and drops repeated and empty labels', () => {
    expect(optionsFor(['A', 'a', ' ', 'B', 'b b', 'B B'], [{ value: 'x', label: 'a' }])).toEqual([
      { value: 'x', label: 'A' },
      { value: 'b', label: 'B' },
      { value: 'bB', label: 'b b' },
    ]);
  });

  it('does not reuse the value of a kept option for a new label', () => {
    expect(
      optionsFor(['Annual', 'Other'], [{ value: 'other', label: 'Annual' }]).map((o) => o.value)
    ).toEqual(['other', 'other2']);
  });
});
