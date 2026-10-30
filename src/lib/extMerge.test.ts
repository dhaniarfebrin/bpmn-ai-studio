// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { createModdle } from './bpmnModdle';
import type { Ext } from './extFormat';
import { mergeOpaque, placeProcessExt } from './extMerge';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { applyGraphEditPlan, parseGraphEditPlan } from './richGraphOps';
import { parseRichGraph } from './richGraphParse';
import { RichGraph } from './richGraphSchema';
import { dropOpaque, stripForEdit } from './richGraphStrip';
import { richGraphToRenderGraph } from './richGraphToRender';
import jobAnnouncement from './fixtures/camunda/c7/job-announcement.bpmn?raw';

const now = '2026-01-01T00:00:00.000Z';
const MARK = 'ENGINE-ONLY-MARKER';

const marked = (key: string): Ext => ({
  attrs: { [`x:${key}`]: MARK },
  props: { documentation: [{ $type: 'bpmn:Documentation', text: MARK }] },
  extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', name: key, value: MARK }] }],
  raw: `<foo:note xmlns:foo="urn:foo">${MARK}</foo:note>`,
});

const parts = () => ({
  version: 1,
  description: 'Merge',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'collaboration' },
  collaborationExt: marked('collaboration'),
  pools: [
    { id: 'Pool_A', name: 'Shop', processId: 'Process_A', ext: marked('poolA'), processExt: marked('processA') },
    { id: 'Pool_B', name: 'Bank', processId: 'Process_B', ext: marked('poolB') },
  ],
  lanes: [{ id: 'L1', name: 'Clerk', order: 0, poolId: 'Pool_A', ext: marked('lane') }],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1', ext: marked('start') },
    { id: 'T', type: 'bpmn:UserTask', name: 'Review', laneId: 'L1', ext: marked('task') },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L1' },
    { id: 'B', type: 'bpmn:Task', name: 'Bank step', ext: marked('bank') },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T', kind: 'sequence', ext: marked('f1') },
    { id: 'F2', from: 'T', to: 'E', kind: 'sequence' },
  ],
  definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg', name: 'm' }], raw: ['<foo:root xmlns:foo="urn:foo"/>'] },
  docAttrs: { namespaces: { camunda: 'http://camunda.org/schema/1.0/bpmn', x: 'urn:x' }, attrs: { exporter: 'test' } },
  target: 'c7',
});
const build = () => RichGraph.parse(parts());

const SLOT_KEYS = /"(ext|processExt|processId|collaborationExt|definitions|docAttrs|target)"/;

describe('strip: the model never sees engine data', () => {
  it('removes every slot and every value in it, and leaves the input alone', () => {
    const graph = build();
    const before = JSON.stringify(graph);
    const sent = JSON.stringify(stripForEdit(graph));
    expect(sent).not.toMatch(SLOT_KEYS);
    expect(sent).not.toContain(MARK);
    expect(sent).not.toContain('Process_A');
    expect(sent).toContain('Review');
    expect(JSON.stringify(graph)).toBe(before);
  });

  it('is unchanged for a graph without engine data', () => {
    const plain = RichGraph.parse({ ...parts(), process: { id: 'P', name: 'P', kind: 'collaboration' }, collaborationExt: undefined,
      pools: [{ id: 'Pool_A', name: 'Shop' }], lanes: [], elements: [], flows: [], definitions: undefined, docAttrs: undefined, target: undefined });
    expect(stripForEdit(plain)).toEqual({ ...plain, meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] } });
  });
});

