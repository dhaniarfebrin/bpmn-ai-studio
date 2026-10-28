import { describe, expect, it } from 'vitest';
import { semanticMismatches } from './applyVerify';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph, type RichGraphElement, type RichGraphFlow } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

const NOW = '2026-01-01T00:00:00.000Z';

function graph(over: Partial<RichGraph>): RichGraph {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Process', kind: 'collaboration' },
    elements: [],
    flows: [],
    ...over,
  });
}

const flowElements: RichGraphElement[] = [
  { id: 'S', type: 'bpmn:StartEvent', name: 'Begin' },
  { id: 'T', type: 'bpmn:Task', name: 'Work' },
  { id: 'E', type: 'bpmn:EndEvent', name: 'Done' },
];
const sequence: RichGraphFlow[] = [
  { id: 'F1', from: 'S', to: 'T', kind: 'sequence' },
  { id: 'F2', from: 'T', to: 'E', kind: 'sequence' },
];

async function roundTrip(input: RichGraph) {
  const normalized = normalizeRichGraph(input).graph;
  const xml = graphToXml(richGraphToRenderGraph(normalized));
  return { normalized, xml, imported: (await importBpmnXml(xml, 'canvas.bpmn')).graph };
}

describe('pools without lanes', () => {
  it('a lone pool with no lanes keeps its name and its elements', async () => {
    const { normalized, xml, imported } = await roundTrip(
      graph({ pools: [{ id: 'Pool_A', name: 'Acme' }], elements: flowElements, flows: sequence }),
    );
    expect(imported.pools?.map((pool) => pool.name)).toEqual(['Acme']);
    expect(imported.elements.map((el) => el.name).sort()).toEqual(['Begin', 'Done', 'Work']);
    expect(imported.flows).toHaveLength(2);
    // The canvas hands every element a lane; the stored graph must say the same.
    expect(await semanticMismatches(xml, normalized)).toEqual([]);
  });

  it('a lane-less pool next to a laned pool keeps both names and their order', async () => {
    const { imported } = await roundTrip(
      graph({
        pools: [
          { id: 'Pool_A', name: 'Acme' },
          { id: 'Pool_C', name: 'Customer' },
        ],
        lanes: [{ id: 'Lane_A', name: 'Ops', order: 0, poolId: 'Pool_A' }],
        elements: flowElements.map((el) => ({ ...el, laneId: 'Lane_A' })),
        flows: [...sequence, { id: 'M1', from: 'T', to: 'Pool_C', kind: 'message' }],
      }),
    );
    expect(imported.pools?.map((pool) => pool.name)).toEqual(['Acme', 'Customer']);
    expect(imported.flows.filter((flow) => flow.kind === 'message')).toHaveLength(1);
  });

  it('normalize gives a lone lane-less pool one unnamed lane, its elements join it, and it is idempotent', () => {
    const once = normalizeRichGraph(
      graph({ pools: [{ id: 'Pool_A', name: 'Acme' }], elements: [flowElements[1]] }),
    ).graph;
    expect(once.lanes).toEqual([{ id: 'Lane_Pool_A', name: '', order: 0, poolId: 'Pool_A' }]);
    expect(once.elements[0].laneId).toBe('Lane_Pool_A');
    expect(normalizeRichGraph(once).graph).toEqual(once);
  });

  it('several pools and no lanes stay as they are: elements cannot be tied to a pool', () => {
    const { graph: normalized } = normalizeRichGraph(
      graph({
        pools: [
          { id: 'Pool_A', name: 'Acme' },
          { id: 'Pool_C', name: 'Customer' },
        ],
        elements: [flowElements[1]],
      }),
    );
    expect(normalized.lanes).toBeUndefined();
  });

  it('a lane-less pool next to a laned pool stays a black box', () => {
    const { graph: normalized } = normalizeRichGraph(
      graph({
        pools: [
          { id: 'Pool_A', name: 'Acme' },
          { id: 'Pool_C', name: 'Customer' },
        ],
        lanes: [{ id: 'Lane_A', name: 'Ops', order: 0, poolId: 'Pool_A' }],
      }),
    );
    expect(normalized.lanes?.map((lane) => lane.id)).toEqual(['Lane_A']);
  });

  it('the synthetic lane id never collides with an existing id', () => {
    const input = graph({
      pools: [{ id: 'Pool_A', name: 'Acme' }],
      elements: [{ id: 'Lane_Pool_A', type: 'bpmn:Task', name: 'Clash' }],
    });
    const { graph: normalized } = normalizeRichGraph(input);
    expect(normalized.lanes).toHaveLength(1);
    expect(normalized.lanes?.[0].id).not.toBe('Lane_Pool_A');
    expect(normalized.elements[0].laneId).toBe(normalized.lanes?.[0].id);
  });
});
