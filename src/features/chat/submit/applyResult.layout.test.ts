import { beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { RichGraph } from '@/lib/richGraphSchema';
import {
  buildDiagramXml,
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
} from '@/features/bpmn/canvasSync';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { nudgeNewShapes } from '@/lib/applyGraphOps/nudgeShapes';
import { semanticMismatches } from '@/lib/applyVerify';
import { isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { markProgrammaticCanvasXml, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
import { layoutRegressions } from '@/lib/layoutPolicy';
import { resetPageState } from '@/lib/workspace';
import { applyResult } from './applyResult';
import type { CanvasSync, SubmitContext } from './types';

vi.mock('@/features/bpmn/canvasSync', () => ({
  buildDiagramXml: vi.fn(),
  captureCanvasPositions: vi.fn(),
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
  restoreCanvasPositions: vi.fn(),
}));
vi.mock('@/lib/applyGraphOps', () => ({ applyGraphOps: vi.fn() }));
vi.mock('@/lib/applyGraphOps/nudgeShapes', () => ({ nudgeNewShapes: vi.fn() }));
vi.mock('@/lib/applyVerify', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/applyVerify')>()),
  semanticMismatches: vi.fn(),
}));
vi.mock('./healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
vi.mock('@/lib/layoutPolicy', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/layoutPolicy')>()),
  layoutRegressions: vi.fn(),
}));

const NOTE = 'Layout was tidied because the change did not fit the current arrangement.';
const target = { baseXml: '<base/>', xml: '<target/>', laidOut: true, warnings: [] };
const overlap = { code: 'node-overlap', message: 'nodes a and end overlap', subject: 'a' };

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

// A task inserted between start and end: one new element, one new flow, one reconnected flow.
const insertion = (): RichGraph => ({
  ...base(),
  elements: [...base().elements, { id: 'a', type: 'bpmn:Task', name: 'Check', laneId: 'Lane_1' }],
  flows: [
    { id: 'flow_1', from: 'start', to: 'a', kind: 'sequence' },
    { id: 'flow_a', from: 'a', to: 'end', kind: 'sequence' },
  ],
});
const rename = (): RichGraph => ({
  ...base(),
  elements: base().elements.map((el) => (el.id === 'start' ? { ...el, name: 'Begin' } : el)),
});
const newLane = (): RichGraph => ({
  ...base(),
  lanes: [...base().lanes!, { id: 'Lane_2', name: 'Legal', order: 1, poolId: 'Pool_1' }],
});
const poolRename = (): RichGraph => ({ ...base(), pools: [{ id: 'Pool_1', name: 'Customer' }] });

function setup({ manualEdits = false } = {}) {
  const previous = base();
  let canvasXml = manualEdits ? '<manual/>' : '<applied/>';
  vi.mocked(readXml).mockImplementation(async () => canvasXml);
  vi.mocked(renderToModeler).mockImplementation(async () => {
    canvasXml = '<rendered/>';
  });
  vi.mocked(applyGraphOps).mockImplementation(async () => {
    canvasXml = '<incremental/>';
    return true;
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
  const run = (result: RichGraph, manualEditsSynced?: boolean) =>
    applyResult(ctx, { prompt: 'edit', baseGraph: previous, result, manualEditsSynced }, sync);
  const shown = () => {
    const updater = vi.mocked(ctx.updateMessages).mock.calls[0][0];
    return updater([])[0].display;
  };
  const dialogs = () => vi.mocked(ctx.requestConfirmation).mock.calls.map(([request]) => request.title);
  return { ctx, sync, run, shown, dialogs, previous };
}

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  markProgrammaticCanvasXml(null);
  vi.mocked(renderToModeler).mockReset();
  vi.mocked(buildDiagramXml).mockResolvedValue(target);
  vi.mocked(semanticMismatches).mockResolvedValue([]);
  vi.mocked(layoutRegressions).mockResolvedValue([]);
});

