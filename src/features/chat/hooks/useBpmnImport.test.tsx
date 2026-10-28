import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml } from '@/features/bpmn/canvasSync';
import { isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { graphToXml } from '@/lib/graphToXml';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import type { RichGraph } from '@/lib/richGraphSchema';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { useBpmnImport } from './useBpmnImport';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(), renderToModeler: vi.fn() }));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

afterEach(cleanup);

function graph(extra: RichGraph['elements'] = []): RichGraph {
  return {
    version: 1,
    description: 'Order',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: 'order',
      editHistory: [],
    },
    process: { id: 'process_1', name: 'Order', kind: 'process' },
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ...extra,
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

describe('useBpmnImport replaceDiagram', () => {
  it('hands the layout back to the app: a replaced diagram is no longer arranged by hand', async () => {
    localStorage.clear();
    markArrangedByHand();
    vi.mocked(readXml).mockResolvedValue('<xml/>');
    const noop = () => {};
    const { result } = renderHook(() =>
      useBpmnImport({
        getModeler: () => ({}) as BpmnModeler,
        setBpmnImporter: noop,
        applied: {
          graph: () => null,
          xml: () => null,
          commitApplied: vi.fn(),
          commitGraph: vi.fn(),
          commitXml: vi.fn(),
        },
        saveSnapshot: noop,
        clearRedo: noop,
        setRichGraph: noop,
        requestConfirmation: async () => true,
        updateMessages: noop,
        notifyCompletion: noop,
        setError: noop,
        setRenderError: noop,
        setLastFailedInput: noop,
        setCompletion: noop,
      }),
    );
    expect(isArrangedByHand()).toBe(true);

    await result.current.replaceDiagram(graph(), 'Before template');

    expect(isArrangedByHand()).toBe(false);
  });

  it('snapshots the manual canvas edits together with a matching graph', async () => {
    const previous = graph();
    // The user drew a task by hand: it exists only in the live canvas XML.
    const liveXml = graphToXml(
      richGraphToRenderGraph(
        normalizeRichGraph(graph([{ id: 'manual', type: 'bpmn:Task', name: 'Manual task' }])).graph,
      ),
    );
    vi.mocked(readXml).mockResolvedValue(liveXml);
    const saveSnapshot = vi.fn();
    const applied = {
      graph: () => previous,
      xml: () => '<applied/>',
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    };
    const noop = () => {};
    const { result } = renderHook(() =>
      useBpmnImport({
        getModeler: () => ({}) as BpmnModeler,
        setBpmnImporter: noop,
        applied,
        saveSnapshot,
        clearRedo: noop,
        setRichGraph: noop,
        requestConfirmation: async () => true,
        updateMessages: noop,
        notifyCompletion: noop,
        setError: noop,
        setRenderError: noop,
        setLastFailedInput: noop,
        setCompletion: noop,
      }),
    );

    await result.current.replaceDiagram(graph(), 'Before import');

    expect(saveSnapshot).toHaveBeenCalledOnce();
    const [xml, snapshotGraph, label] = saveSnapshot.mock.calls[0];
    expect(xml).toBe(liveXml);
    expect(label).toBe('Before import');
    expect(snapshotGraph.elements.map((e: { id: string }) => e.id)).toContain('manual');
    expect(snapshotGraph.meta).toEqual(previous.meta);
  });
});
