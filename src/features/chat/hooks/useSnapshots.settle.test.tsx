import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import { field, form } from '@/lib/forms/testUtils';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useSnapshots } from './useSnapshots';

vi.mock('@/features/bpmn/canvasSync', () => ({
  fitCanvas: vi.fn(),
  readXml: vi.fn(async () => '<restored/>'),
  renderToModeler: vi.fn(),
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

const stamp = '2026-01-01T00:00:00.000Z';

// Saved by an older build: the task kept the id a message also has; the canvas drew it as pack_order_2.
const raw: RichGraph = {
  version: 1,
  description: 'Orders',
  meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Orders', kind: 'process' },
  lanes: [{ id: 'L1', name: 'Staff', order: 0 }],
  messages: [{ id: 'pack_order', name: 'Order' }],
  elements: [{ id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack order', laneId: 'L1' }],
  flows: [],
};

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('restoring a restore point saved with a raw graph', () => {
  it('stores and commits the graph the canvas shows, and moves the form of the renamed task', async () => {
    saveForm(form([field('boxes')], 'pack_order'), 'Pack order');
    const noop = () => {};
    const setRichGraph = vi.fn();
    const applied = {
      graph: () => raw,
      xml: () => '<current/>',
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    };
    const { result } = renderHook(() =>
      useSnapshots({
        getModeler: () => ({ importXML: vi.fn(async () => undefined) }) as unknown as BpmnModeler,
        applied,
        setRichGraph,
        requestConfirmation: async () => true,
        updateMessages: noop,
        notifyCompletion: noop,
        setRenderError: noop,
      }),
    );
    result.current.saveSnapshot('<before/>', raw, 'edit');

    await act(() => result.current.restorePrevious());

    expect(setRichGraph.mock.calls[0][0].elements.map((e: { id: string }) => e.id)).toEqual(['pack_order_2']);
    expect(applied.commitApplied.mock.calls[0][0].elements[0].id).toBe('pack_order_2');
    expect(Object.keys(loadForms().forms)).toEqual(['pack_order_2']);
  });
});
