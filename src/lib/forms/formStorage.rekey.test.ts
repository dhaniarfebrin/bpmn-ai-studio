import { beforeEach, describe, expect, it } from 'vitest';
import { resetPageState } from '../workspace';
import { createFormSpec } from './formSpec';
import {
  getLatestFormSnapshot,
  loadForms,
  pushFormSnapshot,
  reconcileForms,
  rekeyForms,
  saveForm,
  saveManyForms,
} from './formStorage';
import { field, form } from './testUtils';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

describe('rekeyForms', () => {
  it('moves a form, its name and its task id to the new id', () => {
    saveForm(form([field('amount')], 'pack_order'), 'Pack order');
    expect(rekeyForms([{ from: 'pack_order', to: 'pack_order_2' }])).toBe(1);
    const state = loadForms();
    expect(Object.keys(state.forms)).toEqual(['pack_order_2']);
    expect(state.forms.pack_order_2.taskId).toBe('pack_order_2');
    expect(state.forms.pack_order_2.fields.map((f) => f.key)).toEqual(['amount']);
    expect(state.names).toEqual({ pack_order_2: 'Pack order' });
  });

  it('points display fields that read the moved task at the new id', () => {
    saveManyForms(
      [
        form([field('a')], 'x'),
        createFormSpec('y', {
          fields: [field('shown', { kind: 'display', sourceTaskId: 'x' })],
        }),
      ],
      { x: 'X', y: 'Y' },
    );
    rekeyForms([{ from: 'x', to: 'x_2' }]);
    const shown = loadForms().forms.y.fields[0];
    expect(shown.kind === 'display' && shown.sourceTaskId).toBe('x_2');
  });

  it('keeps a form whose target id is taken, never overwriting or deleting', () => {
    saveManyForms([form([field('a')], 'x'), form([field('b')], 'x_2')], { x: 'X', x_2: 'X2' });
    expect(rekeyForms([{ from: 'x', to: 'x_2' }])).toBe(0);
    const state = loadForms();
    expect(Object.keys(state.forms).sort()).toEqual(['x', 'x_2']);
    expect(state.forms.x_2.fields[0].key).toBe('b');
  });

  it('does nothing when no form has the old id', () => {
    saveForm(form([field('a')], 'other'), 'Other');
    expect(rekeyForms([{ from: 'x', to: 'x_2' }])).toBe(0);
    expect(Object.keys(loadForms().forms)).toEqual(['other']);
  });

  it('moves the forms inside the undo snapshot as well', () => {
    saveForm(form([field('a')], 'x'), 'X');
    pushFormSnapshot('before AI');
    rekeyForms([{ from: 'x', to: 'x_2' }]);
    const snap = getLatestFormSnapshot();
    expect(Object.keys(snap?.forms ?? {})).toEqual(['x_2']);
    expect(snap?.forms.x_2.taskId).toBe('x_2');
    expect(snap?.names).toEqual({ x_2: 'X' });
  });

  it('leaves no orphan: the form sits on the renamed task and reconcile finds nothing to attach', () => {
    saveForm(form([field('a')], 'pack_order'), 'Pack order');
    rekeyForms([{ from: 'pack_order', to: 'pack_order_2' }]);
    const result = reconcileForms([{ id: 'pack_order_2', name: 'Pack order' }]);
    expect(result).toEqual({ reattached: [], orphans: [] });
  });
});

describe('rekeyForms and entries of a newer build', () => {
  it('moves the key and the task id of an entry this build cannot read', () => {
    localStorage.setItem(
      `bpmn-studio.forms.v1`,
      JSON.stringify({
        version: 1,
        savedAt: '',
        forms: { x: { schemaVersion: 99, taskId: 'x', fields: [] } },
        names: {},
      }),
    );
    expect(loadForms().kept.x).toBeDefined();
    rekeyForms([{ from: 'x', to: 'x_2' }]);
    const kept = loadForms().kept;
    expect(Object.keys(kept)).toEqual(['x_2']);
    expect((kept.x_2 as { taskId: string }).taskId).toBe('x_2');
  });
});
