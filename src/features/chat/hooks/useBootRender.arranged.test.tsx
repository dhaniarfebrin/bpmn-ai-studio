import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { markProgrammaticCanvasXml, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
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

  it('clears the flag when the draft belongs to an older revision of the graph', async () => {
    saveCanvasDraftIfManual('<manual/>', 'rev-0');

    const { applied, importXML } = boot();
    await waitFor(() => expect(applied.commitApplied).toHaveBeenCalled());

    expect(importXML).not.toHaveBeenCalled();
    expect(isArrangedByHand()).toBe(false);
  });
});