describe('model output: engine data is dropped, not accepted', () => {
  it('drops the slots of a full graph, even malformed ones, and says so', () => {
    const reply = {
      ...parts(),
      lanes: undefined,
      pools: [{ id: 'Pool_A', name: 'Shop', ext: { attrs: { 'a><evil/': 'v' } }, processId: 'Evil', lanes: [{ id: 'L1', name: 'Clerk', ext: { raw: '</x>' } }] }],
      elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1', ext: { raw: '<unclosed' } }],
      flows: [],
    };
    const repairs: string[] = [];
    const graph = parseRichGraph(JSON.stringify(reply), (list) => repairs.push(...list));
    expect(JSON.stringify(graph)).not.toMatch(SLOT_KEYS);
    expect(JSON.stringify(graph)).not.toContain(MARK);
    expect(repairs.join(' ')).toMatch(/dropped engine data/);
  });

  it('drops the slots an edit-plan op carries, in elements, flows, pools, lanes and patches', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({
        ops: [
          { kind: 'create-element', element: { id: 'N', type: 'bpmn:Task', name: 'N', ext: marked('n') } },
          { kind: 'update-element', id: 'T', patch: { name: 'Renamed', ext: marked('patch') } },
          { kind: 'create-flow', flow: { id: 'G', from: 'S', to: 'N', ext: marked('g') } },
          { kind: 'create-pool', pool: { id: 'Pool_C', name: 'C', processId: 'Evil', processExt: marked('pc'), ext: marked('pc') } },
          { kind: 'create-lane', lane: { id: 'L2', name: 'L2', order: 1, ext: marked('l2') } },
        ],
      }),
    );
    const text = JSON.stringify(plan);
    expect(text).not.toContain(MARK);
    expect(text).not.toMatch(SLOT_KEYS);
    expect(text).toContain('Renamed');
  });

  it('dropOpaque reports whether it removed anything', () => {
    expect(dropOpaque({ elements: [{ id: 'a' }] })).toBe(false);
    expect(dropOpaque({ elements: [{ id: 'a', ext: {} }] })).toBe(true);
  });
});