describe('layout policy: diagram never arranged by hand', () => {
  it('lays a structural edit out afresh: no incremental replay, no kept positions', async () => {
    const { run, shown } = setup();

    const outcome = await run(insertion());

    expect(outcome.kind).toBe('applied');
    expect(applyGraphOps).not.toHaveBeenCalled();
    expect(captureCanvasPositions).not.toHaveBeenCalled();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(vi.mocked(renderToModeler).mock.calls[0][2]).toBe(target);
    expect(layoutRegressions).not.toHaveBeenCalled();
    expect(shown()).toBe('Order process');
  });

  it('keeps today\'s behaviour when auto-layout fell back to the simple grid', async () => {
    // A fresh layout that is only the fallback grid is worse than the positions already on the canvas.
    vi.mocked(buildDiagramXml).mockResolvedValue({ ...target, laidOut: false });
    const { run } = setup();

    await run(insertion());

    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(renderToModeler).not.toHaveBeenCalled();
  });

  it('keeps the positions through a rename, in place', async () => {
    const { run } = setup();

    await run(rename());

    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(renderToModeler).not.toHaveBeenCalled();
  });

  it('keeps the positions through a pool rename', async () => {
    const { run } = setup();

    await run(poolRename());

    expect(captureCanvasPositions).toHaveBeenCalledOnce();
    expect(vi.mocked(restoreCanvasPositions).mock.calls[0][2]).toEqual(new Set());
    expect(renderToModeler).toHaveBeenCalledOnce();
  });

  it('does not ask to discard manual edits that were already synced into the graph', async () => {
    const { run, dialogs } = setup({ manualEdits: true });

    await run(insertion(), true);

    expect(dialogs()).toEqual(['Apply structural change?']);
    expect(renderToModeler).toHaveBeenCalledOnce();
  });

  it('still warns before discarding manual edits it has no flag for', async () => {
    const { run, dialogs } = setup({ manualEdits: true });

    await run(insertion());

    expect(dialogs()).toEqual(['Apply structural change?', 'Discard manual canvas edits?']);
  });
});

describe('layout policy: diagram arranged by hand', () => {
  beforeEach(() => markArrangedByHand());

  it('keeps the arrangement when the edit fits it', async () => {
    const { run, shown } = setup();

    await run(insertion());

    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(layoutRegressions).toHaveBeenCalledWith('<applied/>', '<incremental/>');
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(true);
    expect(shown()).toBe('Order process');
  });

  it('lays out afresh and says so when the edit would not fit', async () => {
    vi.mocked(layoutRegressions).mockResolvedValue([overlap]);
    const { run, shown, dialogs, sync } = setup();

    const outcome = await run(insertion());

    expect(outcome.kind).toBe('applied');
    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(vi.mocked(renderToModeler).mock.calls[0][2]).toBe(target);
    expect(captureCanvasPositions).not.toHaveBeenCalled();
    // The replay's own changes are not manual edits to discard.
    expect(dialogs()).toEqual(['Apply structural change?']);
    expect(isArrangedByHand()).toBe(false);
    expect(shown()).toBe(`Order process\n${NOTE}`);
    // The edit tidied the layout, but the snapshot is of the arranged canvas it replaced.
    expect(sync.saveSnapshot).toHaveBeenCalledWith('<applied/>', expect.anything(), 'edit', true);
  });

  it('keeps the positions the user chose to preserve and moves only the new shapes off them', async () => {
    vi.mocked(layoutRegressions).mockResolvedValue([overlap]);
    const { ctx, run, dialogs } = setup({ manualEdits: true });
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion(), false);

    expect(dialogs()).toEqual(['Apply structural change?', 'Preserve manual positions?']);
    expect(nudgeNewShapes).toHaveBeenCalledWith(ctx.modeler, ['a']);
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(true);
  });

  it('keeps positions in the full render when the edit fits', async () => {
    const { run, shown } = setup();
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion());

    expect(captureCanvasPositions).toHaveBeenCalledOnce();
    // Only what the edit created or reconnected is routed again besides the shapes that moved.
    expect(vi.mocked(restoreCanvasPositions).mock.calls[0][2]).toEqual(new Set(['a', 'flow_a', 'flow_1']));
    expect(layoutRegressions).toHaveBeenCalledOnce();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(true);
    expect(shown()).toBe('Order process');
  });

  it('renders again without the kept positions when the full render would not fit', async () => {
    vi.mocked(layoutRegressions).mockResolvedValue([overlap]);
    const { run, shown } = setup();
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion());

    expect(restoreCanvasPositions).toHaveBeenCalledOnce();
    expect(renderToModeler).toHaveBeenCalledTimes(2);
    expect(isArrangedByHand()).toBe(false);
    expect(shown()).toBe(`Order process\n${NOTE}`);
  });

  it('does not check the layout after a rename', async () => {
    const { run } = setup();

    await run(poolRename());

    expect(captureCanvasPositions).toHaveBeenCalledOnce();
    expect(layoutRegressions).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(true);
  });

  it('gives the layout back to the app when a new lane changes the container structure', async () => {
    const { run, dialogs } = setup({ manualEdits: true });

    await run(newLane());

    expect(captureCanvasPositions).not.toHaveBeenCalled();
    expect(layoutRegressions).not.toHaveBeenCalled();
    // Manual edits still need the user's word.
    expect(dialogs()).toEqual(['Apply structural change?', 'Discard manual canvas edits?']);
    expect(isArrangedByHand()).toBe(false);
  });
});

