import { describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import { diffGraphs } from '@/lib/graphDiff';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { readXml } from '@/features/bpmn/canvasSync';
import { changedShapeIds } from '@/features/bpmn/highlightChanges';
import { t } from '@/i18n';
import { changedSummary } from '../opsSummary';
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

// A raw model graph as the full-edit path stores it: one pool, no lanes and
// kind "process". Normalize would add a lane and fix the kind. Five elements
// keep one rename under diffGraphs' 30% "structural" threshold.
function stored(): RichGraph {
  return {
    version: 1,
    description: 'Order process',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Order', kind: 'process' },
    pools: [{ id: 'pool_a', name: 'Shop' }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'task', type: 'bpmn:UserTask', name: 'Take order' },
      { id: 'pack', type: 'bpmn:Task', name: 'Pack' },
      { id: 'ship', type: 'bpmn:Task', name: 'Ship' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'f2', from: 'task', to: 'pack', kind: 'sequence' },
      { id: 'f3', from: 'pack', to: 'ship', kind: 'sequence' },
      { id: 'f4', from: 'ship', to: 'end', kind: 'sequence' },
    ],
  };
}

const rename = (name: string) =>
  applyGraphEditPlan(stored(), {
    description: 'Renamed the task.',
    ops: [{ kind: 'update-element', id: 'task', patch: { name } }],
  });

describe('ops result on an unnormalized stored graph', () => {
  it('reports a one-task rename as exactly that rename', () => {
    const base = stored();
    const result = rename('Take order now');
    const diff = diffGraphs(base, result);

    expect(diff.ops).toEqual([{ kind: 'update-element', id: 'task', patch: { name: 'Take order now' } }]);
    expect(diff.structural).toBe(false);
    expect(diff.containersChanged).toBe(false);
    // applyResult takes the incremental path only without a container change.
    expect(!diff.containersChanged && diff.ops.length > 0).toBe(true);
    expect(changedShapeIds(base, result, diff.ops)).toEqual(['task']);
    const summary = changedSummary(base, result, diff.ops, diff.containersChanged);
    expect(summary).toContain('Take order now');
    expect(summary).not.toMatch(/Start|Pack|Ship|End|Lane|kind/);
  });

  it('reports a rename to the current name as no change', async () => {
    vi.mocked(readXml).mockResolvedValue('<applied/>');
    const previous = stored();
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

    const outcome = await applyResult(
      ctx,
      { prompt: 'rename Take order to Take order', baseGraph: previous, result: rename('Take order') },
      sync,
    );

    expect(outcome).toEqual({ kind: 'no-change' });
    expect(messages.map((message) => message.display)).toEqual([t('chat.noChange')]);
    expect(sync.setRichGraph).not.toHaveBeenCalled();
    expect(ctx.requestConfirmation).not.toHaveBeenCalled();
  });
});
