import { describe, expect, it } from 'vitest';
import { normalizeAiResult } from './formNormalize';
import { AiFormsResultSchema, FORM_LIMITS } from './formSpec';

const one = (fields: unknown[], extra: Record<string, unknown> = {}) => ({
  variables: [],
  forms: [{ taskId: 't', fields }],
  ...extra,
});
const first = (raw: unknown) => normalizeAiResult(raw).forms[0]?.fields ?? [];
const messages = (raw: unknown) => normalizeAiResult(raw).diagnostics.map((d) => d.message);

describe('normalizeAiResult: a width written as the kind', () => {
  it('keeps the field: the rules say what it is, and the width moves where it belongs', () => {
    const r = normalizeAiResult({
      forms: [
        {
          taskId: 't',
          fields: [
            { key: 'startDate', kind: 'half', label: 'Start', rules: { dateMin: 'today' } },
            { key: 'qty', kind: 'third', label: 'Qty', min: 1 },
            { key: 'nick', kind: 'half', label: 'Nick' },
          ],
        },
      ],
    });
    expect(r.forms[0].fields.map((f) => [f.key, f.kind, f.width])).toEqual([
      ['startDate', 'date', 'half'],
      ['qty', 'number', 'third'],
      ['nick', 'text', 'half'],
    ]);
    expect(r.diagnostics.filter((d) => d.level === 'warn')).toEqual([]);
  });
});

describe('normalizeAiResult: keys made by code', () => {
  it('a section or divider with no key gets one quietly; a data field with none is reported as a key slip', () => {
    const r = normalizeAiResult({
      forms: [
        {
          taskId: 't',
          fields: [
            { kind: 'section', label: 'Solution' },
            { kind: 'text', label: 'Customer name' },
          ],
        },
      ],
    });
    expect(r.forms[0].fields.map((f) => f.key)).toEqual(['section', 'customerName']);
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'Form layout key made by code',
      'Form field key made by code',
    ]);
  });
});

describe('normalizeAiResult: reply without variables', () => {
  it('needs no variables: the forms are read and the dictionary is empty (the app derives it)', () => {
    const r = normalizeAiResult({
      forms: [{ taskId: 't', fields: [{ key: 'a', kind: 'text', label: 'A' }] }],
    });
    expect(r.variables).toEqual([]);
    expect(r.forms).toHaveLength(1);
    expect(r.diagnostics).toEqual([]);
  });

  it('still reads variables an older reply carries, and ignores a broken one without failing', () => {
    const r = normalizeAiResult({
      variables: [{ key: 'a', type: 'textarea', label: 'A' }, 'junk', { key: 'b' }],
      forms: [{ taskId: 't', fields: [{ key: 'a', kind: 'text', label: 'A' }] }],
    });
    expect(r.variables.map((v) => [v.key, v.type])).toEqual([['a', 'text']]);
    expect(r.forms).toHaveLength(1);
  });
});

