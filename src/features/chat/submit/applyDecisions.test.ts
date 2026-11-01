import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { readLink } from '@/lib/dmn/decisionLink';
import { countDmnSnapshots, getLatestDmnSnapshot, loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
import { resetPageState } from '@/lib/workspace';
import { NO_CHANGE_PAYLOAD } from '../conversationContext';
import type { ChatMessage } from '../types';
import { applyDecisions } from './applyDecisions';
import type { ModelOutcome, SubmitContext } from './types';

const doc = (...ids: string[]) =>
  `<definitions id="d">${ids.map((id) => `<decision id="${id}" name="${id} name"><decisionTable id="t_${id}"/></decision>`).join('')}</definitions>`;
const BEFORE = doc('old');
const AFTER = doc('old', 'fresh');

type Applied = Extract<ModelOutcome, { kind: 'decisions' }>;
const empty = { decisions: [], inputData: [], rules: [], inputs: [], outputs: [] };
const outcome = (over: Partial<Applied['result']> = {}, brtId?: string): Applied => ({
  kind: 'decisions',
  ...(brtId ? { brtId } : {}),
  result: {
    kind: 'applied',
    xml: AFTER,
    summary: 'Added the Fresh table.',
    created: [{ kind: 'decision', id: 'fresh', opIndex: 0 }],
    changed: empty,
    removed: [],
    issues: [],
    repairs: [],
    corrected: false,
    ...over,
  },
});

function graph(extra: Partial<RichGraph['elements'][number]> = {}): RichGraph {
  return {
    version: 1,
    description: 'Process',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'brt', type: 'bpmn:BusinessRuleTask', name: 'Check risk', ...extra },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'brt', kind: 'sequence' },
      { id: 'f2', from: 'brt', to: 'end', kind: 'sequence' },
    ],
  };
}

let messages: ChatMessage[];
const notify = vi.fn();
const replaceDiagram = vi.fn(async () => {});
function context(controller = new AbortController()): SubmitContext {
  return {
    modeler: {} as BpmnModeler,
    signal: controller.signal,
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

const run = (out: Applied, over: Partial<Parameters<typeof applyDecisions>[1]> = {}) =>
  applyDecisions(context(), { outcome: out, baseXml: BEFORE, target: 'none', graph: null, replaceDiagram, ...over });

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useDmnStore.setState(useDmnStore.getInitialState());
  messages = [];
  vi.clearAllMocks();
  saveDmn(BEFORE, 'none');
  useDmnStore.getState().reload();
});

