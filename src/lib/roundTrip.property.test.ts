// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { validateGraphSemantics } from './semanticValidate';
import { graphSignature, randomRichGraph } from './testing/randomGraph';

// 150 seeds run in a few seconds; each seed cycles through the 16 option combinations.
const SEEDS = Array.from({ length: 150 }, (_, index) => index + 1);

function optionsFor(seed: number) {
  return {
    pools: (seed & 1) !== 0,
    nestedLanes: (seed & 2) !== 0,
    unicode: (seed & 4) !== 0,
    emptyNames: (seed & 8) !== 0,
    maxElements: 6 + (seed % 13),
  };
}

async function expectSameSignature(seed: number, stage: string, xml: string, graph: RichGraph) {
  const imported = await importBpmnXml(xml, 'round-trip.bpmn');
  const want = graphSignature(graph);
  const got = graphSignature(imported.graph);
  if (got !== want) {
    throw new Error(`seed ${seed}: ${stage} changed the signature\n--- input\n${want}\n--- re-imported\n${got}`);
  }
}

describe('render pipeline round trip (seeded random graphs)', () => {
  it.each(SEEDS)('seed %i keeps the graph signature and a valid layout', async (seed) => {
    const input = randomRichGraph(seed, optionsFor(seed));
    expect(randomRichGraph(seed, optionsFor(seed))).toEqual(input);

    const { graph } = normalizeRichGraph(input);
    const semanticErrors = validateGraphSemantics(graph).filter((i) => i.severity === 'error');
    expect(semanticErrors, `seed ${seed}: generator made a semantically invalid graph`).toEqual([]);

    // Layout-independent half: the fallback XML must already carry the whole graph.
    const baseXml = graphToXml(richGraphToRenderGraph(graph));
    await expectSameSignature(seed, 'graphToXml', baseXml, graph);

    const layout = await autoLayoutXml(baseXml);
    if (!layout.ok) throw new Error(`seed ${seed}: auto-layout failed: ${layout.error}`);
    const check = await validateLayoutXml(layout.xml);
    // bpmn-auto-layout (pinned alpha) has two known limits that validateLayoutXml rejects; canvasSync
    // then falls back to the base XML, which the check above already covers:
    // - it reorders pools by message-flow score (participant-order);
    // - with nested lanes it can route an edge through a gateway (edge-through-shape).
    // Anything else, or either code on a graph without that feature, is a real failure.
    const allowed = new Set<string>([
      ...(graph.flows.some((flow) => flow.kind === 'message') ? ['participant-order'] : []),
      ...((graph.lanes ?? []).some((lane) => lane.parentLaneId !== undefined) ? ['edge-through-shape'] : []),
    ]);
    const unexpected = check.issues.filter((issue) => !allowed.has(issue.code));
    expect(unexpected, `seed ${seed}: layout validation`).toEqual([]);
    if (check.ok) await expectSameSignature(seed, 'auto-layout', layout.xml, graph);
  });
});
