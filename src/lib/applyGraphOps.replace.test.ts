import { describe, expect, it } from 'vitest';
import { applyGraphOps } from './applyGraphOps';
import { parseTarget } from './applyGraphOps/target';
import { diffGraphs } from './graphDiff';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

const NOW = '2026-01-01T00:00:00.000Z';
const flow = (id: string, from: string, to: string) => ({ id, from, to, kind: 'sequence' as const });

function graph(middle: string): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Process', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Begin' },
      { id: 'A', type: 'bpmn:Task', name: 'A' },
      { id: middle, type: 'bpmn:Task', name: middle },
      { id: 'E', type: 'bpmn:EndEvent', name: 'Done' },
    ],
    flows: [flow('f1', 'S', 'A'), flow('f2', 'A', middle), flow('f3', middle, 'E')],
  });
}

type Shape = { id: string; x: number; y: number; width: number; height: number; businessObject: object };

// "Replace step B by N": the flows are reconnected, so N is created while B still stands on the canvas.
async function replaceBbyN(withBystander: boolean) {
  const before = graph('B');
  const next = graph('N');
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(next).graph));
  const target = await parseTarget(xml);
  const slot = target!.bounds.get('N')!;
  // The canvas holds the layout of the old graph: every shape where the new layout puts it, B in N's slot.
  const shapes = new Map<string, Shape>();
  const put = (id: string, box: { x: number; y: number; width: number; height: number }) =>
    shapes.set(id, { id, ...box, businessObject: {} });
  for (const id of ['S', 'A', 'E']) put(id, target!.bounds.get(id)!);
  put('B', slot);
  if (withBystander) put('X', { ...slot, y: slot.y + 40 });
  const created: Array<{ id: string; center: { x: number; y: number } }> = [];
  const registry = { get: (id: string) => shapes.get(id), getAll: () => [...shapes.values()] };
  const conn = (id: string, from: string, to: string) => ({
    id,
    waypoints: [],
    source: shapes.get(from),
    target: shapes.get(to),
    businessObject: { $type: 'bpmn:SequenceFlow', id },
  });
  const conns = new Map(before.flows.map((item) => [item.id, conn(item.id, item.from, item.to)]));
  const services: Record<string, unknown> = {
    elementRegistry: { get: (id: string) => shapes.get(id) ?? conns.get(id), getAll: registry.getAll },
    canvas: { getRootElement: () => ({}) },
    modeling: {
      removeElements: () => undefined,
      reconnect: () => undefined,
      createShape: (shape: Shape, center: { x: number; y: number }) => {
        created.push({ id: shape.id, center });
        shapes.set(shape.id, shape);
      },
      updateProperties: () => undefined,
      updateModdleProperties: () => undefined,
      layoutConnection: () => undefined,
    },
    elementFactory: {
      createShape: (attrs: { businessObject: { id: string }; width?: number; height?: number }) => ({
        id: attrs.businessObject.id,
        x: 0,
        y: 0,
        width: attrs.width ?? 100,
        height: attrs.height ?? 80,
        businessObject: attrs.businessObject,
      }),
    },
    bpmnFactory: { create: (type: string, attrs?: { id?: string }) => ({ $type: type, ...attrs }) },
    moddleCopy: { copyElement: () => undefined },
    bpmnReplace: { replaceElement: () => undefined },
    commandStack: { clear: () => undefined },
  };
  const ops = diffGraphs(before, next).ops;
  const applied = await applyGraphOps({ get: (name: string) => services[name] }, before, next, ops, xml);
  return { applied, created, slot };
}

describe('replace a step', () => {
  it('puts the new shape in the slot of the step the same edit removes', async () => {
    const { applied, created, slot } = await replaceBbyN(false);

    expect(applied).toBe(true);
    expect(created).toEqual([
      { id: 'N', center: { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 } },
    ]);
  });

  it('still moves the new shape off a shape the edit keeps', async () => {
    const { applied, created, slot } = await replaceBbyN(true);

    expect(applied).toBe(true);
    // X ends 120 px below the slot's top: three 40 px nudges clear it.
    expect(created[0].center.y).toBe(slot.y + slot.height / 2 + 120);
  });
});