describe('normalizeAiResult: spike lessons', () => {
  it('turns variable type textarea/radio/select/checklist into text/enum (spike F-0: 70% -> 95-100% strict)', () => {
    const r = normalizeAiResult({
      variables: [
        { key: 'reason', type: 'textarea', label: 'Reason' },
        { key: 'leaveType', type: 'select', label: 'Type' },
        { key: 'perks', type: 'checklist', label: 'Perks' },
        { key: 'mode', type: 'radio', label: 'Mode' },
        { key: 'age', type: 'integer', label: 'Age' },
        { key: 'done', type: 'checkbox', label: 'Done' },
      ],
      forms: [],
    });
    expect(r.variables.map((v) => [v.key, v.type])).toEqual([
      ['reason', 'text'],
      ['leaveType', 'enum'],
      ['perks', 'enum'],
      ['mode', 'enum'],
      ['age', 'number'],
      ['done', 'boolean'],
    ]);
    expect(r.diagnostics.filter((d) => d.message === 'Form variable type normalized')).toHaveLength(
      6
    );
  });

  it('keeps options on an enum variable and drops them elsewhere', () => {
    const r = normalizeAiResult({
      variables: [
        {
          key: 'type',
          type: 'enum',
          label: 'T',
          options: [{ value: 'a', label: 'A' }, 'Parental leave'],
        },
        { key: 'name', type: 'text', label: 'N', options: [{ value: 'a', label: 'A' }] },
      ],
      forms: [],
    });
    expect(r.variables[0].options).toEqual([
      { value: 'a', label: 'A' },
      { value: 'parentalLeave', label: 'Parental leave' },
    ]);
    expect(r.variables[1].options).toBeUndefined();
  });

  it('drops a variable with an unknown type or no key, keeps the rest', () => {
    const r = normalizeAiResult({
      variables: [
        { key: 'a', type: 'blob', label: 'A' },
        { type: 'text', label: 'x' },
        { key: 'b', type: 'text', label: 'B' },
      ],
      forms: [],
    });
    expect(r.variables.map((v) => v.key)).toEqual(['b']);
    expect(r.diagnostics.filter((d) => d.message === 'Form variable dropped')).toHaveLength(2);
  });

  it('a yes/no radio becomes a boolean, and showIf values follow', () => {
    const r = normalizeAiResult(
      one([
        {
          key: 'approved',
          kind: 'radio',
          label: 'Decision',
          required: true,
          options: [
            { value: 'yes', label: 'Approve' },
            { value: 'no', label: 'Reject' },
          ],
        },
        {
          key: 'note',
          kind: 'textarea',
          label: 'Note',
          showIf: { field: 'approved', op: 'eq', value: 'no' },
        },
      ])
    );
    const [a, n] = r.forms[0].fields;
    expect(a).toMatchObject({ key: 'approved', kind: 'boolean', required: true });
    expect(a).not.toHaveProperty('options');
    expect(n.showIf).toEqual({ field: 'approved', op: 'eq', value: false });
    expect(r.diagnostics.map((d) => d.message)).toContain('Form yes/no choice became boolean');
  });

  it('a 3-option radio stays a radio; a yes/no checklist is not touched', () => {
    const opts3 = [
      { value: 'yes', label: 'Y' },
      { value: 'no', label: 'N' },
      { value: 'maybe', label: 'M' },
    ];
    expect(first(one([{ key: 'a', kind: 'radio', label: 'A', options: opts3 }]))[0].kind).toBe(
      'radio'
    );
    expect(
      first(one([{ key: 'a', kind: 'checklist', label: 'A', options: opts3.slice(0, 2) }]))[0].kind
    ).toBe('checklist');
  });

  it('accepts the flat min/max the spike prompt used', () => {
    const f = first(
      one([
        { key: 'days', kind: 'number', label: 'Days', min: 1, max: 30 },
        { key: 'code', kind: 'text', label: 'Code', min: 2, max: 8 },
        { key: 'bio', kind: 'textarea', label: 'Bio', max: '500' },
      ])
    );
    expect(f[0].rules).toEqual({ min: 1, max: 30 });
    expect(f[1].rules).toEqual({ minLength: 2, maxLength: 8 });
    expect(f[2].rules).toEqual({ maxLength: 500 });
  });

  it('forces camelCase keys: start_date -> startDate', () => {
    const f = first(
      one([
        { key: 'start_date', kind: 'date', label: 'Start' },
        { key: 'End Date', kind: 'date', label: 'End' },
      ])
    );
    expect(f.map((x) => x.key)).toEqual(['startDate', 'endDate']);
  });
});

