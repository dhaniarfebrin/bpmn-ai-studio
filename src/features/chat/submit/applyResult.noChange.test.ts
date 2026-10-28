import { describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { clearCanvasDraft, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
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

const NO_CHANGE =
  'I could not find anything to change for that request. Try naming the step, lane or pool you mean.';

function base(): RichGraph {
  return {
    version: 1,
    description: 'Order process',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'Pool_1', name: 'Company' }],
    lanes: [{ id: 'Lane_1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

describe('applyResult no-change outcome', () => {
  it('reports an unchanged result honestly and writes nothing', async () => {
    vi.mocked(readXml).mockResolvedValue('<applied/>');
    const previous = base();
    // The model rewrites its own summary and meta even when it changes nothing.
    const result = {
      ...base(),
      description: 'Updated the requested task.',
      meta: { ...base().meta, updatedAt: '2026-02-02T00:00:00.000Z' },
    };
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
      applied: {
        graph: () => previous,
        xml: () => '<applied/>',
        commitApplied: vi.fn(),
        commitGraph: vi.fn(),
        commitXml: vi.fn(),
      },
      saveSnapshot: vi.fn(),
      setRichGraph: vi.fn(),
      clearRedo: vi.fn(),
    };

    const outcome = await applyResult(ctx, { prompt: 'change nothing please', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'no-change' });
    expect(messages).toEqual([{ role: 'assistant', display: NO_CHANGE, payload: 'No change was needed.' }]);
    expect(sync.setRichGraph).not.toHaveBeenCalled();
    expect(sync.saveSnapshot).not.toHaveBeenCalled();
    expect(sync.clearRedo).not.toHaveBeenCalled();
    expect(sync.applied.commitGraph).not.toHaveBeenCalled();
    expect(sync.applied.commitApplied).not.toHaveBeenCalled();
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(clearCanvasDraft).not.toHaveBeenCalled();
    expect(saveCanvasDraftIfManual).not.toHaveBeenCalled();
    expect(ctx.requestConfirmation).not.toHaveBeenCalled();
    expect(ctx.notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'no-change' }));
  });
});
