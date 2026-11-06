import { beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import { field, form } from '@/lib/forms/testUtils';
import { resetPageState } from '@/lib/workspace';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { applyResult } from './applyResult';
import type { CanvasSync, SubmitContext } from './types';

// These fakes have no element registry; the empty-canvas restore point has its own tests.
vi.mock('@/features/bpmn/canvasHasDrawing', () => ({ canvasHasDrawing: () => true }));

vi.mock('@/features/bpmn/canvasSync', () => ({
  buildDiagramXml: vi.fn(),
  captureCanvasPositions: vi.fn(),
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
  restoreCanvasPositions: vi.fn(),
}));
vi.mock('./healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
vi.mock('@/lib/canvasDraftStorage', () => ({
  clearCanvasDraft: vi.fn(),
  markProgrammaticCanvasXml: vi.fn(),
  runProgrammaticRender: async (render: () => Promise<unknown>) => render(),
  saveCanvasDraftIfManual: vi.fn(),
}));

const stamp = '2026-01-01T00:00:00.000Z';

// The model names a message like a task: normalize yields the id to the message.
function colliding(over: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'Orders',
    meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Orders', kind: 'process' },
    lanes: [{ id: 'Lane_1', name: 'Staff', order: 0 }],
    messages: [{ id: 'pack_order', name: 'Order' }],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
      { id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack order', laneId: 'Lane_1' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'pack_order', kind: 'sequence' },
      { id: 'f2', from: 'pack_order', to: 'end', kind: 'sequence' },
    ],
    ...over,
  };
}

function setup(previous: RichGraph | null) {
  vi.mocked(readXml).mockResolvedValue('<xml/>');
  vi.mocked(renderToModeler).mockResolvedValue(undefined);
  const ctx = {
    modeler: {} as BpmnModeler,
    signal: new AbortController().signal,
    requestConfirmation: vi.fn().mockResolvedValue(true),
    updateMessages: vi.fn(),
    notify: vi.fn(),
  } as unknown as SubmitContext;
  const sync: CanvasSync = {
    applied: {
      graph: () => previous,
      xml: () => '<xml/>',
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    },
    saveSnapshot: vi.fn(),
    setRichGraph: vi.fn(),
    clearRedo: vi.fn(),
  };
  return { ctx, sync };
}

const taskIds = (g: RichGraph) => g.elements.filter((e) => e.type === 'bpmn:UserTask').map((e) => e.id);

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ bpmnImportWarnings: [] });
  vi.mocked(renderToModeler).mockReset();
});

