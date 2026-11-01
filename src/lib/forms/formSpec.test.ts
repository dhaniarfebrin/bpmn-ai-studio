import { describe, expect, it } from 'vitest';
import {
  AiFieldSchema,
  AiFormsResultSchema,
  CondSchema,
  FORM_LIMITS,
  FieldSchema,
  FormSpecSchema,
  allowedProps,
  createFormSpec,
  isValidKey,
  keyFromLabel,
  newFieldId,
  specFromAi,
  uniqueKey,
  variableTypeOf,
  FIELD_KINDS,
  type AiField,
} from './formSpec';
import { field, form, ids } from './testUtils';

describe('FieldSchema', () => {
  it('accepts a minimal stored field of every kind', () => {
    const extra: Record<string, object> = {
      select: { options: [{ value: 'a', label: 'A' }] },
      radio: { options: [{ value: 'a', label: 'A' }] },
      checklist: { options: [{ value: 'a', label: 'A' }] },
      info: { text: 'Read this' },
    };
    for (const kind of FIELD_KINDS)
      expect(FieldSchema.safeParse(field('k', { kind, ...extra[kind] })).success, kind).toBe(true);
  });

  it('is strict: unknown props fail', () => {
    expect(FieldSchema.safeParse({ ...field('a'), bogus: 1 }).success).toBe(false);
  });

  it('needs a camelCase English key', () => {
    for (const bad of ['', 'Start', '1st', 'start_date', 'tanggal mulai', 'a'.repeat(41)])
      expect(FieldSchema.safeParse(field('x', { key: bad })).success, bad).toBe(false);
    expect(FieldSchema.safeParse(field('x', { key: 'a'.repeat(40) })).success).toBe(true);
  });

  it('needs options for select, radio and checklist, with unique values', () => {
    for (const kind of ['select', 'radio', 'checklist'] as const) {
      expect(FieldSchema.safeParse(field('k', { kind })).success).toBe(false);
      expect(FieldSchema.safeParse(field('k', { kind, options: [] })).success).toBe(false);
      const dup = [
        { value: 'a', label: 'A' },
        { value: 'a', label: 'B' },
      ];
      expect(FieldSchema.safeParse(field('k', { kind, options: dup })).success).toBe(false);
    }
  });

  it('rejects props the kind does not take', () => {
    expect(FieldSchema.safeParse(field('k', { kind: 'number', format: 'email' })).success).toBe(
      false
    );
    expect(
      FieldSchema.safeParse(field('k', { kind: 'text', options: [{ value: 'a', label: 'A' }] }))
        .success
    ).toBe(false);
    expect(FieldSchema.safeParse(field('k', { kind: 'divider', required: true })).success).toBe(
      false
    );
    expect(FieldSchema.safeParse(field('k', { kind: 'text', rules: { min: 1 } })).success).toBe(
      false
    );
    expect(
      FieldSchema.safeParse(
        field('k', { kind: 'number', rules: { min: 0, max: 9, step: 1, decimals: 2 } })
      ).success
    ).toBe(true);
  });

  it('honors min: 0 and other falsy rule values', () => {
    const r = FieldSchema.safeParse(field('k', { kind: 'number', rules: { min: 0, decimals: 0 } }));
    expect(r.success && r.data.rules).toEqual({ min: 0, decimals: 0 });
  });

  it('keeps label required except for divider and info', () => {
    expect(FieldSchema.safeParse(field('k', { label: '' })).success).toBe(false);
    expect(FieldSchema.safeParse(field('k', { kind: 'divider', label: '' })).success).toBe(true);
    expect(FieldSchema.safeParse(field('k', { kind: 'info', label: '', text: 'x' })).success).toBe(
      true
    );
    expect(FieldSchema.safeParse(field('k', { kind: 'info', label: 'Note' })).success).toBe(false);
  });

  it('checks limits, widths, currency and date bounds', () => {
    expect(
      FieldSchema.safeParse(field('k', { label: 'x'.repeat(FORM_LIMITS.label + 1) })).success
    ).toBe(false);
    expect(FieldSchema.safeParse(field('k', { width: 'quarter' as never })).success).toBe(false);
    for (const width of ['full', 'half', 'third'] as const)
      expect(FieldSchema.safeParse(field('k', { width })).success).toBe(true);
    expect(
      FieldSchema.safeParse(
        field('k', { kind: 'currency', currency: 'IDR', locale: 'id-ID', rules: { decimals: 0 } })
      ).success
    ).toBe(true);
    expect(
      FieldSchema.safeParse(field('k', { kind: 'currency', currency: 'rupiah' })).success
    ).toBe(false);
    expect(
      FieldSchema.safeParse(
        field('k', {
          kind: 'date',
          rules: { dateMin: 'today', dateMax: 'today+30', disallowPast: true },
        })
      ).success
    ).toBe(true);
    expect(
      FieldSchema.safeParse(field('k', { kind: 'date', rules: { dateMin: 'tomorrow' } })).success
    ).toBe(false);
    expect(
      FieldSchema.safeParse(
        field('k', {
          kind: 'file',
          rules: { accept: ['pdf', 'image', '.csv'], maxSizeMb: 5, multiple: true },
        })
      ).success
    ).toBe(true);
    expect(
      FieldSchema.safeParse(field('k', { kind: 'file', rules: { accept: ['exe!'] } })).success
    ).toBe(false);
  });

  it('allows validation presets and a custom pattern on text', () => {
    expect(FieldSchema.safeParse(field('k', { rules: { preset: 'nik' } })).success).toBe(true);
    expect(FieldSchema.safeParse(field('k', { rules: { preset: 'zip' as never } })).success).toBe(
      false
    );
    expect(
      FieldSchema.safeParse(
        field('k', { rules: { pattern: '^[A-Z]{3}$', patternMessage: '3 letters' } })
      ).success
    ).toBe(true);
    expect(FieldSchema.safeParse(field('k', { rules: { pattern: 'a'.repeat(201) } })).success).toBe(
      false
    );
  });

  it('allowedProps lists the kind props plus universal ones', () => {
    expect(allowedProps('divider')).not.toContain('required');
    expect(allowedProps('select')).toContain('options');
    expect(allowedProps('display')).toContain('sourceTaskId');
  });
});