describe('mergeOpaque: a full edit that drops engine data gets it back', () => {
  it('restores ext by id, and target, definitions, docAttrs and collaboration data', () => {
    const base = build();
    // What the model returns after seeing stripForEdit(base): everything but the engine data.
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    expect(reply.target).toBeUndefined();
    const { graph, lossy } = mergeOpaque(base, reply);
    expect(lossy).toEqual([]);
    // The reply's meta is the stripped one; everything else is the base again.
    expect({ ...graph, meta: base.meta }).toEqual(base);
  });

  it('ignores what the model writes in those slots', () => {
    const base = build();
    const reply = RichGraph.parse({ ...parts(), target: 'c8', docAttrs: { attrs: { exporter: 'evil' } }, definitions: undefined, collaborationExt: undefined,
      elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start', ext: { attrs: { 'x:evil': '1' } } }, { id: 'N', type: 'bpmn:Task', name: 'New', ext: { attrs: { 'x:evil': '1' } } }], flows: [], lanes: [] });
    const { graph } = mergeOpaque(base, reply);
    expect(graph.target).toBe('c7');
    expect(graph.docAttrs?.attrs).toEqual({ exporter: 'test' });
    expect(graph.elements.find((element) => element.id === 'S')?.ext).toEqual(marked('start'));
    expect(graph.elements.find((element) => element.id === 'N')?.ext).toBeUndefined();
  });

  it('gives an element or flow the model removed no ext, and does not mutate its inputs', () => {
    const base = build();
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    reply.elements = reply.elements.filter((element) => element.id !== 'T');
    reply.flows = [];
    const baseBefore = JSON.stringify(base);
    const replyBefore = JSON.stringify(reply);
    const { graph } = mergeOpaque(base, reply);
    expect(graph.elements.some((element) => element.id === 'T')).toBe(false);
    expect(JSON.stringify(base)).toBe(baseBefore);
    expect(JSON.stringify(reply)).toBe(replyBefore);
  });

  it('keeps the data of a pool that became a black box out of the graph and says so', () => {
    const base = build();
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    reply.pools = reply.pools!.map((pool) => (pool.id === 'Pool_A' ? { ...pool, blackBox: true } : pool));
    const { graph, lossy } = mergeOpaque(base, reply);
    const pool = graph.pools!.find((candidate) => candidate.id === 'Pool_A')!;
    expect(pool.processExt).toBeUndefined();
    expect(pool.processId).toBeUndefined();
    expect(pool.ext).toEqual(marked('poolA'));
    expect(lossy.join('\n')).toMatch(/pool Pool_A: process data dropped/);
  });
});

describe('mergeOpaque: stale ext after a type change (T8)', () => {
  const c7 = (type: string, ext: Ext) =>
    RichGraph.parse({
      version: 1,
      description: 'd',
      meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
      process: { id: 'P', name: 'P', kind: 'process' },
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
        { id: 'T', type, name: 'T', ext },
        { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
      ],
      flows: [{ id: 'f', from: 'S', to: 'T' }, { id: 'g', from: 'T', to: 'E' }],
      target: 'c7',
    });
  const retyped = (base: RichGraph, type: string) => {
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    reply.elements.find((element) => element.id === 'T')!.type = type as 'bpmn:ServiceTask';
    return mergeOpaque(base, reply);
  };

  it('keeps what the new type allows and drops the rest, reporting it', async () => {
    const base = c7('bpmn:UserTask', {
      props: { 'camunda:assignee': 'demo', 'camunda:asyncBefore': true, 'camunda:formKey': 'k' },
      extensions: [{ $type: 'camunda:FormData', formFields: [] }, { $type: 'camunda:Properties', values: [] }],
    });
    const { graph, lossy } = retyped(base, 'bpmn:ServiceTask');
    const ext = graph.elements.find((element) => element.id === 'T')!.ext!;
    expect(ext.props).toEqual({ 'camunda:asyncBefore': true });
    expect(ext.extensions?.map((extension) => extension.$type)).toEqual(['camunda:Properties']);
    expect(lossy).toEqual([
      'element T: property camunda:assignee dropped, bpmn:ServiceTask does not have it',
      'element T: property camunda:formKey dropped, bpmn:ServiceTask does not have it',
      'element T: extension camunda:FormData dropped, not allowed in bpmn:ServiceTask',
    ]);
    // What is left renders: the target's moddle reads it back without a warning.
    const normalized = normalizeRichGraph(graph).graph;
    const { xml, lossy: unwritten } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
    expect(unwritten).toEqual([]);
    expect((await createModdle('c7').fromXML(xml)).warnings).toEqual([]);
  });

  it('keeps everything while the type stays', () => {
    const ext: Ext = { props: { 'camunda:assignee': 'demo' } };
    const base = c7('bpmn:UserTask', ext);
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    const { graph, lossy } = mergeOpaque(base, reply);
    expect(lossy).toEqual([]);
    expect(graph.elements.find((element) => element.id === 'T')!.ext).toEqual(ext);
  });

  it('drops the nested data of an event definition that changed kind', () => {
    const base = RichGraph.parse({
      version: 1,
      description: 'd',
      meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
      process: { id: 'P', name: 'P', kind: 'process' },
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'S', eventDefinition: 'message', ext: { nested: { 'eventDefinitions[0]': { props: { messageRef: { $ref: 'Msg' } } } }, attrs: { 'x:a': '1' } } },
        { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
      ],
      flows: [{ id: 'f', from: 'S', to: 'E' }],
      definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg', name: 'm' }] },
    });
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    const start = reply.elements.find((element) => element.id === 'S')!;
    start.eventDefinition = 'timer';
    start.timer = { type: 'duration', value: 'PT1H' };
    const { graph, lossy } = mergeOpaque(base, reply);
    expect(graph.elements.find((element) => element.id === 'S')!.ext).toEqual({ attrs: { 'x:a': '1' }, nested: {} });
    expect(lossy).toEqual(['element S: eventDefinitions[0] dropped, message changed']);
  });
});

describe('the process keeps its data when pools appear (T1)', () => {
  const idsOf = async (xml: string) => {
    const { rootElement } = (await createModdle('c7').fromXML(xml)) as unknown as { rootElement: { get(n: string): unknown } };
    const roots = rootElement.get('rootElements') as { $type: string; get(n: string): unknown; $attrs?: Record<string, string> }[];
    return {
      collaboration: roots.find((root) => root.$type === 'bpmn:Collaboration'),
      process: roots.find((root) => root.$type === 'bpmn:Process'),
    };
  };

  it('moves process.ext to the first process pool, never to the collaboration, when an op adds a pool', async () => {
    const { graph } = await importBpmnXml(jobAnnouncement, 'job.bpmn');
    expect(graph.pools).toBeUndefined();
    expect(graph.process.ext?.props).toMatchObject({ isExecutable: true, 'camunda:historyTimeToLive': expect.anything() });

    const next = applyGraphEditPlan(graph, {
      ops: [{ kind: 'create-pool', pool: { id: 'Pool_Client', name: 'Client', blackBox: true } }],
    });
    expect(next.pools).toHaveLength(2);
    const home = next.pools!.find((pool) => !pool.blackBox)!;
    expect(home.processExt).toEqual(graph.process.ext);
    expect(next.process.ext).toBeUndefined();
    expect(next.collaborationExt).toBeUndefined();

    const normalized = normalizeRichGraph(next).graph;
    const { xml, lossy } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
    expect(lossy).toEqual([]);
    const { collaboration, process } = await idsOf(xml);
    expect(process!.get('historyTimeToLive')).toBe(graph.process.ext?.props?.['camunda:historyTimeToLive']);
    expect(process!.get('isExecutable')).toBe(true);
    expect(collaboration!.get('historyTimeToLive')).toBeUndefined();
    expect(collaboration!.get('isExecutable')).toBeUndefined();
  });

  it('does the same for a full edit that adds a pool the model invented for the lanes', async () => {
    const { graph } = await importBpmnXml(jobAnnouncement, 'job.bpmn');
    // stripForEdit, then the parser's own default pool for lanes without one.
    const reply = parseRichGraph(JSON.stringify(stripForEdit(graph)));
    expect(reply.pools?.map((pool) => pool.id)).toEqual(['pool_default']);
    const { graph: merged } = mergeOpaque(graph, reply);
    expect(merged.pools![0].processExt).toEqual(graph.process.ext);
    expect(merged.process.ext).toBeUndefined();
    expect(merged.docAttrs).toEqual(graph.docAttrs);
    expect(merged.target).toBe('c7');

    const normalized = normalizeRichGraph(merged).graph;
    const { xml } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
    const { process } = await idsOf(xml);
    expect(process!.get('isExecutable')).toBe(true);
  });

  it('hands the data back to the process when the model removes the last pool', () => {
    const base = RichGraph.parse({
      ...parts(),
      process: { id: 'P', name: 'P', kind: 'collaboration' },
      pools: [{ id: 'Pool_A', name: 'Shop', processExt: marked('processA') }],
      lanes: [],
      elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }, { id: 'E', type: 'bpmn:EndEvent', name: 'End' }],
      flows: [{ id: 'F', from: 'S', to: 'E' }],
    });
    const reply = parseRichGraph(JSON.stringify(stripForEdit(base)));
    reply.pools = undefined;
    reply.process.kind = 'process';
    const { graph } = mergeOpaque(base, reply);
    expect(graph.process.ext).toEqual(marked('processA'));
  });

  it('placeProcessExt leaves a graph alone when no pool can hold the process', () => {
    const graph = RichGraph.parse({ ...parts(), pools: [{ id: 'Pool_A', name: 'Shop', blackBox: true }], lanes: [], elements: [], flows: [] });
    expect(placeProcessExt(graph)).toBe(graph);
  });
});

