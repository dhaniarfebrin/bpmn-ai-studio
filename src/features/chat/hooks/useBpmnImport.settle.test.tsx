import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { loadForms, saveForm } from '@/lib/forms/formStorage';
import { field, form } from '@/lib/forms/testUtils';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useBpmnImport } from './useBpmnImport';

// These fakes have no element registry; the empty-canvas restore point has its own tests.
vi.mock('@/features/bpmn/canvasHasDrawing', () => ({ canvasHasDrawing: () => true }));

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
  it('stores and commits the repaired ids, draws from the graph as it came, and moves the form of the renamed task', async () => {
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
    // The render repairs it (and reports it); the stored graph is what it draws.
    expect(ids(vi.mocked(renderToModeler).mock.calls[0][1])).toEqual(['pack_order']);
    expect(ids(commitGraph.mock.calls[0][0])).toEqual(['pack_order_2']);
    expect(ids(setRichGraph.mock.calls[0][0])).toEqual(['pack_order_2']);
    expect(Object.keys(loadForms().forms)).toEqual(['pack_order_2']);
  });

  it('renders the graph as it came, so the render still reports what it repairs, and stores the repaired one', async () => {
    vi.mocked(readXml).mockResolvedValue('<xml/>');
    const noop = () => {};
    const setRichGraph = vi.fn();
    const { result } = renderHook(() =>
      useBpmnImport({
        getModeler: () => ({}) as BpmnModeler,
        setBpmnImporter: noop,
        applied: { graph: () => null, xml: () => null, commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() },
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
    // A send task that points at a signal: the repair removes the link and the import banner says so.
    const wrongKind: RichGraph = {
      ...colliding,
      messages: undefined,
      signals: [{ id: 'sig', name: 'Sig' }],
      elements: [{ id: 'notify', type: 'bpmn:SendTask', name: 'Notify', laneId: 'L1', ref: 'sig' }],
    };

    await result.current.replaceDiagram(wrongKind, 'Before import');

    // buildDiagramXml repairs and reports it; a graph repaired beforehand would report nothing.
    expect(vi.mocked(renderToModeler).mock.calls[0][1].elements[0].ref).toBe('sig');
    expect(setRichGraph.mock.calls[0][0].elements[0].ref).toBeUndefined();
  });
});
