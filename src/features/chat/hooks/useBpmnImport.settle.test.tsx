import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import { field, form } from '@/lib/forms/testUtils';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useBpmnImport } from './useBpmnImport';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(), renderToModeler: vi.fn() }));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

const stamp = '2026-01-01T00:00:00.000Z';

const colliding: RichGraph = {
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

describe('useBpmnImport replaceDiagram stores what it draws', () => {
  it('renders and stores the repaired ids, and moves the form of the renamed task', async () => {
    saveForm(form([field('boxes')], 'pack_order'), 'Pack order');
    vi.mocked(readXml).mockResolvedValue('<xml/>');
    const noop = () => {};
    const setRichGraph = vi.fn();
    const commitGraph = vi.fn();
    const { result } = renderHook(() =>
      useBpmnImport({
        getModeler: () => ({}) as BpmnModeler,
        setBpmnImporter: noop,
        applied: { graph: () => null, xml: () => null, commitApplied: vi.fn(), commitGraph, commitXml: vi.fn() },
        saveSnapshot: noop,
        clearRedo: noop,
        setRichGraph,
        requestConfirmation: async () => true,
        updateMessages: noop,
        notifyCompletion: noop,
        setError: noop,
        setRenderError: noop,
        setLastFailedInput: noop,
        setCompletion: noop,
      }),
    );

    await result.current.replaceDiagram(colliding, 'Before template');

    const ids = (g: RichGraph) => g.elements.map((e) => e.id);
    expect(ids(vi.mocked(renderToModeler).mock.calls[0][1])).toEqual(['pack_order_2']);
    expect(ids(commitGraph.mock.calls[0][0])).toEqual(['pack_order_2']);
    expect(ids(setRichGraph.mock.calls[0][0])).toEqual(['pack_order_2']);
    expect(Object.keys(loadForms().forms)).toEqual(['pack_order_2']);
  });
});
