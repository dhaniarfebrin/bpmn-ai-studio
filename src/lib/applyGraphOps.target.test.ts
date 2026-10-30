import { beforeAll, describe, expect, it, vi } from 'vitest';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { stubSvg, stubTextModule } from '@/features/bpmn/testing/svgStubs';
import { applyGraphOps } from './applyGraphOps';
import { semanticMismatches } from './applyVerify';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { moddleExtensionsFor, type ExecutionTarget } from './bpmnModdle';
import { recordDiagnostic } from './diagnostics';
import { diffGraphs } from './graphDiff';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import multiInstanceXml from './fixtures/camunda/c8/multi-instance.bpmn?raw';
import propertiesProviderXml from './fixtures/camunda/c8/properties-provider.bpmn?raw';

vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));

beforeAll(stubSvg);

async function render(graph: RichGraph): Promise<string> {
  const normalized = normalizeRichGraph(graph).graph;
  return (await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized)).xml;
}

async function canvasOf(target: ExecutionTarget, xml: string) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const modeler = new BpmnModeler({
    container,
    additionalModules: [stubTextModule],
    moddleExtensions: moddleExtensionsFor(target),
  });
  await modeler.importXML(xml);
  return modeler;
}

// The graph minus what carries engine extensions, so applying the diff back has to copy them.
function withoutExtended(graph: RichGraph): RichGraph {
  const extended = new Set(
    graph.elements.filter((element) => JSON.stringify(element.ext ?? {}).includes('zeebe:')).map((element) => element.id),
  );
  return {
    ...graph,
    elements: graph.elements.filter((element) => !extended.has(element.id)),
    flows: graph.flows.filter((flow) => !extended.has(flow.from) && !extended.has(flow.to)),
  };
}

async function incrementalEdit(target: ExecutionTarget, xml: string) {
  const next = (await importBpmnXml(xml, 'fixture.bpmn')).graph;
  const prev = withoutExtended(next);
  const { ops } = diffGraphs(prev, next);
  const modeler = await canvasOf(target, await render(prev));
  const applied = await applyGraphOps(modeler, prev, next, ops, await render(next));
  const { xml: live } = await modeler.saveXML({ format: true });
  // What a full import of the same diagram already differs by; an incremental edit must add nothing.
  const full = await canvasOf(target, await render(next));
  const { xml: fullLive } = await full.saveXML({ format: true });
  return {
    next,
    ops,
    applied,
    live: live as string,
    baseline: await semanticMismatches(fullLive as string, next),
  };
}

describe('incremental edit on a canvas built for the diagram target', () => {
  it.each([
    ['multi-instance.bpmn', multiInstanceXml, 'zeebe:loopCharacteristics'],
    ['properties-provider.bpmn', propertiesProviderXml, 'zeebe:'],
  ])('c8 %s: copies the engine extensions in place', async (_name, xml, marker) => {
    const { next, ops, applied, live, baseline } = await incrementalEdit('c8', xml);
    expect(ops.some((op) => op.kind === 'create-element')).toBe(true);
    expect(applied).toBe(true);
    expect(live).toContain(marker);
    expect(await semanticMismatches(live, next)).toEqual(baseline);
  });

  it('c8: a canvas without the extension package cannot copy them and falls back', async () => {
    vi.mocked(recordDiagnostic).mockClear();
    const { applied } = await incrementalEdit('none', multiInstanceXml);
    expect(applied).toBe(false);
    expect(vi.mocked(recordDiagnostic).mock.calls.map((call) => call[1])).toContain(
      'Incremental apply failed',
    );
  });

  it('none: plain diagram behaves as before', async () => {
    const next = (
      await importBpmnXml(
        `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="urn:t">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:startEvent id="S" name="Begin" />
    <bpmn:task id="A" name="A" />
    <bpmn:task id="B" name="B" />
    <bpmn:endEvent id="E" name="Done" />
    <bpmn:sequenceFlow id="f1" sourceRef="S" targetRef="A" />
    <bpmn:sequenceFlow id="f2" sourceRef="A" targetRef="B" />
    <bpmn:sequenceFlow id="f3" sourceRef="B" targetRef="E" />
  </bpmn:process>
</bpmn:definitions>`,
        'plain.bpmn',
      )
    ).graph;
    expect(next.target).toBeUndefined();
    const prev: RichGraph = {
      ...next,
      elements: next.elements.filter((element) => element.id !== 'B'),
      flows: [
        ...next.flows.filter((flow) => flow.from !== 'B' && flow.to !== 'B'),
        { id: 'f3', from: 'A', to: 'E', kind: 'sequence' },
      ],
    };
    const { ops } = diffGraphs(prev, next);
    const modeler = await canvasOf('none', await render(prev));
    expect(await applyGraphOps(modeler, prev, next, ops, await render(next))).toBe(true);
    const { xml: live } = await modeler.saveXML({ format: true });
    expect(await semanticMismatches(live as string, next)).toEqual([]);
  });
});
