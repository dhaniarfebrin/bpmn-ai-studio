import { describe, expect, it } from 'vitest';
import {
  MIGRATIONS,
  migrateFormSpec,
  migrateForms,
  runMigrations,
  type Migration,
} from './formMigrate';
import { FORM_SCHEMA_VERSION, FormSpecSchema, createFormSpec } from './formSpec';
import { field, form } from './testUtils';

describe('migrateFormSpec', () => {
  it('reads a current form unchanged', () => {
    const spec = form([
      field('a'),
      field('b', { kind: 'select', options: [{ value: 'x', label: 'X' }] }),
    ]);
    const r = migrateFormSpec(JSON.parse(JSON.stringify(spec)));
    expect(r).toEqual({ status: 'ok', spec, dropped: 0 });
  });

  it('round-trips an empty form', () => {
    const spec = createFormSpec('t');
    expect(migrateFormSpec(spec)).toEqual({ status: 'ok', spec, dropped: 0 });
  });

  it('does not read a form from a newer version (and says which)', () => {
    expect(
      migrateFormSpec({ ...createFormSpec('t'), schemaVersion: FORM_SCHEMA_VERSION + 1 })
    ).toEqual({
      status: 'newer',
      version: FORM_SCHEMA_VERSION + 1,
    });
  });

  it('rejects garbage', () => {
    for (const raw of [
      null,
      5,
      'x',
      [],
      {},
      { schemaVersion: 'one', taskId: 't' },
      { schemaVersion: 0, taskId: 't' },
      { schemaVersion: 1.5, taskId: 't' },
    ])
      expect(migrateFormSpec(raw).status, JSON.stringify(raw)).toBe('invalid');
  });

  it('rejects a form without a task id', () => {
    expect(migrateFormSpec({ schemaVersion: 1, fields: [], meta: {} })).toMatchObject({
      status: 'invalid',
    });
  });

  it('drops invalid fields, duplicate keys and non-objects, and counts them', () => {
    const good = field('a');
    const r = migrateFormSpec({
      ...createFormSpec('t'),
      fields: [
        good,
        { ...field('b'), kind: 'hologram' },
        { ...field('a'), id: 'dup' },
        'junk',
        field('c', { kind: 'select' }),
      ],
    });
    expect(r).toMatchObject({ status: 'ok', dropped: 4 });
    if (r.status === 'ok') expect(r.spec.fields).toEqual([good]);
  });

  it('repairs a missing id/origin and strips props the kind does not take', () => {
    const r = migrateFormSpec({
      ...createFormSpec('t'),
      fields: [
        { key: 'a', kind: 'number', label: 'A', format: 'email' },
        { key: 'b', kind: 'text', label: 'B', id: 'id_x', origin: 'robot' },
      ],
    });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.dropped).toBe(0);
    expect(r.spec.fields[0].id).toBeTruthy();
    expect(r.spec.fields[0].origin).toBe('user');
    expect(r.spec.fields[0]).not.toHaveProperty('format');
    expect(r.spec.fields[1]).toMatchObject({ id: 'id_x', origin: 'user' });
    expect(FormSpecSchema.safeParse(r.spec).success).toBe(true);
  });

  it('gives duplicate ids a new one instead of dropping the field', () => {
    const r = migrateFormSpec({
      ...createFormSpec('t'),
      fields: [field('a'), { ...field('b'), id: 'id_a' }],
    });
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(new Set(r.spec.fields.map((f) => f.id)).size).toBe(2);
  });

  it('keeps the form when one head prop is bad', () => {
    const r = migrateFormSpec({
      ...createFormSpec('t'),
      title: 'x'.repeat(500),
      columns: 9,
      submitLabel: 'Send',
      meta: { locked: 'yes', model: 'm' },
    });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.spec.submitLabel).toBe('Send');
    expect(r.spec).not.toHaveProperty('title');
    expect(r.spec).not.toHaveProperty('columns');
    expect(r.spec.meta).toEqual({ model: 'm' });
  });

  it('strips unknown head props', () => {
    const r = migrateFormSpec({ ...createFormSpec('t'), futureFlag: true });
    expect(r).toMatchObject({ status: 'ok' });
    if (r.status === 'ok') expect(r.spec).not.toHaveProperty('futureFlag');
  });

  it('MIGRATIONS is empty while v1 is the only version', () => {
    expect(FORM_SCHEMA_VERSION).toBe(1);
    expect(Object.keys(MIGRATIONS)).toEqual([]);
  });
});

describe('runMigrations (chain mechanics with test migrations)', () => {
  const v1 = { schemaVersion: 1, taskId: 't', fields: [], meta: {} };

  it('runs each step in order and stamps the version after each', () => {
    const seen: number[] = [];
    const chain: Record<number, Migration> = {
      1: (raw) => {
        seen.push(raw.schemaVersion as number);
        return { ...raw, title: 'from v1' };
      },
      2: (raw) => {
        seen.push(raw.schemaVersion as number);
        return { ...raw, description: `${String(raw.title)} then v2` };
      },
    };
    const r = runMigrations(v1, chain, 3);
    expect(seen).toEqual([1, 2]);
    expect(r).toEqual({
      status: 'ok',
      raw: { ...v1, schemaVersion: 3, title: 'from v1', description: 'from v1 then v2' },
    });
  });

  it('does nothing at the current version and reports newer versions', () => {
    expect(
      runMigrations(
        v1,
        {
          1: () => {
            throw new Error('must not run');
          },
        },
        1
      )
    ).toEqual({ status: 'ok', raw: v1 });
    expect(runMigrations({ ...v1, schemaVersion: 4 }, {}, 3)).toEqual({
      status: 'newer',
      version: 4,
    });
  });

  it('does not mutate its input', () => {
    const input = structuredClone(v1);
    runMigrations(input, { 1: (raw) => ({ ...raw, title: 'x' }) }, 2);
    expect(input).toEqual(v1);
  });

  it('fails when a step is missing or throws', () => {
    expect(runMigrations(v1, {}, 2)).toEqual({
      status: 'invalid',
      reason: 'no migration from version 1',
    });
    expect(
      runMigrations(
        v1,
        {
          1: () => {
            throw new Error('boom');
          },
        },
        2
      )
    ).toEqual({
      status: 'invalid',
      reason: 'migration from version 1 failed',
    });
  });
});

describe('migrateForms (sidecar record)', () => {
  it('reads every form, using the map key as task id', () => {
    const a = form([field('a')], 't1');
    const r = migrateForms({ t1: a, t2: { ...form([field('b')], 'wrong') } });
    expect(Object.keys(r.forms)).toEqual(['t1', 't2']);
    expect(r.forms.t2.taskId).toBe('t2');
    expect(r.newer).toEqual([]);
    expect(r.invalid).toEqual([]);
  });

  it('keeps newer and unreadable records out of the result and lists them', () => {
    const r = migrateForms({
      ok: form([field('a')], 'ok'),
      future: { ...createFormSpec('future'), schemaVersion: 2 },
      broken: 'nope',
    });
    expect(Object.keys(r.forms)).toEqual(['ok']);
    expect(r.newer).toEqual(['future']);
    expect(r.invalid).toEqual(['broken']);
  });

  it('returns an empty result for a non-object record', () => {
    expect(migrateForms(null)).toEqual({ forms: {}, newer: [], invalid: [] });
    expect(migrateForms([1])).toEqual({ forms: {}, newer: [], invalid: [] });
  });
});
