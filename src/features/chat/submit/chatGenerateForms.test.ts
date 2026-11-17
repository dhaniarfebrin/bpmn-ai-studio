import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFormsStore } from '@/features/forms/formsStore';
import { createFormSpec } from '@/lib/forms/formSpec';
import { saveForm } from '@/lib/forms/formStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import { chatGenerateForms } from './chatGenerateForms';
import type { ModelOutcome, SubmitContext } from './types';

vi.mock('@/features/forms/formsGenerate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/forms/formsGenerate')>()),
  startGeneration: vi.fn(),
}));
import { startGeneration } from '@/features/forms/formsGenerate';

const graph: RichGraph = {
  version: 1,
  description: 'Process',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'task_fill', type: 'bpmn:UserTask', name: 'Fill request' },
    { id: 'task_review', type: 'bpmn:UserTask', name: 'Review request' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'flow_1', from: 'start', to: 'task_fill', kind: 'sequence' },
    { id: 'flow_2', from: 'task_fill', to: 'task_review', kind: 'sequence' },
    { id: 'flow_3', from: 'task_review', to: 'end', kind: 'sequence' },
  ],
};

type Generate = Extract<ModelOutcome, { kind: 'forms-generate' }>;
const outcome = (taskIds: string[], request = 'buatkan form'): Generate => ({ kind: 'forms-generate', taskIds, request });

let messages: ChatMessage[];
const notify = vi.fn();
function context(controller = new AbortController()): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
    studioMessageId: 'msg-test',
    model: 'test-model',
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
const done = { order: [] as string[], failed: [], skipped: [] };

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  messages = [];
  useAppStore.setState({ richGraph: graph, locale: 'en' });
  useFormsStore.setState({ forms: {}, gen: null, review: null });
});

describe('chatGenerateForms', () => {
  it('starts the generator inside the chat request: the chat owns the busy flag, the request and the cancel travel with it', async () => {
    const controller = new AbortController();
    vi.mocked(startGeneration).mockResolvedValue({ ...done, order: ['task_fill', 'task_review'] });
    const result = await chatGenerateForms(context(controller), { outcome: outcome(['task_fill', 'task_review'], 'buatkan form untuk semua') });
    expect(startGeneration).toHaveBeenCalledWith({
      graph,
      taskIds: ['task_fill', 'task_review'],
      model: 'test-model',
      lang: 'en',
      request: 'buatkan form untuk semua',
      signal: controller.signal,
      studioMessageId: 'msg-test',
      ownBusy: false,
    });
    expect(result).toEqual({ kind: 'applied' });
    expect(last()).toMatchObject({
      display: 'Draft forms ready for 2 tasks. Review them and choose Apply or Discard.',
      openForm: 'task_fill',
      openFormReview: true,
    });
  });

  it('says "1 task" for one draft', async () => {
    vi.mocked(startGeneration).mockResolvedValue({ ...done, order: ['task_review'] });
    await chatGenerateForms(context(), { outcome: outcome(['task_review']) });
    expect(last().display).toBe('Draft form ready for 1 task. Review it and choose Apply or Discard.');
  });

  it('uses the stored graph of the Form tab and leaves the workspace closed', async () => {
    vi.mocked(startGeneration).mockResolvedValue({ ...done, order: ['task_fill'] });
    await chatGenerateForms(context(), { outcome: outcome(['task_fill']) });
    expect(useFormsStore.getState().workspaceOpen).toBe(false);
  });

  it('does not start while a draft waits for review, and offers the review', async () => {
    useFormsStore.setState({ review: { order: ['task_fill'], results: {}, names: {}, failed: [], skipped: [], issues: [] } });
    const result = await chatGenerateForms(context(), { outcome: outcome(['task_review']) });
    expect(result).toEqual({ kind: 'declined' });
    expect(startGeneration).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ openForm: 'task_fill', openFormReview: true });
    expect(last().display).toContain('waiting for review');
  });

  it('says the task is not ready when the stored diagram does not have it yet', async () => {
    const result = await chatGenerateForms(context(), { outcome: outcome(['task_drawn_by_hand']) });
    expect(result).toEqual({ kind: 'declined' });
    expect(startGeneration).not.toHaveBeenCalled();
    expect(last().display).toContain('not in the saved diagram yet');
  });

  it('names the forms kept as they are when nothing is left to write, without a call', async () => {
    saveForm({ ...createFormSpec('task_fill'), meta: { ...createFormSpec('task_fill').meta, locked: true } }, 'Fill request');
    const result = await chatGenerateForms(context(), { outcome: outcome(['task_fill']) });
    expect(result).toEqual({ kind: 'declined' });
    expect(startGeneration).not.toHaveBeenCalled();
    expect(last().display).toBe('Nothing to write. These forms are set to Keep as it is: Fill request');
  });

  it('leaves a kept form out of the draft and names it, with the tasks that failed', async () => {
    saveForm({ ...createFormSpec('task_fill'), meta: { ...createFormSpec('task_fill').meta, locked: true } }, 'Fill request');
    vi.mocked(startGeneration).mockResolvedValue({
      order: [],
      failed: [{ taskId: 'task_review', reason: 'invalid' }],
      skipped: [],
    });
    const result = await chatGenerateForms(context(), { outcome: outcome(['task_fill', 'task_review']) });
    expect(vi.mocked(startGeneration).mock.calls[0]![0].taskIds).toEqual(['task_review']);
    expect(result).toEqual({ kind: 'no-change' });
    expect(last().display).toBe(
      ['The AI made no change to the forms of these tasks.', 'Not written: Review request', 'Locked, left as is: Fill request'].join('\n\n'),
    );
    expect(last().openForm).toBeUndefined();
  });

  it('reports a provider error in words, with no draft button', async () => {
    vi.mocked(startGeneration).mockResolvedValue({ ...done, error: 'The provider is busy.' });
    const result = await chatGenerateForms(context(), { outcome: outcome(['task_fill']) });
    expect(result).toEqual({ kind: 'no-change' });
    expect(last().display).toBe('The forms could not be written: The provider is busy.');
    expect(last().openForm).toBeUndefined();
  });

  it('posts nothing when the request was cancelled', async () => {
    const controller = new AbortController();
    vi.mocked(startGeneration).mockImplementation(async () => {
      controller.abort();
      return done;
    });
    expect(await chatGenerateForms(context(controller), { outcome: outcome(['task_fill']) })).toEqual({ kind: 'cancelled' });
    expect(messages).toEqual([]);
  });
});
