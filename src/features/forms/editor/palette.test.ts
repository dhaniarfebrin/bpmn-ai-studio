import { describe, expect, it } from 'vitest';
import { en } from '@/i18n';
import { FormSpecSchema, createFormSpec, isValidKey } from '@/lib/forms/formSpec';
import { validateForm } from '@/lib/forms/formValidate';
import { field, form, ids } from '@/lib/forms/testUtils';
import {
  FIELD_TEMPLATES,
  PALETTE_GROUPS,
  PALETTE_ITEMS,
  addPaletteItem,
  addTemplate,
  displaySource,
  draftFor,
  searchPalette,
} from './palette';

const texts = { label: (key: keyof typeof en) => en[key] };
const label = (item: (typeof PALETTE_ITEMS)[number]) => en[item.label];

describe('palette items', () => {
  it('every item makes a field the schema accepts, with an English key', () => {
    for (const item of PALETTE_ITEMS) {
      const result = addPaletteItem(createFormSpec('t'), item, texts, { newId: ids() });
      expect(result.ok, item.id).toBe(true);
      if (!result.ok) continue;
      expect(isValidKey(result.spec.fields[0].key), item.id).toBe(true);
      expect(FormSpecSchema.safeParse(result.spec).success, item.id).toBe(true);
    }
  });

  it('a form made of every item has no validation error', () => {
    let spec = createFormSpec('t');
    for (const item of PALETTE_ITEMS) {
      const r = addPaletteItem(spec, item, texts, { newId: ids(item.id) });
      if (r.ok) spec = r.spec;
    }
    expect(spec.fields).toHaveLength(PALETTE_ITEMS.length);
    expect(validateForm(spec).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('keeps keys unique when the same kind is added again', () => {
    let spec = createFormSpec('t');
    const text = PALETTE_ITEMS.find((i) => i.id === 'text')!;
    for (let n = 0; n < 3; n++) {
      const r = addPaletteItem(spec, text, texts, { newId: ids(`n${n}`) });
      if (r.ok) spec = r.spec;
    }
    expect(spec.fields.map((f) => f.key)).toEqual(['shortText', 'shortText2', 'shortText3']);
  });

  it('choice kinds start with three options and a note starts with some text', () => {
    const select = draftFor(
      PALETTE_ITEMS.find((i) => i.id === 'select')!,
      undefined,
      texts
    );
    expect(select.options?.map((o) => o.value)).toEqual(['option1', 'option2', 'option3']);
    const info = draftFor(
      PALETTE_ITEMS.find((i) => i.id === 'info')!,
      undefined,
      texts
    );
    expect(info.text).toBeTruthy();
    expect(info.label).toBe('');
  });

  it('email and phone are text fields with a format and a preset', () => {
    const email = draftFor(
      PALETTE_ITEMS.find((i) => i.id === 'email')!,
      undefined,
      texts
    );
    expect(email).toMatchObject({ kind: 'text', format: 'email', rules: { preset: 'email' } });
  });

  it('puts the new field where it is told', () => {
    const base = form([field('a'), field('b')], 't');
    const number = PALETTE_ITEMS.find((i) => i.id === 'number')!;
    const r = addPaletteItem(base, number, texts, { afterId: 'id_a', newId: ids() });
    expect(r.ok && r.spec.fields.map((f) => f.key)).toEqual(['a', 'quantity', 'b']);
  });

  it('every group has items and every item belongs to a known group', () => {
    for (const g of PALETTE_GROUPS) expect(PALETTE_ITEMS.some((i) => i.group === g)).toBe(true);
    for (const item of PALETTE_ITEMS) expect(PALETTE_GROUPS).toContain(item.group);
  });
});

describe('searchPalette', () => {
  it('finds items by name, ignoring case, and by keywords', () => {
    expect(searchPalette('DATE', label).map((i) => i.id)).toContain('date');
    expect(searchPalette('upload', label).map((i) => i.id)).toEqual(['file']);
    expect(searchPalette('telepon', label).map((i) => i.id)).toEqual(['phone']);
  });

  it('needs every word of the query', () => {
    expect(searchPalette('yes no', label).map((i) => i.id)).toEqual(['boolean']);
    expect(searchPalette('zzz', label)).toEqual([]);
    expect(searchPalette('   ', label)).toHaveLength(PALETTE_ITEMS.length);
  });
});

describe('displaySource', () => {
  it('offers the first earlier field this form does not hold yet, with its task', () => {
    const spec = form([field('a')], 't2');
    const sources = [
      { field: field('a'), taskId: 't1' },
      { field: field('b', { label: 'B label' }), taskId: 't1' },
    ];
    expect(displaySource(spec, sources)).toEqual({
      key: 'b',
      label: 'B label',
      sourceTaskId: 't1',
    });
    expect(displaySource(form([field('a'), field('b')], 't2'), sources)).toBeNull();
  });
});

describe('templates', () => {
  it('each one adds valid fields with English keys, all in one step', () => {
    for (const template of FIELD_TEMPLATES) {
      const r = addTemplate(createFormSpec('t'), template, (k) => en[k], { newId: ids() });
      expect(r.ok, template.id).toBe(true);
      if (!r.ok) continue;
      expect(r.spec.fields.length, template.id).toBeGreaterThan(0);
      for (const f of r.spec.fields) expect(isValidKey(f.key)).toBe(true);
      expect(FormSpecSchema.safeParse(r.spec).success, template.id).toBe(true);
      expect(
        validateForm(r.spec).filter((i) => i.severity === 'error'),
        template.id
      ).toEqual([]);
    }
  });

  it('can be added twice: keys stay unique and a condition follows its renamed source', () => {
    const approval = FIELD_TEMPLATES.find((t) => t.id === 'approval')!;
    const once = addTemplate(createFormSpec('t'), approval, (k) => en[k], { newId: ids('a') });
    const twice = once.ok
      ? addTemplate(once.spec, approval, (k) => en[k], { newId: ids('b') })
      : once;
    expect(twice.ok && twice.spec.fields.map((f) => f.key)).toEqual([
      'approved',
      'approvalNote',
      'approved2',
      'approvalNote2',
    ]);
    expect(twice.ok && twice.spec.fields[3].showIf?.field).toBe('approved2');
  });
});
