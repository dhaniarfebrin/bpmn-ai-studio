// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { createModdle } from './bpmnModdle';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

const now = '2026-01-01T00:00:00.000Z';
type Raw = Record<string, unknown>;

const make = (parts: Raw): RichGraph =>
  RichGraph.parse({
    version: 1,
    description: 'ids',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
    process: { id: 'P', name: 'Loans', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [{ id: 'F', from: 'S', to: 'E', kind: 'sequence' }],
    ...parts,
  });

const render = async (graph: RichGraph) => {
  const normalized = normalizeRichGraph(graph).graph;
  return decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
};

async function containers(xml: string) {
  const { rootElement } = (await createModdle('none').fromXML(xml)) as unknown as {
    rootElement: { get(name: string): { $type: string; id: string; name?: string; get(n: string): unknown }[] };
  };
  const roots = rootElement.get('rootElements');
  const participants = roots
    .filter((root) => root.$type === 'bpmn:Collaboration')
    .flatMap((collaboration) => collaboration.get('participants') as typeof roots);
  return {
    participants: participants.map((p) => [p.id, (p.get('processRef') as { id: string } | undefined)?.id]),
    processes: roots.filter((root) => root.$type === 'bpmn:Process').map((process) => [process.id, process.name, process.get('isExecutable')]),
  };
}

const twoPools = (extra: Raw = {}) =>
  make({
    process: { id: 'P', name: 'P', kind: 'collaboration' },
    pools: [
      { id: 'pool_shop', name: 'Shop', processId: 'loan_process' },
      { id: 'pool_bank', name: 'Bank' },
    ],
    lanes: [
      { id: 'L1', name: 'A', order: 0, poolId: 'pool_shop' },
      { id: 'L2', name: 'B', order: 0, poolId: 'pool_bank' },
    ],
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L1' },
      { id: 'T', type: 'bpmn:Task', name: 'Task', laneId: 'L2' },
    ],
    ...extra,
  });

describe('renderer keeps the ids of the containers', () => {
  it('writes the pool id as participant and processId as process, and derives the missing one from the pool', async () => {
    const { xml, lossy } = await render(twoPools());
    expect(lossy).toEqual([]);
    expect((await containers(xml)).participants).toEqual([
      ['pool_shop', 'loan_process'],
      ['pool_bank', 'Process_pool_bank'],
    ]);
  });

  it('a process without pool, without data, is still Process_1 (templates and corpus do not change)', async () => {
    const { xml, lossy } = await render(make({}));
    expect(lossy).toEqual([]);
    expect((await containers(xml)).processes).toEqual([['Process_1', undefined, false]]);
    expect(xml).toContain('<bpmn:process id="Process_1" isExecutable="false">');
  });

  it('a process without pool writes process.processId, with or without lanes', async () => {
    const lone = make({ process: { id: 'P', name: 'Loans', kind: 'process', processId: 'loan_process' } });
    expect((await containers((await render(lone)).xml)).processes.map(([id]) => id)).toEqual(['loan_process']);

    const laned = make({
      process: { id: 'P', name: 'Loans', kind: 'process', processId: 'loan_process' },
      lanes: [{ id: 'L1', name: 'A', order: 0 }],
      elements: lone.elements.map((element) => ({ ...element, laneId: 'L1' })),
    });
    const { participants, processes } = await containers((await render(laned)).xml);
    expect(processes.map(([id]) => id)).toEqual(['loan_process']);
    expect(participants).toEqual([['Participant_1', 'loan_process']]);
  });

  it('a single pool without lanes is a bare process under the pool processId', async () => {
    const single = make({
      process: { id: 'P', name: 'P', kind: 'collaboration' },
      pools: [{ id: 'pool_shop', name: 'Shop', processId: 'loan_process' }],
    });
    expect((await containers((await render(single)).xml)).processes.map(([id]) => id)).toEqual(['loan_process']);
  });

  it('a process id does not move when pools are added in front of it or reordered', async () => {
    const before = await containers((await render(twoPools())).xml);
    const reordered = twoPools();
    reordered.pools = [...reordered.pools!].reverse();
    const after = await containers((await render(reordered)).xml);
    expect(Object.fromEntries(after.participants as [string, string][])).toEqual(Object.fromEntries(before.participants as [string, string][]));
  });

  it('reports an id it had to write under another name, even when the graph has no ext data', async () => {
    const graph = twoPools({ definitions: { roots: [{ $type: 'bpmn:Message', id: 'pool_bank', name: 'm' }] } });
    const { xml, lossy } = await render(graph);
    expect(lossy).toEqual(['pool pool_bank: id is already used by another element, participant written as "pool_bank_2"']);
    expect((await containers(xml)).participants[1][0]).toBe('pool_bank_2');
  });

  it('process.processId follows the first process pool when the graph gains pools', async () => {
    const grown = twoPools({
      process: { id: 'P', name: 'P', kind: 'collaboration', processId: 'loan_process' },
      pools: [
        { id: 'pool_shop', name: 'Shop' },
        { id: 'pool_bank', name: 'Bank' },
      ],
    });
    expect((await containers((await render(grown)).xml)).participants[0]).toEqual(['pool_shop', 'loan_process']);
  });
});

