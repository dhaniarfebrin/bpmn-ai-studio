import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { clearArrangedByHand, isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { markProgrammaticCanvasXml, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
import { taskDiagram } from '@/lib/testing/layoutXml';
import { useBootRender } from './useBootRender';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<baseline/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

const graph = {
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'rev-1', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

beforeEach(() => {
  localStorage.clear();
  markProgrammaticCanvasXml(null);
});
afterEach(cleanup);

function boot() {
  const importXML = vi.fn(async () => undefined);
  const applied = {
    graph: () => null,
    xml: () => null,
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
  renderHook(() => useBootRender(graph, () => ({ importXML }) as unknown as BpmnModeler, applied));
  return { applied, importXML };
}

// Positions made by hand live only in the manual draft. A boot without one draws the app's layout,
// so the "arranged by hand" flag must not outlive it.
describe('boot render and the arranged flag', () => {
  it('clears the flag when no manual draft is restored: the canvas is the app layout again', async () => {
    markArrangedByHand();

    const { applied, importXML } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());

    expect(importXML).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(false);
  });

  it('keeps the flag when the manual draft is restored', async () => {
    saveCanvasDraftIfManual('<manual/>', 'rev-1');
    expect(isArrangedByHand()).toBe(true);

    const { applied, importXML } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());

    expect(importXML).toHaveBeenCalledWith('<manual/>');
    expect(isArrangedByHand()).toBe(true);
  });

  it('sets the flag for a draft saved before the flag existed when its shapes sit elsewhere', async () => {
    const { renderToModeler, readXml } = await import('@/features/bpmn/canvasSync');
    vi.mocked(readXml).mockResolvedValueOnce(taskDiagram([['a', 0, 100]]));
    saveCanvasDraftIfManual(taskDiagram([['a', 200, 100]]), 'rev-1');
    // No flag at all, as before it existed (a cleared flag reads "not arranged").
    for (const key of Object.keys(localStorage)) if (key.includes('arranged')) localStorage.removeItem(key);

    const { applied } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());

    expect(renderToModeler).toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(true);
  });

  it('clears the flag when the draft belongs to an older revision of the graph', async () => {
    saveCanvasDraftIfManual('<manual/>', 'rev-0');

    const { applied, importXML } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());

    expect(importXML).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(false);
  });
});

// The draft is what the user left. A canvas restored from it is the baseline for "did the user arrange
// something", not the canonical render: a draft made on a canvas laid out differently (the simple grid)
// would otherwise look arranged on its next rename.
describe('boot render and the baseline of the arranged flag', () => {
  const tasks: [string, number, number][] = [['a', 0, 100], ['b', 500, 340]];
  const draft = taskDiagram(tasks);

  it('compares later edits with the restored draft', async () => {
    saveCanvasDraftIfManual(draft, 'rev-1');
    clearArrangedByHand();

    const { applied } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());
    saveCanvasDraftIfManual(draft.replace('<bpmn:task id="a"/>', '<bpmn:task id="a" name="Check"/>'), 'rev-1');

    expect(isArrangedByHand()).toBe(false);
  });

  it('still sees a shape the user moves after the boot', async () => {
    saveCanvasDraftIfManual(draft, 'rev-1');
    clearArrangedByHand();

    const { applied } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());
    saveCanvasDraftIfManual(taskDiagram([tasks[0], ['b', 500, 400]]), 'rev-1');

    expect(isArrangedByHand()).toBe(true);
  });
});