describe('applyResult stores what the canvas shows', () => {
  it('renders, commits and stores the normalized ids of a new diagram', async () => {
    const { ctx, sync } = setup(null);

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result: colliding() }, sync);

    const rendered = vi.mocked(renderToModeler).mock.calls[0][1];
    const committed = vi.mocked(sync.applied.commitGraph).mock.calls[0][0];
    const stored = vi.mocked(sync.setRichGraph).mock.calls[0][0];
    expect(taskIds(rendered)).toEqual(['pack_order_2']);
    expect(taskIds(committed)).toEqual(['pack_order_2']);
    expect(taskIds(stored)).toEqual(['pack_order_2']);
    expect(stored.messages?.map((m) => m.id)).toEqual(['pack_order']);
    // Flow endpoints follow the renamed task.
    expect(stored.flows.map((f) => [f.from, f.to])).toEqual([
      ['start', 'pack_order_2'],
      ['pack_order_2', 'end'],
    ]);
  });

  it('stores a created root with its reference, and the rest of the result unchanged', async () => {
    const { ctx, sync } = setup(null);
    const result = colliding({
      messages: undefined,
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
        { id: 'notify', type: 'bpmn:SendTask', name: 'Notify customer', laneId: 'Lane_1', ref: 'order_msg' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
      ],
      flows: [
        { id: 'f1', from: 'start', to: 'notify', kind: 'sequence' },
        { id: 'f2', from: 'notify', to: 'end', kind: 'sequence' },
      ],
    });

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result }, sync);

    const stored = vi.mocked(sync.setRichGraph).mock.calls[0][0];
    expect(stored.messages).toEqual([{ id: 'order_msg', name: 'Notify customer' }]);
    expect(stored.elements.find((e) => e.id === 'notify')?.ref).toBe('order_msg');
    expect(useAppStore.getState().bpmnImportWarnings).toEqual([]);
  });

  it('moves the form of a renamed User Task to its new id in the same step', async () => {
    saveForm(form([field('boxes')], 'pack_order'), 'Pack order');
    const { ctx, sync } = setup(null);

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result: colliding() }, sync);

    const state = loadForms();
    expect(Object.keys(state.forms)).toEqual(['pack_order_2']);
    expect(state.forms.pack_order_2.taskId).toBe('pack_order_2');
    expect(state.names).toEqual({ pack_order_2: 'Pack order' });
    // The open Form tab reads the store, so it must be told.
    expect(Object.keys(useFormsStore.getState().forms)).toEqual(['pack_order_2']);
  });

  it('keeps the visible repair notes on a full render, which no longer sees them', async () => {
    const { ctx, sync } = setup(null);
    // A send task that points at a signal: the reference goes, and the user is told.
    const result = colliding({
      messages: undefined,
      signals: [{ id: 'sig', name: 'Sig' }],
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
        { id: 'notify', type: 'bpmn:SendTask', name: 'Notify customer', laneId: 'Lane_1', ref: 'sig' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
      ],
      flows: [
        { id: 'f1', from: 'start', to: 'notify', kind: 'sequence' },
        { id: 'f2', from: 'notify', to: 'end', kind: 'sequence' },
      ],
    });

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result }, sync);

    const warnings = useAppStore.getState().bpmnImportWarnings;
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Notify customer');
    expect(vi.mocked(sync.setRichGraph).mock.calls[0][0].elements.find((e) => e.id === 'notify')?.ref).toBeUndefined();
  });

  it('does not repeat a note the render already put on the list', async () => {
    const { ctx, sync } = setup(null);
    const result = colliding({
      messages: undefined,
      signals: [{ id: 'sig', name: 'Sig' }],
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
        { id: 'notify', type: 'bpmn:SendTask', name: 'Notify customer', laneId: 'Lane_1', ref: 'sig' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
      ],
      flows: [
        { id: 'f1', from: 'start', to: 'notify', kind: 'sequence' },
        { id: 'f2', from: 'notify', to: 'end', kind: 'sequence' },
      ],
    });
    await applyResult(ctx, { prompt: 'make', baseGraph: null, result }, sync);
    const first = useAppStore.getState().bpmnImportWarnings;
    useAppStore.setState({ bpmnImportWarnings: first });
    await applyResult(ctx, { prompt: 'make', baseGraph: null, result }, sync);
    expect(useAppStore.getState().bpmnImportWarnings).toEqual(first);
  });

  it('an edit of a diagram stored before the fix shows only the edit, not the id repair', async () => {
    // Stored raw by an older build: the task still carries the id the message took.
    // Enough elements that one rename stays under the "structural" threshold.
    const many = (name: string) =>
      colliding({
        elements: [
          ...colliding().elements.map((e) => (e.id === 'end' ? { ...e, name } : e)),
          ...['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, type: 'bpmn:Task' as const, name: id, laneId: 'Lane_1' })),
        ],
      });
    const previous = many('End');
    const result = many('Done');
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'rename end', baseGraph: previous, result }, sync);

    expect(outcome.kind).toBe('applied');
    expect(ctx.requestConfirmation).not.toHaveBeenCalled();
    expect(outcome.kind === 'applied' && outcome.changedIds).toEqual(['end']);
    const stored = vi.mocked(sync.setRichGraph).mock.calls[0][0];
    expect(taskIds(stored)).toEqual(['pack_order_2']);
  });

  it('shows the same repair once with its count on a full render', async () => {
    const { ctx, sync } = setup(null);
    const send = (id: string) => ({ id, type: 'bpmn:SendTask' as const, name: 'Notify', laneId: 'Lane_1', ref: 'sig' });
    const result = colliding({
      messages: undefined,
      signals: [{ id: 'sig', name: 'Sig' }],
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_1' },
        send('n1'),
        send('n2'),
        { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_1' },
      ],
      flows: [
        { id: 'f1', from: 'start', to: 'n1', kind: 'sequence' },
        { id: 'f2', from: 'n1', to: 'n2', kind: 'sequence' },
        { id: 'f3', from: 'n2', to: 'end', kind: 'sequence' },
      ],
    });

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result }, sync);

    const warnings = useAppStore.getState().bpmnImportWarnings;
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/\(×2\)$/);
  });
});