describe('CondSchema', () => {
  it('needs a list for in and a single value for comparisons', () => {
    expect(CondSchema.safeParse({ field: 'a', op: 'in', value: ['x', 1] }).success).toBe(true);
    expect(CondSchema.safeParse({ field: 'a', op: 'in', value: 'x' }).success).toBe(false);
    expect(CondSchema.safeParse({ field: 'a', op: 'eq' }).success).toBe(false);
    expect(CondSchema.safeParse({ field: 'a', op: 'eq', value: false }).success).toBe(true);
    expect(CondSchema.safeParse({ field: 'a', op: 'filled' }).success).toBe(true);
    expect(CondSchema.safeParse({ field: 'a', op: 'gte', value: 3 }).success).toBe(true);
    expect(CondSchema.safeParse({ field: 'a', op: 'contains', value: 3 }).success).toBe(false);
  });
});

describe('AI contract', () => {
  const ai = (patch: Record<string, unknown> = {}) => ({
    key: 'k',
    kind: 'text',
    label: 'K',
    ...patch,
  });

  it('has no id, origin, edited or readOnly', () => {
    for (const bad of [{ id: 'x' }, { origin: 'ai' }, { edited: true }, { readOnly: true }])
      expect(AiFieldSchema.safeParse(ai(bad)).success, Object.keys(bad)[0]).toBe(false);
  });

  it('takes presets but not a custom pattern', () => {
    expect(AiFieldSchema.safeParse(ai({ rules: { preset: 'email' } })).success).toBe(true);
    expect(AiFieldSchema.safeParse(ai({ rules: { pattern: '.*' } })).success).toBe(false);
  });

  it('parses a result with forms only, or with an older reply that still has variables', () => {
    const forms = [{ taskId: 't', fields: [ai({ kind: 'boolean', key: 'approved' }) as AiField] }];
    expect(AiFormsResultSchema.safeParse({ forms }).success).toBe(true);
    expect(AiFormsResultSchema.safeParse({ variables: [], forms }).success).toBe(true);
  });

  it('parses a result with variables first, then forms', () => {
    const r = AiFormsResultSchema.safeParse({
      variables: [{ key: 'approved', type: 'boolean', label: 'Approved' }],
      forms: [{ taskId: 't', fields: [ai({ kind: 'boolean', key: 'approved' }) as AiField] }],
    });
    expect(r.success).toBe(true);
  });

  it('caps a form at 25 fields and needs at least one', () => {
    const many = Array.from({ length: 26 }, (_, i) => ai({ key: `k${i}` }));
    expect(
      AiFormsResultSchema.safeParse({ variables: [], forms: [{ taskId: 't', fields: many }] })
        .success
    ).toBe(false);
    expect(
      AiFormsResultSchema.safeParse({ variables: [], forms: [{ taskId: 't', fields: [] }] }).success
    ).toBe(false);
  });

  it('rejects a variable typed textarea (the normalizer fixes it first)', () => {
    expect(
      AiFormsResultSchema.safeParse({
        variables: [{ key: 'a', type: 'textarea', label: 'A' }],
        forms: [],
      }).success
    ).toBe(false);
  });
});

