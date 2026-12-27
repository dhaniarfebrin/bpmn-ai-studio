import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { emptyRichGraph } from '@/lib/emptyRichGraph';
import { getLatestGraphSnapshot, pushGraphSnapshot } from '@/lib/graphSnapshotStorage';
import { useAppStore } from '@/store/useAppStore';
import { useSnapshots } from './useSnapshots';

const canvas = vi.hoisted(() => ({ drawn: false }));
const handDrawn = vi.hoisted(() => ({ graph: null as unknown }));
vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<live/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('@/features/bpmn/canvasHasDrawing', () => ({ canvasHasDrawing: () => canvas.drawn }));
vi.mock('@/lib/bpmnImport', () => ({ importBpmnXml: vi.fn(async () => ({ graph: handDrawn.graph })) }));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: vi.fn(async (_ctx, graph) => graph) }));

const named = (description: string) => ({ ...emptyRichGraph(), description });

function setup() {
  const applied = {
    graph: () => useAppStore.getState().richGraph,
    xml: () => '<applied/>',
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
  return renderHook(() =>
    useSnapshots({
      getModeler: () => ({ importXML: vi.fn(async () => undefined) }) as unknown as BpmnModeler,
      applied,
      setRichGraph: vi.fn(),
      requestConfirmation: async () => true,
      updateMessages: () => {},
      notifyCompletion: () => {},
      setRenderError: () => {},
    }),
  ).result;
}

beforeEach(() => {
  localStorage.clear();
  canvas.drawn = false;
  useAppStore.setState({ richGraph: null });
});
afterEach(cleanup);

describe('saving a restore point before a reset', () => {
  it('keeps the diagram being reset, so undo does not go back to an older edit', async () => {
    pushGraphSnapshot({ graph: named('older'), xml: '<older/>', label: 'older edit' });
    useAppStore.setState({ richGraph: named('current') });
    const result = setup();

    await act(() => result.current.saveBeforeReset());

    expect(getLatestGraphSnapshot()).toMatchObject({ xml: '<live/>', graph: { description: 'current' } });
    expect(result.current.snapshotCount).toBe(2);
  });

  it('keeps a diagram drawn by hand, which has no stored graph', async () => {
    canvas.drawn = true;
    handDrawn.graph = named('by hand');
    const result = setup();

    await act(() => result.current.saveBeforeReset());

    expect(getLatestGraphSnapshot()).toMatchObject({ xml: '<live/>', graph: { description: 'by hand' } });
  });

  it('leaves nothing for an empty canvas', async () => {
    const result = setup();

    await act(() => result.current.saveBeforeReset());

    expect(getLatestGraphSnapshot()).toBeNull();
  });
});
