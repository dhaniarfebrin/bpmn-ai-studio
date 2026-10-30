import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { graphToXml } from '@/lib/graphToXml';
import { pushGraphSnapshot } from '@/lib/graphSnapshotStorage';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import type { RichGraph } from '@/lib/richGraphSchema';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { useAppStore } from '@/store/useAppStore';
import { useSnapshots } from './useSnapshots';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

const base = (target?: RichGraph['target'], extra: RichGraph['elements'] = []): RichGraph => ({
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
    ...extra,
  ],
  flows: [{ id: 'F', from: 'S', to: 'E', kind: 'sequence' }],
  ...(target ? { target } : {}),
});
const xmlOf = (graph: RichGraph) => graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup({
  applied: appliedGraph = base(),
  appliedXml = '<applied/>',
  ensureModelerTarget,
}: { applied?: RichGraph; appliedXml?: string; ensureModelerTarget?: (target: string) => string | null } = {}) {
  const noop = () => {};
  const applied = {
    graph: vi.fn(() => appliedGraph),
    xml: () => appliedXml,
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
  const oldModeler = { id: 'old', importXML: vi.fn(async () => ({})) };
  const newModeler = { id: 'new', importXML: vi.fn(async () => ({})) };
  let current = oldModeler;
  const ensure = vi.fn((target: string) => {
    const previous = ensureModelerTarget ? ensureModelerTarget(target) : null;
    if (previous !== null) current = current === oldModeler ? newModeler : oldModeler;
    return previous;
  });
  const setRichGraph = vi.fn();
  const hook = renderHook(() =>
    useSnapshots({
      getModeler: () => current as unknown as BpmnModeler,
      ensureModelerTarget: ensure as never,
      applied,
      setRichGraph,
      requestConfirmation: async () => true,
      updateMessages: noop,
      notifyCompletion: noop,
      setRenderError: noop,
    }),
  );
  return { hook, applied, ensure, oldModeler, newModeler, setRichGraph };
}

describe('restore and the execution target', () => {
  it('restores a diagram of another target into a modeler built for it', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    const { hook, ensure, oldModeler, newModeler } = setup({ ensureModelerTarget: () => 'none' });
    pushGraphSnapshot({ graph: base('c7'), xml: '<c7/>', label: 'before' });

    await act(() => hook.result.current.restorePrevious());

    expect(ensure).toHaveBeenCalledWith('c7');
    expect(newModeler.importXML).toHaveBeenCalledWith('<c7/>');
    expect(oldModeler.importXML).not.toHaveBeenCalled();
    // The old canvas is read first, then replaced.
    expect(vi.mocked(readXml).mock.calls[0][0]).toBe(oldModeler);
  });

  it('asks for the plain target for a graph without one, and keeps the modeler when it matches', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    const { hook, ensure, oldModeler } = setup();
    pushGraphSnapshot({ graph: base(), xml: '<plain/>', label: 'before' });

    await act(() => hook.result.current.restorePrevious());

    expect(ensure).toHaveBeenCalledWith('none');
    expect(oldModeler.importXML).toHaveBeenCalledWith('<plain/>');
  });

  it('switches the modeler again for redo when the two states have other targets', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    // The canvas shows a c8 diagram; the snapshot is a c7 one.
    const { hook, ensure } = setup({ applied: base('c8'), ensureModelerTarget: () => 'c8' });
    pushGraphSnapshot({ graph: base('c7'), xml: '<c7/>', label: 'before' });

    await act(() => hook.result.current.restorePrevious());
    await act(() => hook.result.current.redoPrevious());

    expect(ensure.mock.calls.map(([target]) => target)).toEqual(['c7', 'c8']);
  });

  it('puts the old diagram back on a modeler of its own target when the restore fails', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    vi.mocked(renderToModeler).mockRejectedValue(new Error('boom'));
    const { hook, ensure, oldModeler, newModeler } = setup({ ensureModelerTarget: () => 'none' });
    // The snapshot XML cannot be imported either, so the render fallback runs and fails.
    newModeler.importXML.mockRejectedValueOnce(new Error('bad xml'));
    pushGraphSnapshot({ graph: base('c7'), xml: '<c7/>', label: 'before' });

    await act(() => hook.result.current.restorePrevious());

    expect(ensure.mock.calls.map(([target]) => target)).toEqual(['c7', 'none']);
    expect(oldModeler.importXML).toHaveBeenCalledWith('<live/>');
    expect(hook.result.current.canRedo).toBe(false);
  });

  it('empties the list of lost engine data, which belongs to the old state', async () => {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    useAppStore.getState().addEngineLossy(['stale']);
    const { hook } = setup();
    pushGraphSnapshot({ graph: base(), xml: '<plain/>', label: 'before' });

    await act(() => hook.result.current.restorePrevious());

    expect(useAppStore.getState().engineLossy).toEqual([]);
  });
});

describe('redo after a restore and edits not yet synced', () => {
  const manual = (): RichGraph['elements'] => [{ id: 'M', type: 'bpmn:Task', name: 'Drawn by hand' }];

  it('brings back what was on the canvas, not the last XML the app wrote', async () => {
    // The user drew a task by hand: it exists only in the live canvas XML.
    const liveXml = xmlOf(base(undefined, manual()));
    vi.mocked(readXml).mockResolvedValue(liveXml);
    const { hook, applied, oldModeler } = setup({ applied: base(), appliedXml: '<app-written/>' });
    pushGraphSnapshot({ graph: base(), xml: '<before/>', label: 'edit' });

    await act(() => hook.result.current.restorePrevious());
    expect(hook.result.current.canRedo).toBe(true);
    oldModeler.importXML.mockClear();
    applied.commitApplied.mockClear();

    await act(() => hook.result.current.redoPrevious());

    // Redo imports the live XML the canvas had, not '<app-written/>'.
    expect(oldModeler.importXML).toHaveBeenCalledWith(liveXml);
    const [graph] = applied.commitApplied.mock.calls[0];
    expect(graph.elements.map((e: { id: string }) => e.id)).toContain('M');
  });

  it('reads the live canvas when the redo slot is saved, whatever the applied XML says', async () => {
    const liveXml = xmlOf(base(undefined, manual()));
    vi.mocked(readXml).mockResolvedValue(liveXml);
    const { hook, oldModeler } = setup({ applied: base(), appliedXml: '<app-written/>' });
    pushGraphSnapshot({ graph: base(), xml: '<before/>', label: 'edit' });

    await act(() => hook.result.current.restorePrevious());
    await act(() => hook.result.current.redoPrevious());

    expect(oldModeler.importXML).not.toHaveBeenCalledWith('<app-written/>');
  });
});