describe('FormSpecSchema', () => {
  it('accepts a created form and rejects duplicate ids or keys', () => {
    expect(FormSpecSchema.safeParse(createFormSpec('t')).success).toBe(true);
    expect(FormSpecSchema.safeParse(form([field('a'), field('b')])).success).toBe(true);
    expect(
      FormSpecSchema.safeParse(form([field('a'), { ...field('b'), id: 'id_a' }])).success
    ).toBe(false);
    expect(
      FormSpecSchema.safeParse(form([field('a'), { ...field('a'), id: 'other' }])).success
    ).toBe(false);
  });

  it('checks form-level settings', () => {
    const base = createFormSpec('t');
    expect(
      FormSpecSchema.safeParse({
        ...base,
        title: 'T',
        description: 'D',
        submitLabel: 'Send',
        columns: 2,
      }).success
    ).toBe(true);
    expect(FormSpecSchema.safeParse({ ...base, columns: 3 }).success).toBe(false);
    expect(FormSpecSchema.safeParse({ ...base, schemaVersion: 2 }).success).toBe(false);
    expect(
      FormSpecSchema.safeParse({
        ...base,
        meta: { locked: true, generatedAt: 1, model: 'm', contextHash: 'h' },
      }).success
    ).toBe(true);
  });

  it('caps fields per form', () => {
    const fields = Array.from({ length: FORM_LIMITS.fields + 1 }, (_, i) => field(`k${i}`));
    expect(FormSpecSchema.safeParse(form(fields)).success).toBe(false);
  });
});

describe('key helpers', () => {
  it('keyFromLabel makes camelCase English-safe keys', () => {
    expect(keyFromLabel('Start date')).toBe('startDate');
    expect(keyFromLabel('start_date')).toBe('startDate');
    expect(keyFromLabel('Tanggal Mulai')).toBe('tanggalMulai');
    expect(keyFromLabel('NIK number')).toBe('nikNumber');
    expect(keyFromLabel('Café déjà vu')).toBe('cafeDejaVu');
    expect(keyFromLabel('2nd reviewer')).toBe('field2ndReviewer');
    expect(keyFromLabel('???')).toBe('field');
    expect(keyFromLabel('???', 'text')).toBe('text');
    expect(isValidKey(keyFromLabel('a'.repeat(80)))).toBe(true);
  });

  it('keyFromLabel always yields a valid key', () => {
    for (const label of [
      '',
      ' ',
      '日本語',
      '-',
      '9',
      'Hello, World!',
      'a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1 2 3 4 5 6',
    ])
      expect(isValidKey(keyFromLabel(label)), label).toBe(true);
  });

  it('uniqueKey adds a numeric suffix and respects the length limit', () => {
    expect(uniqueKey('a', new Set())).toBe('a');
    expect(uniqueKey('a', new Set(['a']))).toBe('a2');
    expect(uniqueKey('a', new Set(['a', 'a2']))).toBe('a3');
    const long = 'a'.repeat(40);
    const u = uniqueKey(long, new Set([long]));
    expect(u.length).toBe(40);
    expect(isValidKey(u)).toBe(true);
  });

  it('newFieldId is unique', () => {
    expect(newFieldId()).not.toBe(newFieldId());
  });
});

describe('specFromAi and variableTypeOf', () => {
  it('stamps ids by code, origin ai and meta', () => {
    const spec = specFromAi(
      {
        taskId: 't1',
        fields: [
          { key: 'a', kind: 'text', label: 'A' },
          { key: 'b', kind: 'boolean', label: 'B' },
        ],
      },
      { newId: ids(), now: 1000, model: 'm', contextHash: 'h' }
    );
    expect(spec.fields.map((f) => [f.id, f.origin])).toEqual([
      ['n1', 'ai'],
      ['n2', 'ai'],
    ]);
    expect(spec.meta).toEqual({ generatedAt: 1000, model: 'm', contextHash: 'h' });
    expect(FormSpecSchema.safeParse(spec).success).toBe(true);
  });

  it('maps kinds to variable types', () => {
    expect(variableTypeOf('textarea')).toBe('text');
    expect(variableTypeOf('currency')).toBe('number');
    expect(variableTypeOf('radio')).toBe('enum');
    expect(variableTypeOf('checklist')).toBe('list');
    expect(variableTypeOf('display')).toBeNull();
    expect(variableTypeOf('divider')).toBeNull();
  });
});
