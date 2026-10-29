import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyGraphOps } from './applyGraphOps';
import { recordDiagnostic } from './diagnostics';
import { diffGraphs } from './graphDiff';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));

const NOW = '2026-01-01T00:00:00.000Z';

function graph(flows: RichGraph['flows']): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Process', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Begin' },
      { id: 'A', type: 'bpmn:Task', name: 'A' },
      { id: 'B', type: 'bpmn:Task', name: 'B' },
      { id: 'C', type: 'bpmn:Task', name: 'C' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'Done' },
    ],
    flows,
  });
}

const before = graph([
  { id: 'f1', from: 'S', to: 'A', kind: 'sequence' },
  { id: 'f2', from: 'A', to: 'B', kind: 'sequence' },
  { id: 'f3', from: 'B', to: 'E', kind: 'sequence' },
  { id: 'f4', from: 'C', to: 'E', kind: 'sequence' },
]);

// A live canvas of the `before` graph, with every service a mutation can reach recorded.
function setup(flowType = 'bpmn:SequenceFlow') {
  const calls: Array<[string, unknown[]]> = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, args]);
  };
  const shape = (id: string) => ({ id, x: 0, y: 0, width: 100, height: 80, businessObject: {} });
  const shapes = new Map(['S', 'A', 'B', 'C', 'E'].map((id) => [id, shape(id)]));
  const f2 = {
    id: 'f2',
    waypoints: [],
    source: shapes.get('A'),
    target: shapes.get('B'),
    businessObject: { $type: flowType },
  };
  const f3 = {
    id: 'f3',
    waypoints: [],
    source: shapes.get('B'),
    target: shapes.get('E'),
    businessObject: { $type: 'bpmn:SequenceFlow' },
  };
  const live = new Map<string, unknown>([...shapes, ['f2', f2], ['f3', f3]]);
  const services: Record<string, unknown> = {
    elementRegistry: {
      get: (id: string) => live.get(id),
      getAll: () => [...live.values()],
    },
    canvas: { getRootElement: () => ({}) },
    modeling: {
      // Like bpmn-js: removing a shape removes the connections attached to it.
      removeElements: (removed: Array<{ id: string } | undefined>) => {
        calls.push(['removeElements', [removed]]);
        for (const el of removed) {
          if (!el) continue;
          live.delete(el.id);
          for (const flow of [f2, f3]) {
            if (flow.source?.id === el.id || flow.target?.id === el.id) live.delete(flow.id);
          }
        }
      },
      reconnect: record('reconnect'),
      updateProperties: record('updateProperties'),
      updateModdleProperties: record('updateModdleProperties'),
      layoutConnection: record('layoutConnection'),
    },
    elementFactory: { createShape: record('createShape') },
    bpmnFactory: { create: record('create') },
    moddleCopy: { copyElement: record('copyElement') },
    bpmnReplace: { replaceElement: record('replaceElement') },
    commandStack: { clear: record('clear') },
  };
  return { calls, shapes, f2, modeler: { get: (name: string) => services[name] } };
}

async function apply(next: RichGraph, modeler: { get: (name: string) => unknown }) {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(next).graph));
  const { ops } = diffGraphs(before, next);
  return { ops, applied: await applyGraphOps(modeler, before, next, ops, xml) };
}

describe('update-flow retarget', () => {
  beforeEach(() => vi.mocked(recordDiagnostic).mockClear());

  it('reconnects the end of an existing flow', async () => {
    const { calls, shapes, f2, modeler } = setup();
    const next = graph(before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'C' } : flow)));

    const { ops, applied } = await apply(next, modeler);

    expect(ops).toEqual([{ kind: 'update-flow', id: 'f2', patch: { to: 'C' } }]);
    expect(applied).toBe(true);
    const reconnect = calls.filter(([name]) => name === 'reconnect');
    expect(reconnect).toHaveLength(1);
    expect(reconnect[0][1].slice(0, 3)).toEqual([f2, shapes.get('A'), shapes.get('C')]);
  });

  it('reconnects the start and the end together', async () => {
    const { calls, shapes, f2, modeler } = setup();
    const next = graph(before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, from: 'S', to: 'C' } : flow)));

    const { applied } = await apply(next, modeler);

    expect(applied).toBe(true);
    const reconnect = calls.find(([name]) => name === 'reconnect');
    expect(reconnect?.[1].slice(0, 3)).toEqual([f2, shapes.get('S'), shapes.get('C')]);
  });

  it('still applies a label with the new endpoint', async () => {
    const { calls, modeler } = setup();
    const next = graph(
      before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'C', label: 'Yes' } : flow)),
    );

    const { applied } = await apply(next, modeler);

    expect(applied).toBe(true);
    expect(calls.map(([name]) => name)).toContain('updateProperties');
  });

  it('rejects an endpoint that is not on the canvas, before touching it', async () => {
    const { calls, modeler } = setup();
    const next = graph(before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'Missing' } : flow)));
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph(before.flows)).graph));

    const applied = await applyGraphOps(modeler, before, next, [
      { kind: 'update-flow', id: 'f2', patch: { to: 'Missing' } },
    ], xml);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f2: endpoint Missing missing',
    );
    expect(calls).toEqual([]);
  });

  it('does not reconnect a flow of another kind than sequence or message', async () => {
    const { calls, modeler } = setup('bpmn:Association');
    const next = graph(before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'C' } : flow)));

    const { applied } = await apply(next, modeler);

    expect(applied).toBe(false);
    expect(calls).toEqual([]);
  });

  it('still rejects a change of kind', async () => {
    const { calls, modeler } = setup();
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(before).graph));

    const applied = await applyGraphOps(modeler, before, before, [
      { kind: 'update-flow', id: 'f2', patch: { kind: 'message' } },
    ], xml);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f2: unsupported patch',
    );
    expect(calls).toEqual([]);
  });

  // "Delete B and join A to E": the flow that left B is retargeted, but B's removal drops it.
  it('rejects a reconnect of a flow that an earlier op removes with its endpoint, before touching the canvas', async () => {
    const { calls, modeler } = setup();
    const next = graph([
      { id: 'f1', from: 'S', to: 'A', kind: 'sequence' },
      { id: 'f3', from: 'A', to: 'E', kind: 'sequence' },
      { id: 'f4', from: 'C', to: 'E', kind: 'sequence' },
    ]);
    next.elements = next.elements.filter((element) => element.id !== 'B');
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(next).graph));
    const { ops } = diffGraphs(before, next);

    expect(ops.map((op) => op.kind)).toEqual(['remove-flow', 'remove-element', 'update-flow']);
    const applied = await applyGraphOps(modeler, before, next, ops, xml);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f3: connection removed with its endpoint B',
    );
    expect(calls).toEqual([]);
  });

  it('rejects a reconnect to an element that an earlier op removes', async () => {
    const { calls, modeler } = setup();
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(before).graph));

    const applied = await applyGraphOps(modeler, before, before, [
      { kind: 'remove-element', id: 'C' },
      { kind: 'update-flow', id: 'f2', patch: { to: 'C' } },
    ], xml);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f2: endpoint C missing',
    );
    expect(calls).toEqual([]);
  });

  it('still applies a reconnect that comes before the removal of the old endpoint', async () => {
    const { modeler } = setup();
    const next = graph(before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'C' } : flow)));
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(next).graph));

    const applied = await applyGraphOps(modeler, before, next, [
      { kind: 'update-flow', id: 'f2', patch: { to: 'C' } },
    ], xml);

    expect(applied).toBe(true);
  });
});
