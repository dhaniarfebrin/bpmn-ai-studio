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
    ['add an empty pool', (g: RichGraph): RichGraph => ({ ...g, pools: [...g.pools!, { id: 'Pool_2', name: 'Client' }] })],
    ['rename the pool', (g: RichGraph): RichGraph => ({ ...g, pools: [{ id: 'Pool_1', name: 'Customer' }] })],
  ])('%s: renders, commits, snapshots and drops the old draft', async (_label, edit) => {
    const previous = base();
    const result = edit(base());
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied' });
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
    expect(sync.applied.commitXml).toHaveBeenCalledWith('<rendered/>');
    expect(sync.saveSnapshot).toHaveBeenCalledWith('<applied/>', previous, 'edit');
    expect(clearCanvasDraft).toHaveBeenCalledOnce();
    expect(saveCanvasDraftIfManual).not.toHaveBeenCalled();
    // The invariant guard checks the stored graph right after the render.
    const stored = vi.mocked(sync.setRichGraph).mock.calls[0][0];
    expect(healIfDiverged).toHaveBeenCalledWith(ctx.modeler, stored, sync.applied, 'apply');
  });

  it('a failed heal reports a render error instead of success', async () => {
    const previous = base();
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Customer' }] };
    const { ctx, sync } = setup(previous);
    vi.mocked(healIfDiverged).mockRejectedValueOnce(new Error('boom'));

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'failed', renderError: expect.stringContaining('boom') });
    expect(ctx.notify).not.toHaveBeenCalled();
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
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Company', description: 'Sells goods' }] };
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied' });
    expect(sync.setRichGraph).toHaveBeenCalledOnce();
    expect(healIfDiverged).not.toHaveBeenCalled();
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(sync.saveSnapshot).not.toHaveBeenCalled();
    expect(sync.applied.commitGraph).not.toHaveBeenCalled();
    expect(saveCanvasDraftIfManual).toHaveBeenCalledOnce();
    expect(clearCanvasDraft).not.toHaveBeenCalled();
  });

  it('a pool rename over manual edits keeps positions instead of discarding them', async () => {
    const previous = base();
    const result = { ...base(), pools: [{ id: 'Pool_1', name: 'Client' }] };
    const { ctx, sync } = setup(previous, { manualEdits: true });

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied' });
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

    expect(outcome).toEqual({ kind: 'applied' });
    expect(applyGraphOps).toHaveBeenCalledOnce();
    const [, , , ops, xml] = vi.mocked(applyGraphOps).mock.calls[0];
    expect(ops).toEqual([{ kind: 'update-element', id: 'start', patch: { name: 'Begin' } }]);
    expect(xml).toBe('<target/>');
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
    expect(clearCanvasDraft).toHaveBeenCalledOnce();
  });

  it.each([
    ['rename the pool', (g: RichGraph): RichGraph => ({ ...g, pools: [{ id: 'Pool_1', name: 'Customer' }] })],
    ['rename a lane', (g: RichGraph): RichGraph => ({ ...g, lanes: [{ ...g.lanes![0], name: 'Legal' }] })],
    [
      'rename a lane together with an element edit',
      (g: RichGraph): RichGraph => ({
        ...g,
        lanes: [{ ...g.lanes![0], name: 'Legal' }],
        elements: g.elements.map((el) => (el.id === 'start' ? { ...el, name: 'Begin' } : el)),
      }),
    ],
    [
      'add an empty lane',
      (g: RichGraph): RichGraph => ({
        ...g,
        lanes: [...g.lanes!, { id: 'Lane_2', name: 'Legal', order: 1, poolId: 'Pool_1' }],
      }),
    ],
  ])('%s: takes the full render, never the incremental replay', async (_label, edit) => {
    const previous = base();
    const result = edit(base());
    const { ctx, sync } = setup(previous);

    const outcome = await applyResult(ctx, { prompt: 'edit', baseGraph: previous, result }, sync);

    expect(outcome).toEqual({ kind: 'applied' });
    expect(applyGraphOps).not.toHaveBeenCalled();
    expect(semanticMismatches).not.toHaveBeenCalled();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(vi.mocked(renderToModeler).mock.calls[0][2]).toBe(target);
    expect(sync.applied.commitGraph).toHaveBeenCalledWith(result);
  });
});