describe('layout policy: arranged diagram, and auto-layout fell back to the simple grid', () => {
  beforeEach(() => {
    markArrangedByHand();
    // The only fresh layout on offer is the fallback grid, worse than the kept positions.
    vi.mocked(buildDiagramXml).mockResolvedValue({ ...target, laidOut: false });
    vi.mocked(layoutRegressions).mockResolvedValue([overlap]);
  });

  it('keeps the replayed positions although they do not fit, and says nothing about a tidy', async () => {
    const { run, shown } = setup();

    const outcome = await run(insertion());

    expect(outcome.kind).toBe('applied');
    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(true);
    expect(shown()).toBe('Order process');
  });

  it('keeps the restored positions in the full render and does not render the grid again', async () => {
    const { run, shown } = setup();
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion());

    expect(restoreCanvasPositions).toHaveBeenCalledOnce();
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(true);
    expect(shown()).toBe('Order process');
  });

  it('checks the full render and moves the new shapes off the kept ones instead of leaving the overlap', async () => {
    const { ctx, run } = setup();
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion());

    expect(layoutRegressions).toHaveBeenCalledOnce();
    expect(nudgeNewShapes).toHaveBeenCalledWith(ctx.modeler, ['a']);
    // The nudge is a placement, not a tidy: positions stay, no second render, no banner.
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(true);
  });

  it('leaves the new shapes alone when the full render has no new overlap', async () => {
    vi.mocked(layoutRegressions).mockResolvedValue([]);
    const { run } = setup();
    vi.mocked(applyGraphOps).mockResolvedValue(false);

    await run(insertion());

    expect(layoutRegressions).toHaveBeenCalledOnce();
    expect(nudgeNewShapes).not.toHaveBeenCalled();
  });

  it('does not tidy the incremental replay into the grid either', async () => {
    const { run } = setup();

    await run(insertion());

    expect(renderToModeler).not.toHaveBeenCalled();
    expect(nudgeNewShapes).not.toHaveBeenCalled();
  });
});

describe('the app moving shapes is not the user arranging them', () => {
  it('does not set the flag when saves finish during the position restore', async () => {
    const { run } = setup();
    vi.mocked(restoreCanvasPositions).mockImplementation(() => {
      // The restore's own change events end in a draft save of the moved canvas.
      saveCanvasDraftIfManual('<moved/>', 'rev-1');
    });

    await run(poolRename());

    expect(restoreCanvasPositions).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(false);
  });

  it('does not set the flag when saves finish during the incremental replay', async () => {
    const { run } = setup();
    vi.mocked(applyGraphOps).mockImplementation(async () => {
      saveCanvasDraftIfManual('<replaying/>', 'rev-1');
      return true;
    });

    await run(rename());

    expect(applyGraphOps).toHaveBeenCalledOnce();
    expect(isArrangedByHand()).toBe(false);
  });
});
