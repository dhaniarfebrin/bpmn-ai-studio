import { describe, expect, it } from 'vitest';
import type { EditTarget } from '@/lib/forms/formEditApply';
import type { FormChangeResult } from '@/lib/forms/formEditTransport';
import { createFormSpec } from '@/lib/forms/formSpec';
import { MAX_CHANGE_CHARS, mergeApplied, notChangedLines, otherFormsFor, splitBatches } from './formBatches';

const targets = (n: number): EditTarget[] => Array.from({ length: n }, (_, i) => ({ taskId: `t${i + 1}`, task: `Task ${i + 1}` }));
const ids = (batches: EditTarget[][]) => batches.map((batch) => batch.map((target) => target.taskId));

describe('splitBatches', () => {
  it('keeps up to 5 forms in a batch, in order, each form whole', () => {
    expect(ids(splitBatches(targets(5), () => 10).batches)).toEqual([['t1', 't2', 't3', 't4', 't5']]);
    expect(ids(splitBatches(targets(7), () => 10).batches)).toEqual([['t1', 't2', 't3', 't4', 't5'], ['t6', 't7']]);
    expect(splitBatches(targets(20), () => 10).batches).toHaveLength(4);
  });

  it('starts a new batch when the next form would push the view over the size cap', () => {
    const size = (batch: readonly EditTarget[]) => batch.length * (MAX_CHANGE_CHARS / 2 - 1);
    expect(ids(splitBatches(targets(5), size).batches)).toEqual([['t1', 't2'], ['t3', 't4'], ['t5']]);
  });

  it('returns a form that is too large alone as tooBig and still batches the rest', () => {
    const size = (batch: readonly EditTarget[]) => (batch.some((target) => target.taskId === 't2') ? MAX_CHANGE_CHARS + 1 : 10);
    const { batches, tooBig } = splitBatches(targets(3), size);
    expect(ids(batches)).toEqual([['t1', 't3']]);
    expect(tooBig.map((target) => target.taskId)).toEqual(['t2']);
  });

  it('makes no batch for no form', () => {
    expect(splitBatches([], () => 0)).toEqual({ batches: [], tooBig: [] });
  });
});

describe('mergeApplied', () => {
  const applied = (taskId: string, over: Partial<Extract<FormChangeResult, { kind: 'applied' }>> = {}): Extract<FormChangeResult, { kind: 'applied' }> => ({
    kind: 'applied',
    forms: [createFormSpec(taskId)],
    summary: `Changed ${taskId}.`,
    changes: [{ kind: 'updated', taskId, label: 'Name', what: [] }],
    touchedProtected: [],
    newForms: [],
    issues: [],
    repairs: [],
    corrected: false,
    ...over,
  });

  it('puts the batches together as one result', () => {
    const merged = mergeApplied([
      applied('a', { corrected: true, newForms: ['a'], unsupported: 'No copy.' }),
      applied('b', { summary: '', touchedProtected: [{ taskId: 'b', label: 'Name' }] }),
    ]);
    expect(merged.forms.map((form) => form.taskId)).toEqual(['a', 'b']);
    expect(merged.summary).toBe('Changed a.');
    expect(merged.changes.map((change) => change.taskId)).toEqual(['a', 'b']);
    expect(merged.newForms).toEqual(['a']);
    expect(merged.touchedProtected).toEqual([{ taskId: 'b', label: 'Name' }]);
    expect(merged.corrected).toBe(true);
    expect(merged.unsupported).toBe('No copy.');
  });
});

describe('otherFormsFor', () => {
  it('leaves out the batch and reads the forms earlier batches changed', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => createFormSpec(id));
    const changedB = { ...b!, title: 'new' };
    const others = otherFormsFor({ a: a!, b: b!, c: c! }, [changedB], [{ taskId: 'a', task: 'A' }]);
    expect(others).toEqual([changedB, c]);
  });
});

describe('notChangedLines', () => {
  it('names the tasks that share a reason, one line for each reason', () => {
    const items = [
      { taskId: 'a', task: 'A', reason: 'Which field?' },
      { taskId: 'b', task: 'B', reason: 'Which field?' },
      { taskId: 'c', task: 'C', reason: 'Cannot do that.' },
    ];
    expect(notChangedLines(items)).toEqual(['Not changed: A, B. Which field?', 'Not changed: C. Cannot do that.']);
  });
});
