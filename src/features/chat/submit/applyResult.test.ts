import { beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import { buildDiagramXml, captureCanvasPositions, readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { semanticMismatches } from '@/lib/applyVerify';
import { clearCanvasDraft, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
import { applyResult } from './applyResult';
import { healIfDiverged } from './healIfDiverged';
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
vi.mock('@/lib/applyGraphOps', () => ({ applyGraphOps: vi.fn() }));
vi.mock('@/lib/applyVerify', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/applyVerify')>()),
  semanticMismatches: vi.fn(),
}));
vi.mock('./healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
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

function setup(previous: RichGraph, { manualEdits = false } = {}) {
  // Without manual edits the canvas shows exactly what was last applied.
  let canvasXml = manualEdits ? '<manual/>' : '<applied/>';
  vi.mocked(readXml).mockImplementation(async () => canvasXml);
  vi.mocked(renderToModeler).mockImplementation(async () => {
    canvasXml = '<rendered/>';
  });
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
      xml: () => '<applied/>',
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

describe('applyResult container-only changes', () => {
  beforeEach(() => vi.mocked(renderToModeler).mockReset());

  it.each([
    ['add an empty pool', (g: RichGraph): RichGraph => ({ ...g, pools: [...g.pools!, { id: 'Pool_2', name: 'Client' }] }), ['Pool_2'], 'Changed: Added pool "Client"'],
    ['rename the pool', (g: RichGraph): RichGraph => ({ ...g, pools: [{ id: 'Pool_1', name: 'Customer' }] }), ['Pool_1'], 'Changed: Renamed pool "Company" to "Customer"'],
  ])('%s: renders, commits, snapshots and drops the old draft', async (_label, edit, changedIds, changedSummary) => {
    const previous = base();
    const result = edit(base());
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied', changedIds, changedSummary });
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
    expect(sync.applied.commitXml).toHaveBeenCalledWith('<rendered/>');
    expect(sync.saveSnapshot).toHaveBeenCalledWith('<applied/>', previous, 'edit', false);
    expect(clearCanvasDraft).toHaveBeenCalledOnce();
    expect(saveCanvasDraftIfManual).not.toHaveBeenCalled();
    // The invariant guard checks the stored graph right after the render.
    const stored = vi.mocked(sync.setRichGraph).mock.calls[0][0];
    expect(healIfDiverged).toHaveBeenCalledWith(ctx.modeler, stored, sync.applied, 'apply');
  });

  it('asks before adding a pool and names it in the review', async () => {
    const previous = base();
    const result = { ...base(), pools: [...previous.pools!, { id: 'Pool_2', name: 'Client' }] };
    const { ctx, sync } = setup(previous);

    await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(ctx.requestConfirmation).toHaveBeenCalledOnce();
    const request = vi.mocked(ctx.requestConfirmation).mock.calls[0][0];
    expect(request.description).toContain('pool or lane changes');
    expect(request.details).toEqual(['Added pool "Client"']);
  });

  it('an edit that never renders keeps the canvas and rebases the manual draft', async () => {
    const previous = base();
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Company', role: 'Sells goods' }] };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    // Nothing visible changed, so there is nothing to highlight or summarize.
    expect(outcome).toEqual({ kind: 'applied', changedIds: [] });
    expect(sync.setRichGraph).toHaveBeenCalledOnce();
    expect(healIfDiverged).not.toHaveBeenCalled();
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(sync.saveSnapshot).not.toHaveBeenCalled();
    expect(sync.applied.commitGraph).not.toHaveBeenCalled();
    expect(saveCanvasDraftIfManual).toHaveBeenCalledOnce();
    expect(clearCanvasDraft).not.toHaveBeenCalled();
  });

  it('a pool description is documentation in the file, so it renders', async () => {
    const previous = base();
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Company', description: 'Sells goods' }] };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome.kind).toBe('applied');
    expect(renderToModeler).toHaveBeenCalledOnce();
  });

  it('a pool rename over manual edits keeps positions instead of discarding them', async () => {
    const previous = base();
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Client' }] };
    const { ctx, sync } = setup(previous, { manualEdits: true });

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({
      kind: 'applied',
      changedIds: ['Pool_1'],
      changedSummary: 'Changed: Renamed pool "Company" to "Client"',
    });
    expect(ctx.requestConfirmation).toHaveBeenCalledOnce();
    const request = vi.mocked(ctx.requestConfirmation).mock.calls[0][0];
    expect(request.title).toBe('Preserve manual positions?');
    expect(request.destructive).toBe(false);
    expect(captureCanvasPositions).toHaveBeenCalledOnce();
    expect(renderToModeler).toHaveBeenCalledOnce();
  });

  it('a new pool over manual edits still asks to discard them', async () => {
    const previous = base();
    const result = { ...base(), pools: [...previous.pools!, { id: 'Pool_2', name: 'Client' }] };
    const { ctx, sync } = setup(previous, { manualEdits: true });

    await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    const titles = vi.mocked(ctx.requestConfirmation).mock.calls.map(([request]) => request.title);
    expect(titles).toEqual(['Apply structural change?', 'Discard manual canvas edits?']);
    expect(captureCanvasPositions).not.toHaveBeenCalled();
  });
});

// A pool-less graph renders the process name; a pooled graph never does.
function poolless(): RichGraph {
  const g = base();
  return {
    ...g,
    process: { ...g.process, kind: 'process' },
    pools: undefined,
    lanes: g.lanes!.map(({ id, name, order }) => ({ id, name, order })),
  };
}

describe('applyResult process name', () => {
  beforeEach(() => vi.mocked(renderToModeler).mockReset());

  it('a pool-less process rename renders', async () => {
    const previous = poolless();
    const result = { ...poolless(), process: { ...previous.process, name: 'Refund' } };
    const { ctx, sync } = setup(previous);

    await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
  });

  it('a pooled process rename is invisible and leaves the canvas alone', async () => {
    const previous = base();
    const result = { ...base(), process: { ...previous.process, name: 'Refund' } };
    const { ctx, sync } = setup(previous);

    await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(renderToModeler).not.toHaveBeenCalled();
    expect(sync.saveSnapshot).not.toHaveBeenCalled();
  });
});

describe('applyResult incremental branch', () => {
  const target = { baseXml: '<base/>', xml: '<target/>', laidOut: true, warnings: [] };

  beforeEach(() => {
    vi.mocked(renderToModeler).mockReset();
    vi.mocked(buildDiagramXml).mockResolvedValue(target);
    vi.mocked(applyGraphOps).mockResolvedValue(true);
    vi.mocked(semanticMismatches).mockResolvedValue([]);
  });

  it('replays an element-only edit in place when containers are unchanged', async () => {
    const previous = base();
    const result = {
      ...base(),
      elements: previous.elements.map((el) => (el.id === 'start' ? { ...el, name: 'Begin' } : el)),
    };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({
      kind: 'applied',
      changedIds: ['start'],
      changedSummary: 'Changed: Renamed start "Start" to "Begin"',
    });
    expect(applyGraphOps).toHaveBeenCalledOnce();
    const [, , , ops, xml] = vi.mocked(applyGraphOps).mock.calls[0];
    expect(ops).toEqual([{ kind: 'update-element', id: 'start', patch: { name: 'Begin' } }]);
    expect(xml).toBe('<target/>');
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
    expect(clearCanvasDraft).toHaveBeenCalledOnce();
  });

  it.each([
    ['rename the pool', (g: RichGraph): RichGraph => ({ ...g, pools: [{ id: 'Pool_1', name: 'Customer' }] }), ['Pool_1'], 'Changed: Renamed pool "Company" to "Customer"'],
    ['rename a lane', (g: RichGraph): RichGraph => ({ ...g, lanes: [{ ...g.lanes![0], name: 'Legal' }] }), ['Lane_1'], 'Changed: Renamed lane "Sales" to "Legal"'],
    [
      'rename a lane together with an element edit',
      (g: RichGraph): RichGraph => ({
        ...g,
        lanes: [{ ...g.lanes![0], name: 'Legal' }],
        elements: g.elements.map((el) => (el.id === 'start' ? { ...el, name: 'Begin' } : el)),
      }),
      ['start', 'Lane_1'],
      'Changed: Renamed lane "Sales" to "Legal", Renamed start "Start" to "Begin"',
    ],
    [
      'add an empty lane',
      (g: RichGraph): RichGraph => ({
        ...g,
        lanes: [...g.lanes!, { id: 'Lane_2', name: 'Legal', order: 1, poolId: 'Pool_1' }],
      }),
      ['Lane_2'],
      'Changed: Added lane "Legal"',
    ],
  ])('%s: takes the full render, never the incremental replay', async (_label, edit, changedIds, changedSummary) => {
    const previous = base();
    const result = edit(base());
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied', changedIds, changedSummary });
    expect(applyGraphOps).not.toHaveBeenCalled();
    expect(semanticMismatches).not.toHaveBeenCalled();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(vi.mocked(renderToModeler).mock.calls[0][2]).toBe(target);
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
  });
});

describe('applyResult change summary', () => {
  const target = { baseXml: '<base/>', xml: '<target/>', laidOut: true, warnings: [] };

  beforeEach(() => {
    vi.mocked(renderToModeler).mockReset();
    vi.mocked(buildDiagramXml).mockResolvedValue(target);
    vi.mocked(applyGraphOps).mockResolvedValue(true);
    vi.mocked(semanticMismatches).mockResolvedValue([]);
  });

  it('names the first three changes and counts the rest', async () => {
    const previous = base();
    const result: RichGraph = {
      ...base(),
      elements: [
        ...base().elements,
        { id: 'a', type: 'bpmn:Task', name: 'Check', laneId: 'Lane_1' },
        { id: 'b', type: 'bpmn:Task', name: 'Pay', laneId: 'Lane_1' },
      ],
      flows: [
        ...base().flows,
        { id: 'flow_a', from: 'start', to: 'a', kind: 'sequence' },
        { id: 'flow_b', from: 'a', to: 'b', kind: 'sequence' },
      ],
    };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({
      kind: 'applied',
      changedIds: ['a', 'b', 'flow_a', 'flow_b'],
      changedSummary:
        'Changed: Added step "Check", Added step "Pay", Added connection from "Start" to "Check" (+1 more)',
    });
  });

  it('highlights and summarizes nothing for the first diagram', async () => {
    const { ctx, sync } = setup(base());
    const first = { ...sync, applied: { ...sync.applied, graph: () => null } };

    const outcome = await applyResult(ctx, { prompt: 'make', baseGraph: null, result: base() }, first);

    expect(outcome).toEqual({ kind: 'applied', changedIds: [] });
  });

  it('shows the description but tells the model what changed', async () => {
    const previous = base();
    const result = {
      ...base(),
      elements: previous.elements.map((el) => (el.id === 'start' ? { ...el, name: 'Begin' } : el)),
    };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    // The summary is the caller's to append to the display; the payload carries it already.
    expect(outcome).toMatchObject({ kind: 'applied', changedSummary: expect.stringMatching(/^Changed: /) });
    const summary = outcome.kind === 'applied' ? outcome.changedSummary : undefined;
    const updater = vi.mocked(ctx.updateMessages).mock.calls[0][0];
    expect(updater([])).toEqual([
      {
        role: 'assistant',
        display: 'Order process',
        payload: `Applied. ${summary}`,
        changes: [{ kind: 'renamed', text: 'Renamed start "Start" to "Begin"' }],
      },
    ]);
  });

  it('tells the model the description for the first diagram, which has no summary', async () => {
    const { ctx, sync } = setup(base());
    const first = { ...sync, applied: { ...sync.applied, graph: () => null } };

    await applyResult(ctx, { prompt: 'make', baseGraph: null, result: base() }, first);

    const updater = vi.mocked(ctx.updateMessages).mock.calls[0][0];
    expect(updater([])).toEqual([
      { role: 'assistant', display: 'Order process', payload: 'Applied. Order process' },
    ]);
  });

  it('tells the model a declined structural review changed nothing', async () => {
    const previous = base();
    const result = { ...base(), pools: [...previous.pools!, { id: 'Pool_2', name: 'Client' }] };
    const { ctx, sync } = setup(previous);
    vi.mocked(ctx.requestConfirmation).mockResolvedValue(false);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'declined' });
    const updater = vi.mocked(ctx.updateMessages).mock.calls[0][0];
    const [message] = updater([]);
    expect(message.payload).toBe('Not applied: the user kept the current diagram.');
    expect(message.display).not.toBe(message.payload);
  });
});