describe('normalizeAiResult: kinds, options, limits', () => {
  it('maps kind aliases, including format for email/phone', () => {
    const f = first(
      one([
        { key: 'mail', kind: 'email', label: 'Mail' },
        { key: 'tel', kind: 'Phone', label: 'Tel' },
        { key: 'ok', kind: 'checkbox', label: 'OK' },
        { key: 'pick', kind: 'dropdown', label: 'Pick', options: ['a', 'b'] },
        { key: 'money', kind: 'money', label: 'Money' },
        { key: 'up', kind: 'upload', label: 'Up' },
      ])
    );
    expect(f.map((x) => x.kind)).toEqual(['text', 'text', 'boolean', 'select', 'currency', 'file']);
    expect(f[0].format).toBe('email');
    expect(f[1].format).toBe('phone');
  });

  it('drops a field with an unknown kind and keeps the rest', () => {
    const r = normalizeAiResult(
      one([
        { key: 'a', kind: 'hologram', label: 'A' },
        { key: 'b', kind: 'text', label: 'B' },
      ])
    );
    expect(r.forms[0].fields.map((f) => f.key)).toEqual(['b']);
    expect(r.diagnostics.find((d) => d.message === 'Form field dropped')).toMatchObject({
      taskId: 't',
      key: 'a',
    });
  });

  it('select/radio without options become text; checklist without options is dropped', () => {
    const f = first(
      one([
        { key: 'a', kind: 'select', label: 'A' },
        { key: 'b', kind: 'radio', label: 'B', options: [] },
        { key: 'c', kind: 'checklist', label: 'C' },
        { key: 'd', kind: 'text', label: 'D' },
      ])
    );
    expect(f.map((x) => [x.key, x.kind])).toEqual([
      ['a', 'text'],
      ['b', 'text'],
      ['d', 'text'],
    ]);
  });

  it('cleans options: strings, duplicates, empties, limit, lengths', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ value: `v${i}`, label: `L${i}` }));
    const f = first(
      one([
        {
          key: 'a',
          kind: 'select',
          label: 'A',
          options: ['One', 'Two', 'One', '', { value: 'three' }],
        },
        { key: 'b', kind: 'select', label: 'B', options: many },
        {
          key: 'c',
          kind: 'select',
          label: 'C',
          options: [{ value: 'x'.repeat(100), label: 'y'.repeat(200) }],
        },
      ])
    );
    expect(f[0].options?.map((o) => o.value)).toEqual(['one', 'two', 'three']);
    expect(f[1].options).toHaveLength(FORM_LIMITS.options);
    expect(f[2].options?.[0].value).toHaveLength(FORM_LIMITS.optionValue);
    expect(f[2].options?.[0].label).toHaveLength(FORM_LIMITS.label);
  });

  it('trims and clips label and help', () => {
    const f = first(
      one([{ key: 'a', kind: 'text', label: `  ${'x'.repeat(200)}  `, help: 'h'.repeat(500) }])
    );
    expect(f[0].label).toHaveLength(FORM_LIMITS.label);
    expect(f[0].help).toHaveLength(FORM_LIMITS.help);
  });

  it('falls back to the key when the label is missing', () => {
    expect(first(one([{ key: 'amount', kind: 'number' }]))[0].label).toBe('amount');
  });

  it('keeps a field that reuses a key under a new key, and says so (nothing is lost)', () => {
    const r = normalizeAiResult(
      one([
        { key: 'note', kind: 'display', label: 'Triage note' },
        { key: 'note', kind: 'textarea', label: 'Engineer note' },
        { key: 'note', kind: 'text', label: 'Third' },
      ])
    );
    expect(r.forms[0].fields.map((f) => [f.key, f.kind, f.label])).toEqual([
      ['note', 'display', 'Triage note'],
      ['note2', 'textarea', 'Engineer note'],
      ['note3', 'text', 'Third'],
    ]);
    const made = r.diagnostics.filter((d) => d.message === 'Form field key made unique');
    expect(made.map((d) => d.detail)).toEqual(['note -> note2', 'note -> note3']);
    expect(r.diagnostics.filter((d) => d.level === 'warn')).toEqual([]);
  });

  it('merges a second display of the same key, and re-keys repeated layout keys', () => {
    const r = normalizeAiResult(
      one([
        { key: 'amount', kind: 'display', label: 'Amount' },
        { key: 'amount', kind: 'display', label: 'Amount again' },
        { key: 'part', kind: 'section', label: 'One' },
        { key: 'part', kind: 'section', label: 'Two' },
      ])
    );
    expect(r.forms[0].fields.map((f) => f.key)).toEqual(['amount', 'part', 'part2']);
    expect(r.diagnostics.map((d) => d.message)).toContain('Form duplicate display merged');
    expect(r.diagnostics.filter((d) => d.level === 'warn')).toEqual([]);
  });

  it('caps a form at 25 fields', () => {
    const fields = Array.from({ length: 40 }, (_, i) => ({
      key: `k${i}`,
      kind: 'text',
      label: `K${i}`,
    }));
    const r = normalizeAiResult(one(fields));
    expect(r.forms[0].fields).toHaveLength(25);
    expect(r.diagnostics.map((d) => d.message)).toContain('Form fields truncated');
    expect(normalizeAiResult(one(fields), { maxFields: 5 }).forms[0].fields).toHaveLength(5);
    expect(normalizeAiResult(one(fields), { maxFields: 500 }).forms[0].fields).toHaveLength(25);
  });

  it('makes a key for section/divider/info when the model left it out, and never gives them required', () => {
    const f = first(
      one([
        { kind: 'section', label: 'Dates' },
        { kind: 'section', label: 'More', required: true },
        { kind: 'divider' },
        { kind: 'info', text: 'Policy' },
      ])
    );
    expect(f.map((x) => x.key)).toEqual(['section', 'section2', 'divider', 'info']);
    expect(f.some((x) => 'required' in x)).toBe(false);
    expect(f[3].text).toBe('Policy');
  });

  it('strips props the kind does not take and unknown props, silently for the model', () => {
    const r = normalizeAiResult(
      one([
        {
          key: 'a',
          kind: 'number',
          label: 'A',
          format: 'email',
          options: [{ value: 'x', label: 'X' }],
          color: 'red',
          readOnly: true,
        },
      ])
    );
    expect(r.forms[0].fields[0]).toEqual({ key: 'a', kind: 'number', label: 'A' });
    expect(
      r.diagnostics.some(
        (d) => d.message === 'Form field unknown property stripped' && d.detail === 'color'
      )
    ).toBe(true);
  });

  it('drops an inverted range instead of keeping nonsense', () => {
    const f = first(one([{ key: 'a', kind: 'number', label: 'A', min: 10, max: 1 }]));
    expect(f[0]).not.toHaveProperty('rules');
  });

  it('does not let the AI set a custom pattern, only presets', () => {
    const f = first(
      one([
        { key: 'a', kind: 'text', label: 'A', rules: { pattern: '(a+)+$', preset: 'nik' } },
        { key: 'b', kind: 'text', label: 'B', pattern: '.*' },
      ])
    );
    expect(f[0].rules).toEqual({ preset: 'nik' });
    expect(f[1]).not.toHaveProperty('rules');
  });

  it('drops one bad optional prop but keeps the field', () => {
    const r = normalizeAiResult(
      one([{ key: 'a', kind: 'text', label: 'A', width: 'huge', placeholder: 5, required: true }])
    );
    expect(r.forms[0].fields[0]).toEqual({ key: 'a', kind: 'text', label: 'A', required: true });
  });

  it('keeps width, prefix, suffix, currency, rows and presets', () => {
    const f = first(
      one([
        {
          key: 'days',
          kind: 'number',
          label: 'Days',
          width: 'half',
          suffix: 'days',
          rules: { min: 0, decimals: 0 },
        },
        {
          key: 'amt',
          kind: 'currency',
          label: 'Amount',
          currency: 'idr',
          locale: 'id-ID',
          rules: { decimals: 0 },
        },
        { key: 'nik', kind: 'text', label: 'NIK', rules: { preset: 'nik', maxLength: 16 } },
        { key: 'bio', kind: 'textarea', label: 'Bio', rows: 5 },
      ])
    );
    expect(f[0]).toMatchObject({ width: 'half', suffix: 'days', rules: { min: 0, decimals: 0 } });
    expect(f[1]).toMatchObject({ currency: 'IDR', locale: 'id-ID' });
    expect(f[2].rules).toEqual({ preset: 'nik', maxLength: 16 });
    expect(f[3].rows).toBe(5);
  });
});

