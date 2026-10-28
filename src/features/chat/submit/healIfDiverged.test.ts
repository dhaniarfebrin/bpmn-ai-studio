import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import {
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
} from '@/features/bpmn/canvasSync';
import { checkAppliedState } from '@/lib/stateInvariant';
import { recordDiagnostic } from '@/lib/diagnostics';
import { markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import { healIfDiverged } from './healIfDiverged';
import type { AppliedCanvas } from './types';

vi.mock('@/features/bpmn/canvasSync', () => ({
  captureCanvasPositions: vi.fn(),
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
  restoreCanvasPositions: vi.fn(),
}));
vi.mock('@/lib/stateInvariant', () => ({ checkAppliedState: vi.fn() }));
vi.mock('@/lib/diagnostics', () => ({ recordDiagnostic: vi.fn() }));
vi.mock('@/lib/canvasDraftStorage', () => ({
  markProgrammaticCanvasXml: vi.fn(),
  runProgrammaticRender: vi.fn(async (render: () => Promise<unknown>) => render()),
}));

// Each graph is its own stored revision, so the once-per-revision breaker
// never leaks between tests.
let revision = 0;

function graph(taskName: string, pools = [{ id: 'Pool_1', name: 'Company' }]): RichGraph {
  return {
    version: 1,
    description: taskName,
    meta: { createdAt: '', updatedAt: `rev-${++revision}`, originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Order', kind: 'collaboration' },
    pools,
    lanes: [{ id: 'Lane_1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
    elements: [{ id: 'task', type: 'bpmn:UserTask', name: taskName, laneId: 'Lane_1' }],
    flows: [],
  };
}

let stored: RichGraph;
let other: RichGraph;
beforeEach(() => {
  stored = graph('Check order');
  other = graph('Approve order');
});

function canvas(current?: RichGraph): AppliedCanvas {
  return {
    graph: () => current ?? other,
    xml: () => '<old/>',
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
}

describe('healIfDiverged', () => {
  it('does nothing when the state agrees', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue([]);
    const applied = canvas();

    expect(await healIfDiverged({}, stored, applied, 'apply')).toBe(false);
    expect(checkAppliedState).toHaveBeenCalledWith({ liveXml: '<live/>', stored, applied: other });
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(recordDiagnostic).not.toHaveBeenCalled();
  });

  it('logs, re-renders from the stored graph and commits it', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: pool "Client" missing']);
    const applied = canvas();
    const modeler = {};

    expect(await healIfDiverged(modeler, stored, applied, 'restore')).toBe(true);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'State divergence',
      'restore: canvas: pool "Client" missing',
    );
    expect(renderToModeler).toHaveBeenCalledWith(modeler, stored);
    expect(applied.commitApplied).toHaveBeenCalledWith(stored, '<live/>');
  });

  it('keeps moved shapes in place when the containers did not change', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: update-element task']);
    const moved = new Map([['task', { x: 640, y: 320 }]]);
    vi.mocked(captureCanvasPositions).mockReturnValue(moved);
    const modeler = {};

    expect(await healIfDiverged(modeler, stored, canvas(), 'apply')).toBe(true);
    expect(captureCanvasPositions).toHaveBeenCalledWith(modeler);
    expect(restoreCanvasPositions).toHaveBeenCalledWith(modeler, moved);
    const order = (fn: unknown) => vi.mocked(fn as () => void).mock.invocationCallOrder[0];
    expect(order(captureCanvasPositions)).toBeLessThan(order(renderToModeler));
    expect(order(renderToModeler)).toBeLessThan(order(restoreCanvasPositions));
  });

  it('drops positions when the containers changed', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: pool "Client" missing']);
    const twoPools = graph('Check order', [
      { id: 'Pool_1', name: 'Company' },
      { id: 'Pool_2', name: 'Client' },
    ]);

    expect(await healIfDiverged({}, twoPools, canvas(stored), 'apply')).toBe(true);
    expect(captureCanvasPositions).not.toHaveBeenCalled();
    expect(restoreCanvasPositions).toHaveBeenCalledWith({}, new Map());
  });

  it('never re-renders over a canvas that may hold a manual draft', async () => {
    vi.mocked(checkAppliedState).mockResolvedValue(['stored vs applied: update-element task']);
    const applied = canvas();

    expect(await healIfDiverged({}, stored, applied, 'boot', { checkCanvas: false })).toBe(true);
    expect(readXml).not.toHaveBeenCalled();
    expect(checkAppliedState).toHaveBeenCalledWith({ liveXml: null, stored, applied: other });
    expect(renderToModeler).not.toHaveBeenCalled();
    expect(applied.commitGraph).toHaveBeenCalledWith(stored);
  });

  it('heals a real divergence exactly once', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState)
      .mockResolvedValueOnce(['canvas: update-element task'])
      .mockResolvedValue([]);

    expect(await healIfDiverged({}, stored, canvas(), 'apply')).toBe(true);
    expect(await healIfDiverged({}, stored, canvas(), 'apply')).toBe(false);
    expect(renderToModeler).toHaveBeenCalledOnce();
    expect(recordDiagnostic).not.toHaveBeenCalledWith('warn', 'State divergence persists', expect.anything());
  });

  it('heals a persistent mismatch once, then stops for that revision', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: update-element task']);

    await healIfDiverged({}, stored, canvas(), 'apply');
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'State divergence persists',
      'apply: canvas: update-element task',
    );
    expect(await healIfDiverged({}, stored, canvas(), 'restore')).toBe(false);
    expect(await healIfDiverged({}, stored, canvas(), 'redo')).toBe(false);
    expect(renderToModeler).toHaveBeenCalledOnce();
  });

  it('logs a failed heal instead of throwing', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(checkAppliedState).mockResolvedValue(['canvas: update-element task']);
    vi.mocked(renderToModeler).mockRejectedValueOnce(new Error('boom'));

    expect(await healIfDiverged({}, stored, canvas(), 'apply')).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith('error', 'State heal failed', 'apply: boom');
  });

  it('marks the healed canvas, positions included, as programmatic', async () => {
    vi.mocked(readXml).mockResolvedValueOnce('<live/>').mockResolvedValue('<healed/>');
    vi.mocked(checkAppliedState).mockResolvedValueOnce(['canvas: update-element task']).mockResolvedValue([]);
    vi.mocked(captureCanvasPositions).mockReturnValue(new Map());

    await healIfDiverged({}, stored, canvas(), 'apply');

    expect(runProgrammaticRender).toHaveBeenCalledOnce();
    expect(markProgrammaticCanvasXml).toHaveBeenCalledWith('<healed/>');
    const order = (fn: unknown) => vi.mocked(fn as () => void).mock.invocationCallOrder.at(-1)!;
    expect(order(restoreCanvasPositions)).toBeLessThan(order(markProgrammaticCanvasXml));
  });
});
