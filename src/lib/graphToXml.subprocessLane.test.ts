// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

// The subprocess sits in the second lane; its children name no lane (or another one).
const graph = RichGraph.parse({
  version: 1,
  description: 'subprocess lane',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  lanes: [
    { id: 'l1', name: 'Sales', order: 0 },
    { id: 'l2', name: 'Warehouse', order: 1 },
  ],
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Order', laneId: 'l1' },
    { id: 'sp', type: 'bpmn:SubProcess', name: 'Pack', laneId: 'l2' },
    { id: 'sp_s', type: 'bpmn:StartEvent', name: 'In', subprocessId: 'sp' },
    { id: 'sp_t', type: 'bpmn:Task', name: 'Pick', subprocessId: 'sp', laneId: 'l1' },
    { id: 'sp_e', type: 'bpmn:EndEvent', name: 'Out', subprocessId: 'sp' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'Sent', laneId: 'l1' },
  ],
  flows: [
    { id: 'f1', from: 'start', to: 'sp' },
    { id: 'f2', from: 'sp', to: 'end' },
    { id: 'c1', from: 'sp_s', to: 'sp_t' },
    { id: 'c2', from: 'sp_t', to: 'sp_e' },
  ],
});

const refsOf = (xml: string, lane: string) =>
  [...(new RegExp(`<bpmn:lane id="${lane}"[^>]*>([\\s\\S]*?)</bpmn:lane>`).exec(xml)?.[1] ?? '').matchAll(/<bpmn:flowNodeRef>([^<]+)</g)].map(
    (m) => m[1],
  );

describe('graphToXml subprocess children', () => {
  it('lists them in the lane of their subprocess, so the layout passes the lane check', async () => {
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
    expect(refsOf(xml, 'l2').sort()).toEqual(['sp', 'sp_e', 'sp_s', 'sp_t']);
    expect(refsOf(xml, 'l1').sort()).toEqual(['end', 'start']);
    const layout = await autoLayoutXml(xml);
    expect(layout.ok).toBe(true);
    if (layout.ok) expect((await validateLayoutXml(layout.xml)).issues).toEqual([]);
  });
});
