import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { getTemplate } from '@/features/chat/templates';
import { buildFormContext } from '@/lib/forms/formContext';
import { mergeForm } from '@/lib/forms/formMerge';
import { countFormSnapshots, loadForms, saveForm } from '@/lib/forms/formStorage';
import { createFormSpec, specFromAi } from '@/lib/forms/formSpec';
import type { FormsProposal } from '@/lib/forms/formTransport';
import { resetPageState } from '@/lib/workspace';

vi.mock('@/lib/forms/formTransport', () => ({ generateForms: vi.fn() }));
import { generateForms } from '@/lib/forms/formTransport';
import {
  applyReview,
  cancelGeneration,
  discardReview,
  isGenerating,
  startGeneration,
  targetsOf,
  undoLastAi,
} from './formsGenerate';
import { useFormsStore } from './formsStore';

const graph = getTemplate('leave-request', 'en');
const ctx = buildFormContext(graph, { lang: 'en' });

function proposalFor(ids: string[]): FormsProposal {
  const results = ids.map((taskId) => ({
    taskId,
    merge: mergeForm(
      loadForms().forms[taskId],
      { taskId, fields: [{ key: 'fullName', kind: 'text', label: 'Full name' }] },
      { newId: () => `id_${taskId}` }
    ),
  }));
  return {
    variables: [],
    results,
    failed: [],
    skipped: [],
    issues: [],
    diagnostics: [],
    context: ctx,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({
    provider: 'deepseek',
    apiKey: 'k',
    isConfigured: true,
    assistantBusy: false,
  });
  useFormsStore.setState({ gen: null, review: null, notice: null, forms: {}, snapshotCount: 0 });
});
afterEach(() => vi.mocked(generateForms).mockReset());

describe('startGeneration', () => {
  it('reports progress, then leaves a review and writes nothing', async () => {
    const seen: string[] = [];
    vi.mocked(generateForms).mockImplementation(async (_graph, opts) => {
      opts?.onProgress?.({
        phase: 'forms',
        batch: 1,
        batches: 1,
        tasksTotal: 3,
        tasksDone: 1,
        fieldsDone: 2,
        draft: [{ taskId: 't_form', done: true, fields: [{ key: 'a' }] }],
      });
      seen.push(
        `busy:${useAppStore.getState().assistantBusy}`,
        `gen:${useFormsStore.getState().gen?.tasksDone}`
      );
      return proposalFor(['t_form', 't_review']);
    });
    await startGeneration({ graph, model: 'm', lang: 'en' });
    expect(seen).toEqual(['busy:true', 'gen:1']);
    const state = useFormsStore.getState();
    expect(state.gen).toBeNull();
    expect(state.review?.order).toEqual(['t_form', 't_review']);
    expect(state.review?.names.t_review).toBe('Review request');
    expect(loadForms().forms).toEqual({});
    expect(useAppStore.getState().assistantBusy).toBe(false);
    expect(isGenerating()).toBe(false);
  });

  it('asks only for the tasks without a locked form', () => {
    saveForm(createFormSpec('t_review', { meta: { locked: true } }));
    expect(targetsOf(graph)).toEqual(['t_form', 't_hr']);
    expect(targetsOf(graph, ['t_review', 't_hr'])).toEqual(['t_hr']);
  });

  it('says so when every wanted form is locked and calls no model', async () => {
    saveForm(createFormSpec('t_form', { meta: { locked: true } }));
    await startGeneration({ graph, taskIds: ['t_form'], model: 'm', lang: 'en' });
    expect(generateForms).not.toHaveBeenCalled();
    expect(useFormsStore.getState().notice).toContain('locked');
  });

  it('keeps the error for a retry and frees the assistant', async () => {
    vi.mocked(generateForms).mockRejectedValue(new Error('boom'));
    await startGeneration({ graph, model: 'm', lang: 'en' });
    expect(useFormsStore.getState().gen?.error).toBe('boom');
    expect(useFormsStore.getState().review).toBeNull();
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('drops the state when the user cancels', async () => {
    vi.mocked(generateForms).mockImplementation(
      (_graph, opts) =>
        new Promise((_resolve, reject) => {
          opts?.signal?.addEventListener('abort', () => reject(new Error('Request aborted.')));
        })
    );
    const running = startGeneration({ graph, model: 'm', lang: 'en' });
    expect(isGenerating()).toBe(true);
    expect(useFormsStore.getState().gen?.taskIds).toEqual(['t_form', 't_review', 't_hr']);
    cancelGeneration();
    await running;
    expect(useFormsStore.getState().gen).toBeNull();
    expect(useFormsStore.getState().review).toBeNull();
    expect(isGenerating()).toBe(false);
  });

  it('does not start a second generation while one runs', async () => {
    let release: (value: FormsProposal) => void = () => {};
    vi.mocked(generateForms).mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const first = startGeneration({ graph, model: 'm', lang: 'en' });
    await startGeneration({ graph, model: 'm', lang: 'en' });
    expect(generateForms).toHaveBeenCalledTimes(1);
    release(proposalFor([]));
    await first;
  });
});

describe('applyReview, discardReview, undoLastAi', () => {
  async function withReview() {
    vi.mocked(generateForms).mockResolvedValue(proposalFor(['t_form']));
    await startGeneration({ graph, model: 'm', lang: 'en' });
  }

  it('takes a snapshot, saves the proposal and reloads the store', async () => {
    saveForm(
      specFromAi(
        { taskId: 't_hr', fields: [{ key: 'old', kind: 'text', label: 'Old' }] },
        { newId: () => 'o1' }
      ),
      'Approve long leave'
    );
    await withReview();
    expect(applyReview()).toBe(true);
    expect(Object.keys(loadForms().forms).sort()).toEqual(['t_form', 't_hr']);
    expect(loadForms().names.t_form).toBe('Fill in leave form');
    expect(countFormSnapshots()).toBe(1);
    expect(useFormsStore.getState().review).toBeNull();
    expect(Object.keys(useFormsStore.getState().forms).sort()).toEqual(['t_form', 't_hr']);
    expect(useFormsStore.getState().snapshotCount).toBe(1);
  });

  it('puts the old forms back on undo', async () => {
    await withReview();
    applyReview();
    expect(undoLastAi()).toBe(true);
    expect(loadForms().forms).toEqual({});
    expect(useFormsStore.getState().forms).toEqual({});
  });

  it('leaves everything as it was on discard', async () => {
    await withReview();
    discardReview();
    expect(useFormsStore.getState().review).toBeNull();
    expect(loadForms().forms).toEqual({});
    expect(countFormSnapshots()).toBe(0);
  });

  it('refuses without a review', () => {
    expect(applyReview()).toBe(false);
  });
});
