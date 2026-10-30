import { describe, expect, it } from 'vitest';
import { semanticMismatches } from './applyVerify';
import { importBpmnXml } from './bpmnImport';
import { decorate } from './bpmnDecorate';
import { extDigest, extMismatches, sameEngineData } from './extDigest';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { checkAppliedState } from './stateInvariant';
import delegate from './fixtures/camunda/c7/loan-approval-delegate.bpmn?raw';
import taskDefinition from './fixtures/camunda/c8/assignment-definition.bpmn?raw';

// What the canvas holds after a full render: the renderer plus the engine data.
async function canvasXml(graph: RichGraph): Promise<string> {
  const normalized = normalizeRichGraph(graph).graph;
  return (await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized)).xml;
}

const withElement = (graph: RichGraph, id: string, patch: object): RichGraph => ({
  ...graph,
  elements: graph.elements.map((element) => (element.id === id ? { ...element, ...patch } : element)),
});

describe('extDigest', () => {
  it('is the same for a graph and its render read back', async () => {
    for (const source of [delegate, taskDefinition]) {
      const { graph } = await importBpmnXml(source);
      const { graph: again } = await importBpmnXml(await canvasXml(graph));
      expect(extMismatches(again, graph)).toEqual([]);
      expect(sameEngineData(again, graph)).toBe(true);
    }
  });

  it('has an entry for the owners that hold data and none for the others', async () => {
    const { graph } = await importBpmnXml(delegate);
    const owners = [...extDigest(graph).keys()];
    expect(owners).toContain('element ServiceTask_1');
    expect(owners).toContain('process 1');
    expect(owners).toContain('target');
    expect(owners).not.toContain('element EndEvent_1');
  });

  it('ignores key order, empty containers and a missing ext', async () => {
    const { graph } = await importBpmnXml(delegate);
    const task = graph.elements.find((element) => element.id === 'ServiceTask_1')!;
    const reordered = withElementRewritten(graph, 'ServiceTask_1', {
      ...task.ext,
      nested: {},
      extensions: [],
      props: Object.fromEntries(Object.entries(task.ext?.props ?? {}).reverse()),
      attrs: Object.fromEntries(Object.entries(task.ext?.attrs ?? {}).reverse()),
    });
    expect(extMismatches(reordered, graph)).toEqual([]);
    const plain = withElement(graph, 'EndEvent_1', { ext: {} });
    expect(extMismatches(plain, graph)).toEqual([]);
  });

  it('ignores a property that only equals its default', async () => {
    const { graph } = await importBpmnXml(delegate);
    const task = graph.elements.find((element) => element.id === 'ServiceTask_1')!;
    const spelled = withElementRewritten(graph, 'ServiceTask_1', {
      ...task.ext,
      props: { ...task.ext?.props, 'camunda:asyncBefore': false },
    });
    expect(extMismatches(spelled, graph)).toEqual([]);
  });

  it('reads a process on its pool the same as on the process', async () => {
    const { graph } = await importBpmnXml(delegate);
    const processExt = graph.process.ext;
    expect(processExt).toBeDefined();
    const pooled: RichGraph = {
      ...graph,
      process: { ...graph.process, ext: undefined },
      pools: [{ id: 'Pool_X', name: 'Loan', processExt }],
    };
    expect(extMismatches(pooled, graph)).toEqual([]);
  });

  it('names the owner whose data changed', async () => {
    const { graph } = await importBpmnXml(delegate);
    const task = graph.elements.find((element) => element.id === 'ServiceTask_1')!;
    const changed = withElementRewritten(graph, 'ServiceTask_1', {
      ...task.ext,
      attrs: { ...task.ext?.attrs, 'camunda:topic': 'other' },
    });
    expect(extMismatches(changed, graph)).toEqual(['engine data element ServiceTask_1']);
    expect(sameEngineData(changed, graph)).toBe(false);
  });

  it('reports data that is gone, data that appeared, and slots outside the elements', async () => {
    const { graph } = await importBpmnXml(delegate);
    const stripped = withElementRewritten(graph, 'ServiceTask_1', undefined);
    expect(extMismatches(stripped, graph)).toEqual(['engine data element ServiceTask_1']);
    expect(extMismatches(graph, stripped)).toEqual(['engine data element ServiceTask_1']);

    const process = { ...graph, process: { ...graph.process, ext: undefined } };
    expect(extMismatches(process, graph)).toEqual(['engine data process 1']);
    const docs = { ...graph, docAttrs: { attrs: { exporter: 'Other' } } };
    expect(extMismatches(docs, graph)).toContain('engine data docAttrs');
    const roots = { ...graph, definitions: { roots: [{ $type: 'bpmn:Message', id: 'M', name: 'm' }] } };
    expect(extMismatches(roots, graph)).toEqual(['engine data definitions']);
  });

  it('does not count an unused declaration of an engine namespace as engine data', async () => {
    const { graph } = await importBpmnXml(delegate);
    const camunda = 'http://camunda.org/schema/1.0/bpmn';
    const declared = { ...graph, docAttrs: { namespaces: { camunda } } };
    const bare = { ...graph, docAttrs: undefined };
    expect(extMismatches(declared, bare)).toEqual([]);
    const other = { ...graph, docAttrs: { namespaces: { camunda, ext: 'http://example.com/ext' } } };
    expect(extMismatches(other, bare)).toEqual(['engine data docAttrs']);
  });

  it('does not take a canvas that reads as plain BPMN for another target', async () => {
    const { graph } = await importBpmnXml(delegate);
    const plain: RichGraph = { ...graph, target: undefined };
    expect(extMismatches(plain, { ...graph, process: { ...graph.process, ext: undefined } })).toEqual([
      'engine data process 1',
    ]);
    const other: RichGraph = { ...graph, target: 'c8' };
    expect(extMismatches(other, graph)).toContain('engine data target');
  });
});

