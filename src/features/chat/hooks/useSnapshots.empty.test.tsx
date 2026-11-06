import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import { emptyBpmnXML } from '@/lib/constants';
import { emptyRichGraph } from '@/lib/emptyRichGraph';
import { countGraphSnapshots, getLatestGraphSnapshot } from '@/lib/graphSnapshotStorage';
import { useSnapshots } from './useSnapshots';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<blank/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: vi.fn(async () => null) }));

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('restoring a snapshot of an empty canvas', () => {
  it('empties the canvas and drops the graph without a reset, so chat and redo stay', async () => {
    const importXML = vi.fn(async () => undefined);
    const applied = {
      graph: () => emptyRichGraph(),
      xml: () => '<template/>',
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    };
    const updateMessages = vi.fn();
    useAppStore.getState().setRichGraph(emptyRichGraph());
    const epoch = useAppStore.getState().resetEpoch;
    const { result } = renderHook(() =>
      useSnapshots({
        getModeler: () => ({ importXML }) as unknown as BpmnModeler,
        applied,
        setRichGraph: vi.fn(),
        requestConfirmation: async () => true,
        updateMessages,
        notifyCompletion: () => {},
        setRenderError: () => {},
      }),
    );
    act(() => result.current.saveSnapshot(null, null, 'Before loading the template', undefined, true));
    expect(countGraphSnapshots()).toBe(1);
    expect(getLatestGraphSnapshot()?.empty).toBe(true);

    await act(() => result.current.restorePrevious());

    expect(importXML).toHaveBeenCalledWith(emptyBpmnXML);
    expect(applied.commitApplied).toHaveBeenCalledWith(null, null);
    expect(useAppStore.getState().richGraph).toBeNull();
    expect(useAppStore.getState().resetEpoch).toBe(epoch);
    expect(updateMessages).toHaveBeenCalled();
    expect(countGraphSnapshots()).toBe(0);
  });
});
