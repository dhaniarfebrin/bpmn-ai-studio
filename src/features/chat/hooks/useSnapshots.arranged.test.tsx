import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { clearArrangedByHand, isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { pushGraphSnapshot } from '@/lib/graphSnapshotStorage';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useSnapshots } from './useSnapshots';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<restored/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

const graph = {
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup() {
  const noop = () => {};
  const applied = {
    graph: () => graph,
    xml: () => '<current/>',
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
  const hook = renderHook(() =>
    useSnapshots({
      getModeler: () => ({ importXML: vi.fn(async () => undefined) }) as unknown as BpmnModeler,
      applied,
      setRichGraph: noop,
      requestConfirmation: async () => true,
      updateMessages: noop,
      notifyCompletion: noop,
      setRenderError: noop,
    }),
  );
  return { applied, hook };
}

// The flag says whether the positions on the canvas are the user's. A restore brings back the
// arrangement the snapshot had, so it must bring back the flag the snapshot had too.
describe('Undo AI change and the arranged flag', () => {
  it('leaves a never-arranged diagram never arranged', async () => {
    const { applied, hook } = setup();
    hook.result.current.saveSnapshot('<before/>', graph, 'edit');
    expect(isArrangedByHand()).toBe(false);

    await act(() => hook.result.current.restorePrevious());

    expect(applied.commitApplied).toHaveBeenCalledWith(graph, '<restored/>');
    expect(isArrangedByHand()).toBe(false);
  });

  it('brings back the arrangement of a diagram that was arranged by hand', async () => {
    const { hook } = setup();
    markArrangedByHand();
    hook.result.current.saveSnapshot('<before/>', graph, 'edit');
    clearArrangedByHand(); // the edit that followed laid the diagram out afresh

    await act(() => hook.result.current.restorePrevious());

    expect(isArrangedByHand()).toBe(true);
  });

  it('keeps the flag of the state it was saved with, not the one at undo time', async () => {
    const { hook } = setup();
    hook.result.current.saveSnapshot('<before/>', graph, 'edit', false);
    markArrangedByHand();

    await act(() => hook.result.current.restorePrevious());

    expect(isArrangedByHand()).toBe(false);
  });

  it('carries the flag through redo and back', async () => {
    const { hook } = setup();
    hook.result.current.saveSnapshot('<before/>', graph, 'edit', false);
    markArrangedByHand(); // state at undo time: arranged

    await act(() => hook.result.current.restorePrevious());
    expect(isArrangedByHand()).toBe(false);

    await act(() => hook.result.current.redoPrevious());
    expect(isArrangedByHand()).toBe(true);

    await act(() => hook.result.current.redoPrevious());
    expect(isArrangedByHand()).toBe(false);
  });

  it('treats a snapshot saved before the flag existed as not arranged, so the next edit lays it out afresh', async () => {
    markArrangedByHand();
    pushGraphSnapshot({ graph, xml: '<old/>', label: 'old' });
    const { hook } = setup();

    await act(() => hook.result.current.restorePrevious());

    expect(isArrangedByHand()).toBe(false);
  });
});