describe('the process id travels with the process', () => {
  const lone = () =>
    RichGraph.parse({
      ...parts(),
      pools: undefined,
      lanes: [],
      collaborationExt: undefined,
      process: { id: 'P', name: 'P', kind: 'process', processId: 'loan_process' },
      elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
      flows: [],
    });

  it('a model result that echoes the graph gets processId back, and one that invents it loses it', () => {
    const base = lone();
    const echoed = mergeOpaque(base, { ...stripForEdit(base), process: { ...base.process, processId: 'invented' } }).graph;
    expect(echoed.process.processId).toBe('loan_process');
  });

  it('moves to the first process pool when the graph gains pools, and stays on a pool the model kept', () => {
    const base = lone();
    const grown = RichGraph.parse({
      ...stripForEdit(base),
      process: { id: 'P', name: 'P', kind: 'collaboration' },
      pools: [{ id: 'pool_box', name: 'Box', blackBox: true }, { id: 'pool_a', name: 'A' }],
    });
    const merged = mergeOpaque(base, grown).graph;
    expect(merged.pools?.map((pool) => pool.processId)).toEqual([undefined, 'loan_process']);
    expect(merged.process.processId).toBeUndefined();
    // The stored graph, then edited again: the pool carries it.
    const again = mergeOpaque(merged, stripForEdit(merged)).graph;
    expect(again.pools?.[1].processId).toBe('loan_process');
  });

  it('placeProcessExt moves processId along with ext, and leaves a pool that has its own', () => {
    const grown = RichGraph.parse({ ...lone(), process: { id: 'P', name: 'P', kind: 'collaboration', processId: 'loan_process' }, pools: [{ id: 'pool_a', name: 'A' }] });
    expect(placeProcessExt(grown).pools?.[0].processId).toBe('loan_process');
    const own = RichGraph.parse({ ...grown, pools: [{ id: 'pool_a', name: 'A', processId: 'own' }] });
    expect(placeProcessExt(own)).toBe(own);
  });
});

