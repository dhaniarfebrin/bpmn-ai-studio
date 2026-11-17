import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { undoEdit, runOp } from '@/features/forms/editor/formEditor';
import { useFormsStore } from '@/features/forms/formsStore';
import type { EditTarget } from '@/lib/forms/formEditApply';
import { updateField } from '@/lib/forms/formOps';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import { countFormSnapshots, loadForms, saveForm, undoToFormSnapshot } from '@/lib/forms/formStorage';
import { field } from '@/lib/forms/testUtils';
import { markTabStale, resetPageState } from '@/lib/workspace';
import { NO_CHANGE_PAYLOAD } from '../conversationContext';
import type { ChatMessage } from '../types';
import { applyForms } from './applyForms';
import type { ModelOutcome, SubmitContext } from './types';

type Change = Extract<ModelOutcome, { kind: 'forms-change' }>;

const T = 'task_review';
const reason = field('reason', { origin: 'ai', label: 'Reason' });
const before = (): FormSpec => createFormSpec(T, { fields: [reason] });
const withEmail = (spec: FormSpec): FormSpec => ({
  ...spec,
  fields: [...spec.fields, field('email', { origin: 'ai', label: 'Email' })],
});

const target = (form: FormSpec | undefined, taskId = T, task = 'Review request'): EditTarget => ({ taskId, task, ...(form ? { form } : {}) });

const outcome = (spec: FormSpec, over: Partial<Change['result']> = {}, targets?: EditTarget[]): Change => ({
  kind: 'forms-change',
  targets: targets ?? [target(loadForms().forms[spec.taskId], spec.taskId)],
  result: {
    kind: 'applied',
    forms: [spec],
    summary: 'Added Email.',
    changes: [{ kind: 'added', taskId: spec.taskId, label: 'Email', what: [] }],
    touchedProtected: [],
    newForms: [],
    issues: [],
    repairs: [],
    corrected: false,
    ...over,
  },
});

let messages: ChatMessage[];
const notify = vi.fn();
function context(): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: new AbortController().signal,
    studioMessageId: 'msg-test',
    model: 'm',
    onProgress: () => {},
    holdStatus: () => {},
    releaseStatus: () => {},
    requestConfirmation: async () => true,
    updateMessages: (updater) => {
      messages = updater(messages);
    },
    notify,
  };
}
const last = () => messages[messages.length - 1]!;

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  messages = [];
  useFormsStore.setState({ forms: {}, histories: {}, gen: null, review: null, notice: null, selection: [], snapshotCount: 0 });
  saveForm(before(), 'Review request');
  useFormsStore.getState().reloadForms();
});