describe('isExecutable and names of the process', () => {
  it('writes isExecutable from the process data, false when there is none', async () => {
    const on = make({ process: { id: 'P', name: 'Loans', kind: 'process', ext: { props: { isExecutable: true } } }, target: 'c7' });
    expect((await containers((await render(on)).xml)).processes[0][2]).toBe(true);
    const pool = twoPools();
    pool.pools![0].processExt = { props: { isExecutable: true } };
    const { processes } = await containers((await render(pool)).xml);
    expect(processes.map(([id, , executable]) => [id, executable])).toEqual([['loan_process', true], ['Process_pool_bank', false]]);
    // No value: nothing is guessed, for any target.
    const bare = make({ target: 'c8' });
    expect((await containers((await render(bare)).xml)).processes[0][2]).toBe(false);
  });

  it('keeps the name of the process and of the data object through import and render', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="loan_process" name="Granting Loans" isExecutable="true">
    <bpmn:startEvent id="S"><bpmn:outgoing>F</bpmn:outgoing></bpmn:startEvent>
    <bpmn:endEvent id="E"><bpmn:incoming>F</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F" sourceRef="S" targetRef="E" />
    <bpmn:dataObject id="DO_1" name="Application data" />
    <bpmn:dataObjectReference id="DOR_1" name="Application" dataObjectRef="DO_1" />
  </bpmn:process>
</bpmn:definitions>`;
    const { graph } = await importBpmnXml(xml, 'loan.bpmn');
    expect(graph.process).toMatchObject({ id: 'loan_process', processId: 'loan_process', name: 'Granting Loans' });
    const out = (await render(graph)).xml;
    expect(out).toContain('<bpmn:process id="loan_process" name="Granting Loans" isExecutable="true"');
    expect(out).toMatch(/<bpmn:dataObject id="DataObject_DOR_1" name="Application data"/);
    expect(out).toMatch(/<bpmn:dataObjectReference id="DOR_1" name="Application"/);
  });

  it('a process without a name in the file gets none: the diagram title is not written as one', async () => {
    const out = (await render(make({ process: { id: 'P', name: 'Loans', kind: 'process' } }))).xml;
    expect(out).not.toContain('name="Loans"');
  });
});

describe('an element never takes a process id', () => {
  it('normalize renames the element, with its flows and references, and keeps the process id', async () => {
    const graph = make({
      process: { id: 'P', name: 'P', kind: 'process', processId: 'loan_process' },
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
        { id: 'loan_process', type: 'bpmn:Task', name: 'Check' },
        { id: 'B', type: 'bpmn:BoundaryEvent', name: 'Late', attachedTo: 'loan_process', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' } },
        { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: [
        { id: 'F1', from: 'S', to: 'loan_process', kind: 'sequence' },
        { id: 'F2', from: 'loan_process', to: 'E', kind: 'sequence' },
        { id: 'F3', from: 'B', to: 'E', kind: 'sequence' },
      ],
    });
    const { graph: normalized, warnings } = normalizeRichGraph(graph);
    expect(normalized.elements.map((element) => element.id)).toEqual(['S', 'loan_process_2', 'B', 'E']);
    expect(normalized.elements[2].attachedTo).toBe('loan_process_2');
    expect(normalized.flows.map((flow) => [flow.from, flow.to])).toEqual([['S', 'loan_process_2'], ['loan_process_2', 'E'], ['B', 'E']]);
    expect(warnings.map((warning) => warning.code)).toContain('duplicate-id');
    const { xml, lossy } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
    expect(lossy).toEqual([]);
    expect((await containers(xml)).processes.map(([id]) => id)).toEqual(['loan_process']);
  });
});

