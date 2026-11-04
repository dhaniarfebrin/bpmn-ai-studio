import { describe, expect, it } from 'vitest';
import { FORM_JS_SCHEMA_VERSION, ncName, toFormJs } from './formJs';
import { createFormSpec, type Field } from './formSpec';
import { field } from './testUtils';

const build = (fields: Field[], patch: object = {}) =>
  toFormJs({ ...createFormSpec('t1', { fields }), ...patch }, 'Form_t1', 'c8');
const comps = (fields: Field[], patch: object = {}) =>
  build(fields, patch).schema.components as Record<string, unknown>[];

describe('toFormJs', () => {
  it('writes the root: id, type, schema version, engine and a submit button', () => {
    const { schema } = build([field('name', { label: 'Name' })]);
    expect(schema).toMatchObject({ id: 'Form_t1', type: 'default', schemaVersion: FORM_JS_SCHEMA_VERSION, executionPlatform: 'Camunda Cloud' });
    const list = schema.components as Record<string, unknown>[];
    expect(list.at(-1)).toMatchObject({ type: 'button', action: 'submit', label: 'Submit' });
  });

  it('writes schemaVersion 17 only for a form with a file field (filepicker needs form-js 1.12)', () => {
    expect(build([field('a')]).schema.schemaVersion).toBe(FORM_JS_SCHEMA_VERSION);
    expect(build([field('a'), field('f', { kind: 'file' })]).schema.schemaVersion).toBe(17);
  });

  it('writes prefix and suffix as appearance.prefixAdorner / suffixAdorner (the names form-js reads)', () => {
    const [amount, code] = comps([
      field('amount', { kind: 'currency', currency: 'IDR' }),
      field('code', { prefix: 'ID-', suffix: '/x' }),
    ]);
    expect(amount.appearance).toEqual({ prefixAdorner: 'IDR' });
    expect(code.appearance).toEqual({ prefixAdorner: 'ID-', suffixAdorner: '/x' });
  });

  it('maps each field kind to its component type', () => {
    const kinds: [Field, string][] = [
      [field('a', { kind: 'text' }), 'textfield'],
      [field('b', { kind: 'textarea' }), 'textarea'],
      [field('c', { kind: 'number' }), 'number'],
      [field('d', { kind: 'currency', currency: 'IDR' }), 'number'],
      [field('e', { kind: 'date' }), 'datetime'],
      [field('f', { kind: 'boolean' }), 'checkbox'],
      [field('g', { kind: 'select', options: [{ value: 'x', label: 'X' }] }), 'select'],
      [field('h', { kind: 'radio', options: [{ value: 'x', label: 'X' }] }), 'radio'],
      [field('i', { kind: 'checklist', options: [{ value: 'x', label: 'X' }] }), 'checklist'],
      [field('j', { kind: 'file' }), 'filepicker'],
      [field('k', { kind: 'display' }), 'text'],
      [field('l', { kind: 'section' }), 'text'],
      [field('m', { kind: 'divider' }), 'separator'],
      [field('n', { kind: 'info', text: 'Note' }), 'text'],
    ];
    const types = comps(kinds.map(([f]) => f)).map((c) => c.type);
    expect(types.slice(0, kinds.length)).toEqual(kinds.map(([, type]) => type));
  });

  it('writes required, rules, help and defaults', () => {
    const [text, num] = comps([
      field('code', { required: true, help: 'Help', defaultValue: 'x', rules: { minLength: 2, maxLength: 5, preset: 'nik' } }),
      field('qty', { kind: 'number', rules: { min: 1, max: 9, decimals: 2, step: 0.5 } }),
    ]);
    expect(text).toMatchObject({ key: 'code', description: 'Help', defaultValue: 'x', validate: { required: true, minLength: 2, maxLength: 5, pattern: '^\\d{16}$' } });
    expect(num).toMatchObject({ validate: { min: 1, max: 9 }, decimalDigits: 2, increment: 0.5 });
  });

  it('maps text formats and select options', () => {
    const [mail, pick] = comps([
      field('mail', { format: 'email' }),
      field('pick', { kind: 'select', searchable: true, options: [{ value: 'a', label: 'A' }] }),
    ]);
    expect(mail).toMatchObject({ validate: { validationType: 'email' } });
    expect(pick).toMatchObject({ searchable: true, values: [{ label: 'A', value: 'a' }] });
  });

  it('turns showIf into a conditional.hide FEEL expression', () => {
    const [, shown] = comps([
      field('kind', { kind: 'select', options: [{ value: 'a', label: 'A' }] }),
      field('why', { showIf: { field: 'kind', op: 'eq', value: 'a' } }),
    ]);
    expect(shown.conditional).toEqual({ hide: '=if kind = "a" then false else true' });
  });

  it('handles checklist, numeric and filled conditions', () => {
    const list = comps([
      field('tags', { kind: 'checklist', options: [{ value: 'a', label: 'A' }] }),
      field('amount', { kind: 'number' }),
      field('x', { showIf: { field: 'tags', op: 'in', value: ['a'] } }),
      field('y', { showIf: { field: 'amount', op: 'gt', value: 100 } }),
      field('z', { showIf: { field: 'amount', op: 'filled' } }),
    ]);
    expect((list[2].conditional as { hide: string }).hide).toContain('list contains(tags, "a")');
    expect((list[3].conditional as { hide: string }).hide).toContain('amount > 100');
    expect((list[4].conditional as { hide: string }).hide).toContain('amount != null');
  });

  it('packs columns into rows and uses the form column count', () => {
    const list = comps([field('a'), field('b'), field('c', { width: 'full' })], { columns: 2 });
    const layout = list.slice(0, 3).map((c) => c.layout);
    expect(layout[0]).toEqual({ row: 'Row_1', columns: 8 });
    expect(layout[1]).toEqual({ row: 'Row_1', columns: 8 });
    expect(layout[2]).toEqual({ row: 'Row_2', columns: 16 });
  });

  it('reports what the file cannot hold', () => {
    const { losses } = build([
      field('a', { kind: 'textarea', rows: 5 }),
      field('b', { kind: 'date', rules: { dateMin: 'today' } }),
      field('c', { kind: 'info', text: 'x', tone: 'warning' }),
    ]);
    expect(losses.length).toBe(3);
  });

  it('matches the stored shape', () => {
    expect(build([field('name', { required: true }), field('ok', { kind: 'boolean' })]).schema).toMatchSnapshot();
  });
});

describe('ncName', () => {
  it('makes an XML-safe name', () => {
    expect(ncName('Form_a b')).toBe('Form_a_b');
    expect(ncName('1x')).toBe('Form_1x');
  });
});