describe('applyDecisions', () => {
  it('stores the new file, keeps the old one for "Undo AI change", and opens the workspace on the new decision', async () => {
    expect(await run(outcome())).toEqual({ kind: 'applied' });
    expect(loadDmn()?.xml).toBe(AFTER);
    expect(getLatestDmnSnapshot()?.xml).toBe(BEFORE);
    expect(useDmnStore.getState()).toMatchObject({ xml: AFTER, count: 2, snapshotCount: 1, focusId: 'fresh' });
  });

  it('replies with the summary and a "View table" target, and tells the user', async () => {
    await run(outcome());
    expect(messages).toEqual([
      { role: 'assistant', display: 'Added the Fresh table.', payload: 'Added the Fresh table.', openDecision: 'fresh' },
    ]);
    expect(notify).toHaveBeenCalledWith({ kind: 'answer', title: 'Decisions updated', detail: 'Added the Fresh table.' });
  });

  it('focuses a changed decision when none was created, and has no target when only a column changed', async () => {
    await run(outcome({ created: [], changed: { ...empty, decisions: ['old'] } }));
    expect(messages[0]).toMatchObject({ openDecision: 'old' });
    expect(useDmnStore.getState().focusId).toBe('old');
  });

  it('adds what the model could not do, and the problems left', async () => {
    await run(
      outcome({
        unsupported: 'Decision services are not supported.',
        issues: [
          { severity: 'error', code: 'x', ids: [], text: 'bad' },
          { severity: 'warning', code: 'y', ids: [], text: 'meh' },
        ],
      }),
    );
    expect(messages[0].display).toBe(
      'Added the Fresh table.\n\nDecision services are not supported.\n\n1 problem is left in the decisions. See Issues in Decisions.',
    );
  });

  it('says the decisions were updated when the model gave no summary', async () => {
    await run(outcome({ summary: '' }));
    expect(messages[0].display).toBe('The decisions were updated.');
  });

  it('reports no change and writes nothing when nothing was created, changed or removed', async () => {
    expect(await run(outcome({ created: [], summary: '' }))).toEqual({ kind: 'no-change' });
    expect(loadDmn()?.xml).toBe(BEFORE);
    expect(countDmnSnapshots()).toBe(0);
    expect(messages[0]).toMatchObject({ display: 'The decisions already match your request.', payload: NO_CHANGE_PAYLOAD });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'no-change' }));
  });

  it('declines when the decisions changed while the request ran, and leaves them as the user has them', async () => {
    saveDmn(doc('old', 'edited'), 'none');
    expect(await run(outcome())).toEqual({ kind: 'declined' });
    expect(loadDmn()?.xml).toBe(doc('old', 'edited'));
    expect(countDmnSnapshots()).toBe(0);
    expect(messages[0].display).toContain('changed while the AI was working');
  });

  it('counts the edits of the open editor that are not saved yet as the current decisions', async () => {
    const flush = vi.fn(async () => {
      saveDmn(doc('old', 'edited'), 'none');
      return null;
    });
    useDmnStore.setState({ api: { open: vi.fn(), undo: vi.fn(), redo: vi.fn(), flush, setDecisionId: vi.fn(), deselect: vi.fn() } });
    expect(await run(outcome())).toEqual({ kind: 'declined' });
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('starts the decisions of a diagram that had none, with nothing to undo', async () => {
    localStorage.clear();
    resetPageState();
    useDmnStore.getState().reload();
    expect(await run(outcome(), { baseXml: null })).toEqual({ kind: 'applied' });
    expect(loadDmn()?.xml).toBe(AFTER);
    expect(countDmnSnapshots()).toBe(0);
  });

  it('a cancel before the write stores nothing', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await applyDecisions(context(controller), { outcome: outcome(), baseXml: BEFORE, target: 'none', graph: null, replaceDiagram })).toEqual({ kind: 'cancelled' });
    expect(loadDmn()?.xml).toBe(BEFORE);
  });

  it('fails with a message when the file cannot be stored', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const result = await run(outcome());
    expect(result).toMatchObject({ kind: 'failed' });
  });
});

describe('linking the selected Business Rule Task', () => {
  it('links one new decision to the one selected task, through a render that keeps the shapes', async () => {
    await run(outcome({}, 'brt'), { graph: graph() });
    expect(replaceDiagram).toHaveBeenCalledTimes(1);
    const [linked, label, builtTarget, options] = replaceDiagram.mock.calls[0] as unknown as [RichGraph, string, undefined, object];
    expect(readLink(linked.elements.find((e) => e.id === 'brt')!, 'none')?.decisionId).toBe('fresh');
    expect(label).toBe('Before changing the decision of "Check risk"');
    expect(builtTarget).toBeUndefined();
    expect(options).toEqual({ keepPositions: true });
    expect(messages[0].display).toContain('Linked "Check risk" to the decision.');
  });

  it('does not link when no task is selected, when two decisions were created, or when none was', async () => {
    await run(outcome(), { graph: graph() });
    await run(outcome({ created: [{ kind: 'decision', id: 'a', opIndex: 0 }, { kind: 'decision', id: 'b', opIndex: 1 }] }, 'brt'), { baseXml: AFTER, graph: graph() });
    await run(outcome({ created: [], changed: { ...empty, decisions: ['old'] } }, 'brt'), { baseXml: loadDmn()?.xml ?? null, graph: graph() });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('keeps a task that runs its own code, and says so', async () => {
    const own = { ...graph({ ext: { props: { 'camunda:class': 'com.acme.Check' } } }), target: 'c7' as const };
    await run(outcome({}, 'brt'), { graph: own });
    expect(replaceDiagram).not.toHaveBeenCalled();
    expect(messages[0].display).toContain('"Check risk" already runs its own code, so it was not linked.');
    expect(loadDmn()?.xml).toBe(AFTER);
  });

  it('keeps the stored decisions and says so when the render fails', async () => {
    replaceDiagram.mockRejectedValueOnce(new Error('render failed'));
    await run(outcome({}, 'brt'), { graph: graph() });
    expect(loadDmn()?.xml).toBe(AFTER);
    expect(messages[0].display).toContain('The task could not be changed.');
  });
});
