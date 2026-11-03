import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { renderToModeler } from '@/features/bpmn/canvasSync';
import { recordDiagnostic } from '@/lib/diagnostics';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { useBootRender } from './useBootRender';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<baseline/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
vi.mock('@/lib/diagnostics', () => ({ recordDiagnostic: vi.fn() }));

const graph = {
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'rev-1', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

const modeler = { importXML: vi.fn(async () => undefined) } as unknown as BpmnModeler;

function makeApplied() {
  return { graph: () => null, xml: () => null, commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.clearAllMocks();
  useAppStore.getState().setBpmnImportWarnings([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('boot render waiting for a slow canvas chunk', () => {
  it('renders once the modeler appears after several seconds', async () => {
    const applied = makeApplied();
    let ready = false;
    renderHook(() => useBootRender(graph, () => (ready ? modeler : null), applied));

    await vi.advanceTimersByTimeAsync(5000);
    expect(applied.commitApplied).not.toHaveBeenCalled();
    ready = true;
    await vi.advanceTimersByTimeAsync(200);

    expect(renderToModeler).toHaveBeenCalled();
    expect(applied.commitApplied).toHaveBeenCalled();
  });

  it('reports a failure instead of staying silent when the modeler never appears', async () => {
    const applied = makeApplied();
    renderHook(() => useBootRender(graph, () => null, applied));

    await vi.advanceTimersByTimeAsync(31_000);

    expect(applied.commitApplied).not.toHaveBeenCalled();
    expect(recordDiagnostic).toHaveBeenCalledWith('error', 'Boot render failed', expect.any(String));
    expect(useAppStore.getState().bpmnImportWarnings.length).toBeGreaterThan(0);
  });

  it('does nothing when unmounted while waiting', async () => {
    const applied = makeApplied();
    const { unmount } = renderHook(() => useBootRender(graph, () => null, applied));

    await vi.advanceTimersByTimeAsync(1000);
    unmount();
    await vi.advanceTimersByTimeAsync(40_000);

    expect(renderToModeler).not.toHaveBeenCalled();
    expect(recordDiagnostic).not.toHaveBeenCalled();
    expect(useAppStore.getState().bpmnImportWarnings).toEqual([]);
  });
});
