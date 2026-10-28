import { describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import {
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
} from '@/features/bpmn/canvasSync';
import { checkAppliedState } from '@/lib/stateInvariant';
import { recordDiagnostic } from '@/lib/diagnostics';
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

function graph(taskName: string, pools = [{ id: 'Pool_1', name: 'Company' }]): RichGraph {
  return {
    version: 1,
    description: taskName,
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Order', kind: 'collaboration' },
    pools,
    lanes: [{ id: 'Lane_1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
    elements: [{ id: 'task', type: 'bpmn:UserTask', name: taskName, laneId: 'Lane_1' }],
    flows: [],
  };
}

const stored = graph('Check order');
const other = graph('Approve order');

function canvas(current: RichGraph = other): AppliedCanvas {
  return {
    graph: () => current,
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
});
