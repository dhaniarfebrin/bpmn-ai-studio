import { describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import { readXml } from '@/features/bpmn/canvasSync';
import type { ChatMessage } from '../types';
import { applyResult } from './applyResult';
import type { CanvasSync, SubmitContext } from './types';

vi.mock('@/features/bpmn/canvasSync', () => ({
  buildDiagramXml: vi.fn(),
  captureCanvasPositions: vi.fn(),
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
  restoreCanvasPositions: vi.fn(),
}));
vi.mock('@/lib/canvasDraftStorage', () => ({
  clearCanvasDraft: vi.fn(),
  markProgrammaticCanvasXml: vi.fn(),
  runProgrammaticRender: async (render: () => Promise<unknown>) => render(),
  saveCanvasDraftIfManual: vi.fn(),
}));

function base(): RichGraph {
  return {
    version: 1,
    description: 'Order process',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Order', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

// The additive edit: a step between start and end, with the flow rebuilt through it.
function withStep(): RichGraph {
  const graph = base();
  graph.elements.splice(1, 0, { id: 'task', type: 'bpmn:UserTask', name: 'Review' });
  graph.flows = [
    { id: 'flow_1', from: 'start', to: 'task', kind: 'sequence' },
    { id: 'flow_2', from: 'task', to: 'end', kind: 'sequence' },
  ];
  return graph;
}

async function run(previous: RichGraph, result: RichGraph, skipReview: boolean) {
  vi.mocked(readXml).mockResolvedValue('<applied/>');
  let messages: ChatMessage[] = [];
  const ctx = {
    modeler: {} as BpmnModeler,
    signal: new AbortController().signal,
    requestConfirmation: vi.fn().mockResolvedValue(true),
    updateMessages: vi.fn((updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      messages = updater(messages);
    }),
    notify: vi.fn(),
  } as unknown as SubmitContext;
  const sync: CanvasSync = {
    applied: { graph: () => previous, xml: () => '<applied/>', commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() },
    saveSnapshot: vi.fn(),
    setRichGraph: vi.fn(),
    clearRedo: vi.fn(),
  };
  await applyResult(ctx, { prompt: 'x', baseGraph: previous, result, skipReview }, sync);
  return ctx;
}

describe('applyResult skipReview', () => {
  it('skips the dialog for a purely additive change', async () => {
    const extra = base();
    extra.elements.push({ id: 'task', type: 'bpmn:UserTask', name: 'Review' });
    extra.flows.push({ id: 'flow_2', from: 'end', to: 'task', kind: 'sequence' });
    expect((await run(base(), extra, true)).requestConfirmation).not.toHaveBeenCalled();
  });

  it('skips the dialog when a step is inserted and the flow around it is rewired', async () => {
    expect((await run(base(), withStep(), true)).requestConfirmation).not.toHaveBeenCalled();
  });

  it('still shows the dialog when the change removes an element', async () => {
    const previous = withStep();
    const result = base();
    result.elements.push({ id: 'a', type: 'bpmn:UserTask', name: 'A' }, { id: 'b', type: 'bpmn:UserTask', name: 'B' });
    expect((await run(previous, result, true)).requestConfirmation).toHaveBeenCalledTimes(1);
  });

  it('skips the dialog when a step is inserted and the end event is renamed', async () => {
    const result = withStep();
    result.elements[2] = { id: 'end', type: 'bpmn:EndEvent', name: 'Request closed' };
    expect((await run(base(), result, true)).requestConfirmation).not.toHaveBeenCalled();
  });

  it('shows the dialog when an old connection is cut: a flow removed with no path left', async () => {
    const previous = withStep();
    const result = withStep();
    result.flows = result.flows.filter((flow) => flow.id !== 'flow_2');
    result.elements.push({ id: 'extra', type: 'bpmn:UserTask', name: 'Extra' }, { id: 'extra2', type: 'bpmn:UserTask', name: 'Extra 2' });
    expect((await run(previous, result, true)).requestConfirmation).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog when a flow is pointed elsewhere and the old target is no longer reached', async () => {
    const previous = withStep();
    const result = withStep();
    result.elements.push({ id: 'side', type: 'bpmn:UserTask', name: 'Side' }, { id: 'side2', type: 'bpmn:UserTask', name: 'Side 2' });
    result.flows = [
      { id: 'flow_1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'flow_2', from: 'task', to: 'side', kind: 'sequence' },
    ];
    expect((await run(previous, result, true)).requestConfirmation).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog when a removed flow carried a condition', async () => {
    const previous = base();
    previous.flows[0] = { id: 'flow_1', from: 'start', to: 'end', kind: 'sequence', condition: 'approved' };
    expect((await run(previous, withStep(), true)).requestConfirmation).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog when an element changes type', async () => {
    const previous = withStep();
    const result = withStep();
    result.elements[1] = { id: 'task', type: 'bpmn:ServiceTask', name: 'Review' };
    result.elements.push({ id: 'a', type: 'bpmn:UserTask', name: 'A' }, { id: 'b', type: 'bpmn:UserTask', name: 'B' });
    expect((await run(previous, result, true)).requestConfirmation).toHaveBeenCalledTimes(1);
  });

  it('shows the dialog for an additive change without skipReview', async () => {
    const extra = base();
    extra.elements.push({ id: 'task', type: 'bpmn:UserTask', name: 'Review' });
    expect((await run(base(), extra, false)).requestConfirmation).toHaveBeenCalledTimes(1);
  });
});
