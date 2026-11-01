import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { GraphPatcher } from '@/features/bpmn/BpmnModelerContext';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import { useGraphPatch } from './useGraphPatch';

vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: vi.fn() }));

const graph = (name = 'Check'): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'B', type: 'bpmn:BusinessRuleTask', name },
  ],
  flows: [{ id: 'f1', from: 'S', to: 'B', kind: 'sequence' }],
});

beforeEach(() => {
  useAppStore.setState({ richGraph: null, assistantBusy: false });
});
afterEach(cleanup);

function setup(stored: RichGraph | null, { reconciled, selected = [] }: { reconciled?: RichGraph; selected?: string[] } = {}) {
  useAppStore.setState({ richGraph: stored });
  vi.mocked(reconcileCanvas).mockResolvedValue(reconciled ?? stored);
  const select = vi.fn();
  const shapes = new Map([['B', { id: 'B' }]]);
  const modeler = {
    get: (name: string) =>
      name === 'selection'
        ? { get: () => selected.map((id) => ({ id })), select }
        : { get: (id: string) => shapes.get(id) },
  } as unknown as BpmnModeler;
  const replaceDiagram = vi.fn(async () => {});
  let patcher: GraphPatcher | null = null;
  const unregistered = vi.fn();
  const view = renderHook(() =>
    useGraphPatch({
      getModeler: () => modeler,
      setGraphPatcher: (p) => {
        patcher = p;
        if (p === null) unregistered();
      },
      applied: { graph: () => stored, xml: () => '<xml/>', commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() },
      replaceDiagram,
    }),
  );
  return { patch: (...args: Parameters<GraphPatcher>) => act(() => patcher!(...args)), replaceDiagram, select, view, unregistered };
}

const rename = (g: RichGraph): RichGraph => ({ ...g, elements: g.elements.map((e) => (e.id === 'B' ? { ...e, name: 'Renamed' } : e)) });

describe('graph patch action', () => {
  it('renders the patched graph again with the shapes where they are, and leaves a restore point with the label', async () => {
    const { patch, replaceDiagram } = setup(graph());
    expect(await patch(rename, 'Before it')).toEqual({ ok: true, changed: true });
    const [next, label, built, options] = replaceDiagram.mock.calls[0] as unknown as [RichGraph, string, unknown, object];
    expect(next.elements.find((e) => e.id === 'B')?.name).toBe('Renamed');
    expect(label).toBe('Before it');
    expect(built).toBeUndefined();
    expect(options).toEqual({ keepPositions: true });
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('patches the graph the canvas was reconciled into, so manual edits are not lost', async () => {
    const live = graph('Drawn by hand');
    const { patch, replaceDiagram } = setup(graph(), { reconciled: live });
    const seen = vi.fn((g: RichGraph) => g);
    await patch(seen, 'x');
    expect(seen).toHaveBeenCalledWith(live);
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('renders nothing when the patch changes nothing', async () => {
    const { patch, replaceDiagram } = setup(graph());
    expect(await patch((g) => g, 'x')).toEqual({ ok: true, changed: false });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('selects again what was selected, since a render drops the selection', async () => {
    const { patch, select } = setup(graph(), { selected: ['B'] });
    await patch(rename, 'x');
    expect(select).toHaveBeenCalledWith([{ id: 'B' }]);
  });

  it('says why it did nothing: no diagram, the assistant is busy', async () => {
    const none = setup(null);
    expect(await none.patch(rename, 'x')).toEqual({ ok: false, reason: 'no-diagram' });
    expect(none.replaceDiagram).not.toHaveBeenCalled();
    cleanup();
    const busy = setup(graph());
    useAppStore.setState({ assistantBusy: true });
    expect(await busy.patch(rename, 'x')).toEqual({ ok: false, reason: 'busy' });
    expect(busy.replaceDiagram).not.toHaveBeenCalled();
    // Somebody else's busy flag stays as it was.
    expect(useAppStore.getState().assistantBusy).toBe(true);
  });

  it('reports a render failure and clears the busy flag', async () => {
    const { patch, replaceDiagram } = setup(graph());
    replaceDiagram.mockRejectedValueOnce(new Error('boom'));
    expect(await patch(rename, 'x')).toEqual({ ok: false, reason: 'failed' });
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });

  it('unregisters when the chat goes away', () => {
    const { view, unregistered } = setup(graph());
    view.unmount();
    expect(unregistered).toHaveBeenCalled();
  });
});