describe('normalizeAiResult: conditions', () => {
  it('normalizes operator aliases', () => {
    const f = first(
      one([
        { key: 'days', kind: 'number', label: 'Days' },
        { key: 'why', kind: 'text', label: 'Why', showIf: { field: 'days', op: '>', value: 5 } },
        { key: 'x', kind: 'text', label: 'X', showIf: { field: 'days', op: 'notEmpty' } },
      ])
    );
    expect(f[1].showIf).toEqual({ field: 'days', op: 'gt', value: 5 });
    expect(f[2].showIf).toEqual({ field: 'days', op: 'filled' });
  });

  it('drops a condition on an unknown field, itself, a bad op or a missing value, but keeps the field', () => {
    const r = normalizeAiResult(
      one([
        { key: 'a', kind: 'text', label: 'A', showIf: { field: 'ghost', op: 'eq', value: 1 } },
        { key: 'b', kind: 'text', label: 'B', showIf: { field: 'b', op: 'filled' } },
        { key: 'c', kind: 'text', label: 'C', showIf: { field: 'a', op: 'matches', value: 1 } },
        { key: 'd', kind: 'text', label: 'D', showIf: { field: 'a', op: 'eq' } },
      ])
    );
    expect(r.forms[0].fields).toHaveLength(4);
    expect(r.forms[0].fields.some((f) => f.showIf)).toBe(false);
    expect(r.diagnostics.filter((d) => d.message === 'Form field condition dropped')).toHaveLength(
      4
    );
  });

  it('keeps showIf references that follow a normalized key', () => {
    const f = first(
      one([
        { key: 'leave_type', kind: 'select', label: 'T', options: ['a', 'b'] },
        {
          key: 'why',
          kind: 'text',
          label: 'W',
          showIf: { field: 'leave_type', op: 'eq', value: 'a' },
        },
      ])
    );
    expect(f[1].showIf?.field).toBe('leaveType');
  });

  it('a divider may carry a showIf (showIf and width apply to every kind)', () => {
    const f = first(
      one([
        { key: 'a', kind: 'text', label: 'A' },
        { kind: 'divider', showIf: { field: 'a', op: 'filled' } },
      ])
    );
    expect(f[1].showIf).toEqual({ field: 'a', op: 'filled' });
  });
});

