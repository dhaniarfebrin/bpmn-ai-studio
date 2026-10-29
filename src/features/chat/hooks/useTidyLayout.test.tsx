import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import { buildDiagramXml, readXml } from '@/features/bpmn/canvasSync';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useTidyLayout } from './useTidyLayout';

vi.mock('@/features/bpmn/canvasSync', () => ({
  readXml: vi.fn(async () => '<live/>'),
  buildDiagramXml: vi.fn(async () => ({ baseXml: '<base/>', xml: '<laid-out/>', laidOut: true, warnings: [] })),
}));

// A canvas the importer can read: the stored graph plus a manual task.
const READABLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs">
  <bpmn:process id="process_1" name="Order" isExecutable="false">
    <bpmn:startEvent id="start" name="Start" />
    <bpmn:task id="manual" name="Manual task" />
    <bpmn:endEvent id="end" name="End" />
    <bpmn:sequenceFlow id="flow_1" sourceRef="start" targetRef="manual" />
    <bpmn:sequenceFlow id="flow_2" sourceRef="manual" targetRef="end" />
  </bpmn:process>
</bpmn:definitions>`;

function graph(): RichGraph {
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
    ],
    flows: [{ id: 'flow_1', from: 'start', to: 'end', kind: 'sequence' }],
  };
}

function setup() {
  const deps = {
    getModeler: vi.fn(() => ({}) as BpmnModeler),
    setLayoutTidier: vi.fn(),
    // Nothing differs on the canvas, so the stored graph is what gets tidied.
    applied: {
      graph: () => null,
      xml: (): string | null => null,
      commitApplied: vi.fn(),
      commitGraph: vi.fn(),
      commitXml: vi.fn(),
    },
    requestConfirmation: vi.fn(async () => true),
    replaceDiagram: vi.fn(async () => undefined),
    updateMessages: vi.fn(),
    notifyCompletion: vi.fn(),
    setRenderError: vi.fn(),
  };
  const hook = renderHook(() => useTidyLayout(deps));
  const tidy = () => deps.setLayoutTidier.mock.calls.at(-1)?.[0] as () => Promise<void>;
  return { deps, hook, tidy };
}

beforeEach(() => {
  useAppStore.setState({ locale: 'en', richGraph: graph(), assistantBusy: false });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ richGraph: null, assistantBusy: false });
});

describe('useTidyLayout', () => {
  it('registers the tidier with the canvas and withdraws it on unmount', () => {
    const { deps, hook } = setup();
    expect(deps.setLayoutTidier).toHaveBeenLastCalledWith(expect.any(Function));
    hook.unmount();
    expect(deps.setLayoutTidier).toHaveBeenLastCalledWith(null);
  });

  it('keeps the arrangement when auto-layout falls back to the simple grid', async () => {
    vi.mocked(buildDiagramXml).mockResolvedValueOnce({ baseXml: '<base/>', xml: '<base/>', laidOut: false, warnings: [] });
    const { deps, tidy } = setup();

    await tidy()();

    expect(deps.replaceDiagram).not.toHaveBeenCalled();
    expect(deps.setRenderError).toHaveBeenCalledWith(
      'Tidy layout could not lay this diagram out, so your arrangement is unchanged.',
    );
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('re-renders the stored graph through the replace path, so it is snapshotted and not a manual draft', async () => {
    const { deps, tidy } = setup();

    await tidy()();

    expect(deps.replaceDiagram).toHaveBeenCalledOnce();
    const [tidied, label] = deps.replaceDiagram.mock.calls[0] as unknown as [RichGraph, string];
    expect(tidied).toBe(useAppStore.getState().richGraph);
    expect(label).toBe('Before tidying the layout');
    const [{ role, display }] = deps.updateMessages.mock.calls[0][0]([]);
    expect([role, display]).toEqual(['assistant', 'Tidied the layout. The process itself is unchanged.']);
    expect(deps.notifyCompletion).toHaveBeenCalledWith({ kind: 'diagram-updated', title: 'Layout tidied' });
  });

  it('does nothing without a diagram or while the assistant is busy', async () => {
    const { deps, tidy } = setup();
    useAppStore.setState({ richGraph: null });
    await tidy()();
    useAppStore.setState({ richGraph: graph(), assistantBusy: true });
    await tidy()();

    expect(deps.replaceDiagram).not.toHaveBeenCalled();
    expect(deps.updateMessages).not.toHaveBeenCalled();
  });

  it('locks the assistant for the whole tidy and frees it afterwards', async () => {
    const { deps, tidy } = setup();
    let busyDuring: boolean | undefined;
    deps.replaceDiagram.mockImplementationOnce(async () => {
      busyDuring = useAppStore.getState().assistantBusy;
    });

    await tidy()();

    expect(busyDuring).toBe(true);
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('frees the assistant when the tidy fails', async () => {
    const { deps, tidy } = setup();
    deps.replaceDiagram.mockRejectedValueOnce(new Error('layout broke'));

    await tidy()();

    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('ignores a second click while the first tidy is running', async () => {
    const { deps, tidy } = setup();
    let finish = () => {};
    deps.replaceDiagram.mockImplementationOnce(
      () => new Promise<undefined>((resolve) => (finish = () => resolve(undefined))),
    );

    const first = tidy()();
    await vi.waitFor(() => expect(deps.replaceDiagram).toHaveBeenCalled());
    await tidy()();
    finish();
    await first;

    expect(deps.replaceDiagram).toHaveBeenCalledOnce();
  });

  it('shows a render error and posts no message when the layout fails', async () => {
    const { deps, tidy } = setup();
    deps.replaceDiagram.mockRejectedValueOnce(new Error('layout broke'));

    await tidy()();

    expect(deps.setRenderError).toHaveBeenCalledWith('Failed to render diagram: layout broke');
    expect(deps.updateMessages).not.toHaveBeenCalled();
    expect(deps.notifyCompletion).not.toHaveBeenCalled();
  });

  describe('when the canvas differs from the last applied XML', () => {
    const differ = (deps: ReturnType<typeof setup>['deps'], live: string | null) => {
      deps.applied.xml = () => '<applied/>';
      vi.mocked(readXml).mockResolvedValue(live);
    };

    it('asks before re-laying out the stored graph when the canvas cannot be imported', async () => {
      const { deps, tidy } = setup();
      differ(deps, '<not-bpmn/>');

      await tidy()();

      expect(deps.requestConfirmation).toHaveBeenCalledOnce();
      expect(deps.requestConfirmation).toHaveBeenCalledWith({
        title: 'Discard manual canvas edits?',
        description:
          'Your latest canvas edits could not be read, so tidying would lay out the saved diagram without them.',
        details: ['Manual edits cannot be recovered after this point.'],
        confirmLabel: 'Discard and tidy',
        cancelLabel: 'Keep manual edits',
        destructive: true,
      });
      expect(deps.replaceDiagram).toHaveBeenCalledOnce();
      expect((deps.replaceDiagram.mock.calls[0] as unknown as [RichGraph])[0]).toBe(useAppStore.getState().richGraph);
    });

    it('asks when the canvas cannot be read at all', async () => {
      const { deps, tidy } = setup();
      differ(deps, null);

      await tidy()();

      expect(deps.requestConfirmation).toHaveBeenCalledOnce();
      expect(deps.replaceDiagram).toHaveBeenCalledOnce();
    });

    it('changes nothing, posts nothing and frees the assistant when the user keeps the canvas', async () => {
      const { deps, tidy } = setup();
      differ(deps, '<not-bpmn/>');
      deps.requestConfirmation.mockResolvedValueOnce(false);

      await tidy()();

      expect(deps.replaceDiagram).not.toHaveBeenCalled();
      expect(deps.updateMessages).not.toHaveBeenCalled();
      expect(deps.notifyCompletion).not.toHaveBeenCalled();
      expect(useAppStore.getState().assistantBusy).toBe(false);
    });

    it('does not ask when the manual edits import: they are folded into the tidied graph', async () => {
      const { deps, tidy } = setup();
      differ(deps, READABLE_XML);

      await tidy()();

      expect(deps.requestConfirmation).not.toHaveBeenCalled();
      const [tidied] = deps.replaceDiagram.mock.calls[0] as unknown as [RichGraph];
      expect(tidied.elements.map((element) => element.id)).toContain('manual');
    });

    it('does not ask when the canvas matches the last applied XML', async () => {
      const { deps, tidy } = setup();
      deps.applied.xml = () => '<live/>';

      await tidy()();

      expect(deps.requestConfirmation).not.toHaveBeenCalled();
      expect(deps.replaceDiagram).toHaveBeenCalledOnce();
    });
  });
});
