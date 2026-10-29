import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyGraphOps } from './applyGraphOps';
import { recordDiagnostic } from './diagnostics';
import { diffGraphs, type GraphOp } from './graphDiff';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));

const NOW = '2026-01-01T00:00:00.000Z';

function graph(flows: RichGraph['flows'], without: string[] = []): RichGraph {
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
    ].filter((element) => !without.includes(element.id)),
    flows,
  });
}

const flow = (id: string, from: string, to: string) => ({ id, from, to, kind: 'sequence' as const });
const before = graph([flow('f1', 'S', 'A'), flow('f2', 'A', 'B'), flow('f3', 'B', 'E'), flow('f4', 'C', 'E')]);

type Conn = { id: string; waypoints: unknown[]; source: Shape; target: Shape; businessObject: { $type: string; id: string } };
type Shape = { id: string; x: number; y: number; width: number; height: number; businessObject: object };

// A canvas that behaves like bpmn-js where it matters here: removing a shape removes the
// connections attached to it, and reconnect moves a connection's ends.
function setup() {
  const calls: string[] = [];
  const shapes = new Map<string, Shape>(
    ['S', 'A', 'B', 'C', 'E'].map((id) => [id, { id, x: 0, y: 0, width: 100, height: 80, businessObject: {} }]),
  );
  const conns = new Map<string, Conn>();
  const connect = (id: string, from: string, to: string) =>
    conns.set(id, {
      id,
      waypoints: [],
      source: shapes.get(from) as Shape,
      target: shapes.get(to) as Shape,
      businessObject: { $type: 'bpmn:SequenceFlow', id },
    });
  for (const item of before.flows) connect(item.id, item.from, item.to);

  const get = (id: string) => shapes.get(id) ?? conns.get(id);
  const services: Record<string, unknown> = {
    elementRegistry: { get, getAll: () => [...shapes.values(), ...conns.values()] },
    canvas: { getRootElement: () => ({}) },
    modeling: {
      removeElements: (removed: Array<{ id: string } | undefined>) => {
        for (const el of removed) {
          if (!el) continue;
          calls.push(`remove ${el.id}`);
          shapes.delete(el.id);
          conns.delete(el.id);
          for (const conn of [...conns.values()]) {
            if (conn.source.id === el.id || conn.target.id === el.id) conns.delete(conn.id);
          }
        }
      },
      reconnect: (conn: Conn, source: Shape, target: Shape) => {
        calls.push(`reconnect ${conn.id}`);
        conn.source = source;
        conn.target = target;
      },
      connect: (source: Shape, target: Shape, attrs: { businessObject: { id: string } }) => {
        calls.push(`connect ${attrs.businessObject.id}`);
        connect(attrs.businessObject.id, source.id, target.id);
      },
      updateProperties: () => undefined,
      updateModdleProperties: () => undefined,
      layoutConnection: () => undefined,
    },
    elementFactory: { createShape: () => undefined },
    bpmnFactory: { create: (type: string, attrs?: { id?: string }) => ({ $type: type, ...attrs }) },
    moddleCopy: { copyElement: () => undefined },
    bpmnReplace: { replaceElement: () => undefined },
    commandStack: { clear: () => undefined },
  };
  // What the canvas holds now, in the terms of the graph.
  const state = () => ({
    elements: [...shapes.keys()].sort(),
    flows: [...conns.values()].map((c) => `${c.id}:${c.source.id}>${c.target.id}`).sort(),
  });
  return { calls, state, modeler: { get: (name: string) => services[name] } };
}

const expected = (next: RichGraph) => ({
  elements: next.elements.map((element) => element.id).sort(),
  flows: next.flows.map((item) => `${item.id}:${item.from}>${item.to}`).sort(),
});

async function apply(next: RichGraph, modeler: { get: (name: string) => unknown }, ops?: GraphOp[]) {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(next).graph));
  const list = ops ?? diffGraphs(before, next).ops;
  return { ops: list, applied: await applyGraphOps(modeler, before, next, list, xml) };
}

describe('delete a step and reconnect around it', () => {
  beforeEach(() => vi.mocked(recordDiagnostic).mockClear());

  it('replays the incoming flow retargeted past the removed step', async () => {
    const { calls, state, modeler } = setup();
    // "Delete B and join A to E" where f2 carries on to E and f3 goes away.
    const next = graph([flow('f1', 'S', 'A'), flow('f2', 'A', 'E'), flow('f4', 'C', 'E')], ['B']);

    const { ops, applied } = await apply(next, modeler);

    expect(ops.map((op) => op.kind)).toEqual(['remove-flow', 'remove-element', 'update-flow']);
    expect(applied).toBe(true);
    expect(state()).toEqual(expected(next));
    expect(calls.indexOf('reconnect f2')).toBeLessThan(calls.indexOf('remove B'));
  });

  it('replays the outgoing flow retargeted past the removed step', async () => {
    const { calls, state, modeler } = setup();
    // The flow that left B now leaves A; the one that entered B goes away.
    const next = graph([flow('f1', 'S', 'A'), flow('f3', 'A', 'E'), flow('f4', 'C', 'E')], ['B']);

    const { ops, applied } = await apply(next, modeler);

    expect(ops.map((op) => op.kind)).toEqual(['remove-flow', 'remove-element', 'update-flow']);
    expect(applied).toBe(true);
    expect(state()).toEqual(expected(next));
    expect(calls.indexOf('reconnect f3')).toBeLessThan(calls.indexOf('remove B'));
  });

  it('still replays a new flow that joins the neighbours', async () => {
    const { state, modeler } = setup();
    const next = graph([flow('f1', 'S', 'A'), flow('f9', 'A', 'E'), flow('f4', 'C', 'E')], ['B']);

    const { applied } = await apply(next, modeler);

    expect(applied).toBe(true);
    expect(state()).toEqual(expected(next));
  });

  it('keeps the order of an edit that needs no reordering', async () => {
    const { calls, modeler } = setup();
    const next = graph([flow('f1', 'S', 'A'), flow('f2', 'A', 'C'), flow('f3', 'B', 'E'), flow('f4', 'C', 'E')]);

    const { applied } = await apply(next, modeler);

    expect(applied).toBe(true);
    expect(calls).toEqual(['reconnect f2']);
  });

  // The kept flow would still end at the removed step, so bpmn-js drops it with the step.
  it('rejects a retarget that leaves one end on the removed step, before touching the canvas', async () => {
    const { calls, modeler } = setup();
    const next = graph([flow('f1', 'S', 'A'), flow('f3', 'A', 'C'), flow('f4', 'C', 'E')], ['B']);

    const { applied } = await apply(next, modeler, [
      { kind: 'remove-flow', id: 'f2' },
      { kind: 'remove-element', id: 'B' },
      { kind: 'update-flow', id: 'f3', patch: { to: 'C' } },
    ]);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f3: connection removed with its endpoint B',
    );
    expect(calls).toEqual([]);
  });

  it('rejects a reconnect to a step that the same edit removes, before touching the canvas', async () => {
    const { calls, modeler } = setup();
    const next = graph([flow('f1', 'S', 'A'), flow('f3', 'A', 'E')], ['B', 'C']);

    const { applied } = await apply(next, modeler, [
      { kind: 'remove-element', id: 'B' },
      { kind: 'remove-element', id: 'C' },
      { kind: 'update-flow', id: 'f3', patch: { from: 'C' } },
    ]);

    expect(applied).toBe(false);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      'update-flow f3: endpoint C missing',
    );
    expect(calls).toEqual([]);
  });
});
