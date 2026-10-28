import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { isArrangedByHand } from '@/lib/arrangedByHand';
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

describe('Undo AI change', () => {
  it('keeps the brought-back arrangement through the next edit', async () => {
    pushGraphSnapshot({ graph, xml: '<before/>', label: 'edit' });
    const noop = () => {};
    const applied = {
      graph: () => graph,
      xml: () => '<current/>',
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    };
    const { result } = renderHook(() =>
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
    expect(isArrangedByHand()).toBe(false);

    await act(() => result.current.restorePrevious());

    expect(applied.commitApplied).toHaveBeenCalledWith(graph, '<restored/>');
    expect(isArrangedByHand()).toBe(true);
  });
});