describe('normalizeAiResult: forms', () => {
  it('ignores a form for a task that is not a User Task of the graph', () => {
    const raw = {
      variables: [],
      forms: [
        { taskId: 'ghost', fields: [{ key: 'a', kind: 'text', label: 'A' }] },
        { taskId: 't1', fields: [{ key: 'a', kind: 'text', label: 'A' }] },
      ],
    };
    const r = normalizeAiResult(raw, { taskIds: new Set(['t1']) });
    expect(r.forms.map((f) => f.taskId)).toEqual(['t1']);
    expect(r.diagnostics).toContainEqual(
      expect.objectContaining({ message: 'Form task ignored', detail: 'ghost' })
    );
    expect(normalizeAiResult(raw).forms).toHaveLength(2);
  });

  it('drops a form with no valid field, and a duplicate taskId', () => {
    const r = normalizeAiResult({
      variables: [],
      forms: [
        { taskId: 'a', fields: [{ key: 'x', kind: 'nope' }] },
        { taskId: 'b', fields: [{ key: 'x', kind: 'text', label: 'X' }] },
        { taskId: 'b', fields: [{ key: 'y', kind: 'text', label: 'Y' }] },
        { fields: [] },
        'junk',
      ],
    });
    expect(r.forms.map((f) => f.taskId)).toEqual(['b']);
    expect(r.forms[0].fields[0].key).toBe('x');
  });

  it('copes with garbage input', () => {
    for (const raw of [
      null,
      undefined,
      5,
      'x',
      [],
      {},
      { forms: 'x', variables: 3 },
      { forms: [null] },
    ]) {
      const r = normalizeAiResult(raw);
      expect(r.forms).toEqual([]);
      expect(r.variables).toEqual([]);
    }
    expect(messages(null)).toContain('Form result is not an object');
  });

  it('output always passes the strict contract', () => {
    const raw = {
      variables: [
        { key: 'reason', type: 'textarea', label: 'Reason' },
        { key: 'approved', type: 'boolean', label: 'OK' },
      ],
      forms: [
        {
          taskId: 't_form',
          fields: [
            {
              key: 'start_date',
              kind: 'date',
              label: 'Start',
              required: 'true',
              rules: { disallowPast: true },
            },
            {
              key: 'type',
              kind: 'radio',
              label: 'Type',
              options: ['annual', 'sick', 'other'],
              width: 'half',
            },
            {
              key: 'reason',
              kind: 'textarea',
              label: 'Reason',
              showIf: { field: 'type', op: '==', value: 'other' },
            },
            { kind: 'section', label: 'Attachments' },
            {
              key: 'doc',
              kind: 'file',
              label: 'Doc',
              rules: { accept: ['pdf', 'image'], maxSizeMb: '5', multiple: 'false' },
            },
          ],
        },
      ],
    };
    const r = normalizeAiResult(raw, { taskIds: new Set(['t_form']) });
    expect(AiFormsResultSchema.safeParse({ variables: r.variables, forms: r.forms }).success).toBe(
      true
    );
    expect(r.forms[0].fields[0]).toMatchObject({ key: 'startDate', required: true });
    expect(r.forms[0].fields[4].rules).toEqual({
      accept: ['pdf', 'image'],
      maxSizeMb: 5,
      multiple: false,
    });
  });
});

