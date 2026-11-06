import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import { graphToXml } from '@/lib/graphToXml';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import type { RichGraph } from '@/lib/richGraphSchema';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnImport } from './useBpmnImport';
import delegate from '@/lib/fixtures/camunda/c7/loan-approval-delegate.bpmn?raw';

// These fakes have no element registry; the empty-canvas restore point has its own tests.
vi.mock('@/features/bpmn/canvasHasDrawing', () => ({ canvasHasDrawing: () => true }));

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

  describe('execution target', () => {
    const noop = () => {};
    function setup(ensureModelerTarget: (target: string) => string | null) {
      const oldModeler = { id: 'old', importXML: vi.fn(async () => ({})) } as unknown as BpmnModeler;
      const newModeler = { id: 'new', importXML: vi.fn(async () => ({})) } as unknown as BpmnModeler;
      let current = oldModeler;
      const ensure = vi.fn((target: string) => {
        const previous = ensureModelerTarget(target);
        if (previous !== null) current = current === oldModeler ? newModeler : oldModeler;
        return previous;
      });
      const saveSnapshot = vi.fn();
      const { result } = renderHook(() =>
        useBpmnImport({
          getModeler: () => current,
          setBpmnImporter: noop,
          ensureModelerTarget: ensure as never,
          applied: {
            graph: () => graph(),
            xml: () => null,
            commitApplied: vi.fn(),
            commitGraph: vi.fn(),
            commitXml: vi.fn(),
          },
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
      return { result, ensure, oldModeler, newModeler, saveSnapshot };
    }

    it('renders a graph of another target into a modeler built for it', async () => {
      vi.mocked(readXml).mockResolvedValue('<live/>');
      const { result, ensure, oldModeler, newModeler, saveSnapshot } = setup(() => 'none');

      await result.current.replaceDiagram({ ...graph(), target: 'c8' }, 'Before import');

      expect(ensure).toHaveBeenCalledWith('c8');
      // The old canvas is read and reconciled before it is replaced, then the new one gets the diagram.
      expect(vi.mocked(readXml).mock.calls[0][0]).toBe(oldModeler);
      expect(vi.mocked(renderToModeler).mock.calls[0][0]).toBe(newModeler);
      expect(saveSnapshot).toHaveBeenCalledOnce();
    });

    it('asks for the plain target when the graph has none, and keeps the modeler when it matches', async () => {
      vi.mocked(readXml).mockResolvedValue('<live/>');
      const { result, ensure, oldModeler } = setup(() => null);

      await result.current.replaceDiagram(graph(), 'Before template');

      expect(ensure).toHaveBeenCalledWith('none');
      expect(vi.mocked(renderToModeler).mock.calls[0][0]).toBe(oldModeler);
    });

    it('puts the old diagram back on a modeler of its own target when the render fails', async () => {
      vi.mocked(readXml).mockResolvedValue('<live/>');
      vi.mocked(renderToModeler).mockRejectedValueOnce(new Error('boom'));
      const { result, ensure, oldModeler } = setup(() => 'none');

      await expect(
        result.current.replaceDiagram({ ...graph(), target: 'c8' }, 'Before import'),
      ).rejects.toThrow('boom');

      expect(ensure).toHaveBeenCalledTimes(2);
      expect(ensure).toHaveBeenLastCalledWith('none');
      expect(vi.mocked(oldModeler.importXML)).toHaveBeenCalledWith('<live/>');
    });
  });
});

describe('useBpmnImport importBpmn: what could not be kept', () => {
  const noop = () => {};
  // An import the importer reads but cannot write back.
  const withImport = (xml: string) =>
    xml.replace('<process ', '<import importType="http://www.w3.org/2001/XMLSchema" location="a.xsd" namespace="urn:a" />\n  <process ');

  function setup() {
    vi.mocked(readXml).mockResolvedValue('<live/>');
    useAppStore.setState({ bpmnImportWarnings: [] });
    useAppStore.getState().resetEngineLossy();
    const notify = vi.fn();
    const update = vi.fn();
    const { result } = renderHook(() =>
      useBpmnImport({
        getModeler: () => ({}) as BpmnModeler,
        setBpmnImporter: noop,
        applied: { graph: () => null, xml: () => null, commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() },
        saveSnapshot: noop,
        clearRedo: noop,
        setRichGraph: noop,
        requestConfirmation: async () => true,
        updateMessages: update,
        notifyCompletion: notify,
        setError: noop,
        setRenderError: noop,
        setLastFailedInput: noop,
        setCompletion: noop,
      }),
    );
    return { result, notify, update };
  }

  it('lists it with the other lost engine data, not as a plain skipped line, for an engine diagram', async () => {
    const { result } = setup();
    await result.current.importBpmn(withImport(delegate), 'loan.bpmn');
    const { engineLossy, bpmnImportWarnings } = useAppStore.getState();
    expect(engineLossy).toHaveLength(1);
    expect(engineLossy[0]).toContain('links to other files');
    expect(bpmnImportWarnings).toEqual([]);
  });

  it('keeps the plain skipped line for a diagram without an engine', async () => {
    const { result } = setup();
    const plain = withImport(delegate.replace(/\s+camunda:\w+="[^"]*"/g, '').replace(/xmlns:camunda="[^"]*"/, ''));
    await result.current.importBpmn(plain, 'plain.bpmn');
    const { engineLossy, bpmnImportWarnings } = useAppStore.getState();
    expect(engineLossy).toEqual([]);
    expect(bpmnImportWarnings.some((w) => w.includes('links to other files'))).toBe(true);
  });

  it('shows the chat summary in the interface language but sends English to the model', async () => {
    const { result, update } = setup();
    useAppStore.setState({ locale: 'id' });
    try {
      const plain = withImport(delegate.replace(/\s+camunda:\w+="[^"]*"/g, '').replace(/xmlns:camunda="[^"]*"/, ''));
      await result.current.importBpmn(plain, 'plain.bpmn');
      const [updater] = update.mock.calls[0] as [(prev: unknown[]) => { display: string; payload: string }[]];
      const [message] = updater([]);
      expect(message.display).toContain('diimpor');
      expect(message.display).toContain('tautan ke file lain');
      expect(message.payload).toContain('Imported plain.bpmn');
      expect(message.payload).toContain('links to other files');
      expect(message.payload).not.toMatch(/diimpor|Dilewati|tautan/);
    } finally {
      useAppStore.setState({ locale: 'en' });
    }
  });

  it('starts the list over for the diagram that replaces the old one', async () => {
    const { result } = setup();
    useAppStore.getState().addEngineLossy(['from the old diagram']);
    await result.current.replaceDiagram(graph(), 'Before template');
    expect(useAppStore.getState().engineLossy).toEqual([]);
  });
});