function withElementRewritten(graph: RichGraph, id: string, ext: RichGraph['elements'][number]['ext']): RichGraph {
  return withElement(graph, id, { ext });
}

// What the canvas does to engine data on its own (a behavior rewriting an extension on create) is
// read back like any manual change: the digest sees it, so the incremental path falls back.
describe('the canvas changing engine data', () => {
  it('is a mismatch for the incremental verify', async () => {
    const { graph } = await importBpmnXml(taskDefinition);
    const xml = await canvasXml(graph);
    expect(await semanticMismatches(xml, graph)).toEqual([]);

    const rewritten = xml.replace('assignee="= foo"', 'assignee="= rewritten"');
    expect(rewritten).not.toBe(xml);
    expect(await semanticMismatches(rewritten, graph)).toEqual(['engine data element UserTask_1']);
  });

  it('is a mismatch when the canvas dropped the extension elements', async () => {
    const { graph } = await importBpmnXml(taskDefinition);
    const xml = await canvasXml(graph);
    const dropped = xml.replace(/<bpmn:extensionElements>[\s\S]*?<\/bpmn:extensionElements>/g, '');
    expect(dropped).not.toBe(xml);
    expect((await semanticMismatches(dropped, graph)).every((m) => m.startsWith('engine data'))).toBe(true);
    expect(await semanticMismatches(dropped, graph)).not.toEqual([]);
  });

  it('is a divergence for the state check, which would heal it', async () => {
    const { graph } = await importBpmnXml(delegate);
    const xml = await canvasXml(graph);
    const changed = xml.replace('${calculateInterestService}', '${somethingElse}');
    expect(changed).not.toBe(xml);
    expect(await checkAppliedState({ liveXml: xml, stored: graph, applied: graph })).toEqual([]);
    const mismatches = await checkAppliedState({ liveXml: changed, stored: graph, applied: graph });
    expect(mismatches.some((m) => m.startsWith('canvas: engine data element ServiceTask_1'))).toBe(true);
  });

  it('also catches stored and applied graphs that hold different engine data', async () => {
    const { graph } = await importBpmnXml(delegate);
    const applied = withElementRewritten(graph, 'ServiceTask_1', undefined);
    const mismatches = await checkAppliedState({ liveXml: null, stored: graph, applied });
    expect(mismatches).toEqual(['stored vs applied: engine data element ServiceTask_1']);
  });
});

// A canvas that shows what a full render wrote must never be flagged: a false alarm would send
// every incremental edit of a real Camunda diagram to the full render.
const fixtures = Object.entries(
  import.meta.glob<string>('./fixtures/camunda/{c7,c8}/*.bpmn', { query: '?raw', import: 'default', eager: true }),
).map(([path, xml]) => [path.replace('./fixtures/camunda/', ''), xml] as const);

describe('real Camunda fixtures', () => {
  it.each(fixtures)('%s: the canvas it renders to has no engine data mismatch', async (name, source) => {
    const { graph } = await importBpmnXml(source, name);
    const xml = await canvasXml(graph);
    // Other differences (a renderer limit on a few fixtures) are not what this test is about.
    expect((await semanticMismatches(xml, graph)).filter((m) => m.startsWith('engine data'))).toEqual([]);
    expect(await checkAppliedState({ liveXml: xml, stored: graph, applied: graph })).toEqual([]);
  });
});