describe('normalizeAiResult: disclosure filter on form text', () => {
  it('replaces internal terms in label, help, placeholder, info text and option labels, and says so', () => {
    const r = normalizeAiResult(
      one([
        {
          key: 'a',
          kind: 'text',
          label: 'Check the [STATE] first',
          help: 'See the RichGraph',
          placeholder: 'bpmn:UserTask',
        },
        { key: 'n', kind: 'info', label: '', text: 'Edit history is kept' },
        {
          key: 'c',
          kind: 'select',
          label: 'Pick',
          options: [{ value: 'x', label: 'Send via attachedTo' }],
        },
      ])
    );
    const [a, n, c] = r.forms[0].fields;
    expect(a).toMatchObject({
      label: 'Check the the diagram first',
      help: 'See the diagram',
      placeholder: 'User Task',
    });
    expect(n.text).toBe('Edit history is kept');
    expect(c.options?.[0].label).toBe('Send via attached element');
    expect(r.diagnostics.filter((d) => d.message === 'Form text filtered')).toHaveLength(2);
  });

  it('leaves ordinary labels alone and adds no diagnostic', () => {
    const r = normalizeAiResult(
      one([
        {
          key: 'a',
          kind: 'text',
          label: 'Process owner',
          help: 'Schema of the budget, JSON file, lane name',
        },
      ])
    );
    expect(r.forms[0].fields[0]).toMatchObject({
      label: 'Process owner',
      help: 'Schema of the budget, JSON file, lane name',
    });
    expect(r.diagnostics).toEqual([]);
  });
});