describe('applyForms', () => {
  it('writes the forms at once after one restore point, and shows them in the store', async () => {
    const after = withEmail(before());
    const result = await applyForms(context(), { outcome: outcome(after) });
    expect(result).toEqual({ kind: 'applied' });
    expect(loadForms().forms[T]!.fields.map((f) => f.key)).toEqual(['reason', 'email']);
    expect(useFormsStore.getState().forms[T]).toBe(after);
    expect(useFormsStore.getState().snapshotCount).toBe(1);
    expect(countFormSnapshots()).toBe(1);
    // "Undo last AI forms" brings the old form back.
    undoToFormSnapshot();
    expect(loadForms().forms[T]!.fields.map((f) => f.key)).toEqual(['reason']);
  });

  it('is one undo step of the workspace, on top of the hand edits already made in that form', async () => {
    runOp(T, (spec) => updateField(spec, 'id_reason', { label: 'Why' }));
    const current = useFormsStore.getState().forms[T]!;
    await applyForms(context(), { outcome: outcome(withEmail(current)) });
    undoEdit(T);
    expect(useFormsStore.getState().forms[T]!.fields.map((f) => f.key)).toEqual(['reason']);
    expect(useFormsStore.getState().forms[T]!.fields[0]!.label).toBe('Why');
    undoEdit(T);
    expect(useFormsStore.getState().forms[T]!.fields[0]!.label).toBe('Reason');
    expect(loadForms().forms[T]!.fields[0]!.label).toBe('Reason');
  });

  it('works when the form store has not loaded the form yet', async () => {
    useFormsStore.setState({ forms: {} });
    const stored = loadForms().forms[T]!;
    await applyForms(context(), { outcome: outcome(withEmail(stored)) });
    undoEdit(T);
    expect(loadForms().forms[T]!.fields.map((f) => f.key)).toEqual(['reason']);
  });

  it('replies with the model summary, a code-built change list and an Open form button, and tells the history the same', async () => {
    await applyForms(context(), { outcome: outcome(withEmail(before())) });
    expect(last()).toMatchObject({
      role: 'assistant',
      display: 'Added Email.',
      openForm: T,
      changes: [{ kind: 'added', text: 'Added “Email” to “Review request”' }],
    });
    expect(last().payload).toContain('Added Email.');
    expect(last().payload).toContain('Added “Email” to “Review request”');
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'answer', title: 'Forms updated' }));
  });

  it('names the other changes: moved, form settings, removed, fields the user had edited, new forms, problems', async () => {
    const outcomeWith = outcome(withEmail(before()), {
      summary: '',
      unsupported: 'Cannot copy a field.',
      changes: [
        { kind: 'moved', taskId: T, label: 'Reason', what: [] },
        { kind: 'form', taskId: T, what: ['title'] },
        { kind: 'removed', taskId: T, label: 'Old', what: [] },
        { kind: 'updated', taskId: T, label: 'Reason', what: ['label'] },
      ],
      touchedProtected: [
        { taskId: T, label: 'Phone' },
        { taskId: T, label: 'Phone' },
      ],
      newForms: ['task_new'],
      issues: [
        { severity: 'warning', code: 'labelEmpty', taskId: T, message: 'x' },
        { severity: 'error', code: 'keyInvalid', taskId: T, message: 'y' },
      ],
    });
    outcomeWith.targets.push(target(undefined, 'task_new', 'Fresh task'));
    await applyForms(context(), { outcome: outcomeWith });
    const reply = last();
    expect(reply.display).toBe(
      [
        'The form was updated.',
        'Cannot copy a field.',
        'New form for “Fresh task”.',
        'Also changed fields you had edited: Phone.',
        '2 problems are left in the forms. See To check in the Form tab.',
      ].join('\n\n'),
    );
    expect(reply.changes?.map((item) => item.text)).toEqual([
      'Moved “Reason” in “Review request”',
      'Changed the settings of the form “Review request”',
      'Removed “Old” from “Review request”',
      'Changed “Reason” in “Review request”',
    ]);
  });

  describe('a request that ran in batches', () => {
    const OTHER = 'task_fill';
    const second = () => createFormSpec(OTHER, { fields: [field('name', { origin: 'ai', label: 'Name' })] });
    // Two forms, as the merged result of two batches.
    const merged = (over: Partial<Change['result']> = {}): Change => {
      saveForm(second(), 'Fill request');
      useFormsStore.getState().reloadForms();
      const targets = [target(loadForms().forms[T], T), target(loadForms().forms[OTHER], OTHER, 'Fill request')];
      return {
        kind: 'forms-change',
        targets,
        result: {
          kind: 'applied',
          forms: [withEmail(before()), withEmail(second())],
          summary: 'Added Email. Added Email.',
          changes: [
            { kind: 'added', taskId: T, label: 'Email', what: [] },
            { kind: 'added', taskId: OTHER, label: 'Email', what: [] },
          ],
          touchedProtected: [],
          newForms: [],
          issues: [],
          repairs: [],
          corrected: false,
          ...over,
        },
      };
    };

    it('takes one restore point for all forms, one undo step in each form, and Undo last AI forms takes all back', async () => {
      await applyForms(context(), { outcome: merged() });
      expect(countFormSnapshots()).toBe(1);
      expect(loadForms().forms[T]!.fields).toHaveLength(2);
      expect(loadForms().forms[OTHER]!.fields).toHaveLength(2);
      undoToFormSnapshot();
      expect(loadForms().forms[T]!.fields).toHaveLength(1);
      expect(loadForms().forms[OTHER]!.fields).toHaveLength(1);
    });

    it('is one workspace undo step in each form', async () => {
      await applyForms(context(), { outcome: merged() });
      undoEdit(T);
      undoEdit(OTHER);
      expect(useFormsStore.getState().forms[T]!.fields).toHaveLength(1);
      expect(useFormsStore.getState().forms[OTHER]!.fields).toHaveLength(1);
    });

    it('lists the forms that were not changed, with the reason, after the changes', async () => {
      const outcomeWith = merged();
      outcomeWith.notChanged = [
        { taskId: 'task_a', task: 'Approve', reason: 'Which field?' },
        { taskId: 'task_b', task: 'Archive', reason: 'Which field?' },
      ];
      await applyForms(context(), { outcome: outcomeWith });
      expect(last().display).toBe('Added Email. Added Email.\n\nNot changed: Approve, Archive. Which field?');
      expect(last().payload).toContain('Not changed: Approve, Archive. Which field?');
    });

    it('still lists them when the batches that applied changed nothing', async () => {
      const outcomeWith = merged({ forms: [], changes: [], summary: '' });
      outcomeWith.notChanged = [{ taskId: 'task_a', task: 'Approve', reason: 'Cannot do that.' }];
      expect(await applyForms(context(), { outcome: outcomeWith })).toEqual({ kind: 'no-change' });
      expect(last().display).toBe('The forms already match your request.\n\nNot changed: Approve. Cannot do that.');
      expect(countFormSnapshots()).toBe(0);
    });
  });

  it('stores a new form with the task name', async () => {
    const fresh = withEmail(createFormSpec('task_new'));
    await applyForms(context(), {
      outcome: outcome(fresh, { newForms: ['task_new'] }, [target(undefined, 'task_new', 'Fresh task')]),
    });
    expect(loadForms().forms.task_new).toBeDefined();
    expect(loadForms().names.task_new).toBe('Fresh task');
    expect(last().openForm).toBe('task_new');
  });

  it('writes nothing and says so while an AI draft waits for review', async () => {
    useFormsStore.setState({ review: { order: ['task_x'], results: {}, names: {}, failed: [], skipped: [], issues: [] } });
    const result = await applyForms(context(), { outcome: outcome(withEmail(before())) });
    expect(result).toEqual({ kind: 'declined' });
    expect(loadForms().forms[T]!.fields).toHaveLength(1);
    expect(last()).toMatchObject({ display: expect.stringContaining('waiting for review'), openForm: 'task_x', openFormReview: true });
    expect(countFormSnapshots()).toBe(0);
  });

  it('declines when the form changed while the request ran', async () => {
    const read = outcome(withEmail(before()));
    runOp(T, (spec) => updateField(spec, 'id_reason', { label: 'Changed by hand' }));
    const result = await applyForms(context(), { outcome: read });
    expect(result).toEqual({ kind: 'declined' });
    expect(loadForms().forms[T]!.fields[0]!.label).toBe('Changed by hand');
    expect(loadForms().forms[T]!.fields).toHaveLength(1);
    expect(last().display).toContain('changed while the AI was working');
  });

  it('declines when a form was added or removed meanwhile', async () => {
    const read = outcome(withEmail(createFormSpec('task_new')), {}, [target(undefined, 'task_new', 'Fresh')]);
    saveForm(createFormSpec('task_new'), 'Fresh');
    expect(await applyForms(context(), { outcome: read })).toEqual({ kind: 'declined' });
  });

  it('is a no-change reply when the forms already match, with nothing stored', async () => {
    const result = await applyForms(context(), { outcome: outcome(before(), { forms: [], changes: [], summary: '' }) });
    expect(result).toEqual({ kind: 'no-change' });
    expect(last()).toMatchObject({ display: 'The forms already match your request.', payload: NO_CHANGE_PAYLOAD });
    expect(countFormSnapshots()).toBe(0);
  });

  it('fails with the save message when storage refuses, and keeps the store as it was', async () => {
    markTabStale();
    const result = await applyForms(context(), { outcome: outcome(withEmail(before())) });
    expect(result).toMatchObject({ kind: 'failed', renderError: expect.stringContaining('could not be saved') });
    expect(useFormsStore.getState().forms[T]!.fields).toHaveLength(1);
    expect(messages).toHaveLength(0);
  });
});
