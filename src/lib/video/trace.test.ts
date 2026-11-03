import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from '../bpmnImport';
import { indexGraph, pickBranch, traceEventSubprocess, traceScenario, type Item } from './trace';
import { onboarding } from './testkit';

const ix = indexGraph(onboarding);
const kinds = (items: Item[]) =>
  items.map((i) => `${i.t}:${'el' in i ? i.el.id : 'from' in i ? i.from.id : i.target.id}`);

const load = async (file: string) => {
  const { graph } = await importBpmnXml(readFileSync(join(process.cwd(), file), 'utf8'), file);
  return indexGraph(graph);
};

const nested = (depth: number) => {
  const body = (n: number): string =>
    n === 0
      ? '<bpmn:task id="leaf" name="Leaf" />'
      : `<bpmn:subProcess id="sp${n}" name="Level ${n}"><bpmn:startEvent id="s${n}" />${body(n - 1)}<bpmn:endEvent id="e${n}" />` +
        (n === 1
          ? '<bpmn:sequenceFlow id="g1" sourceRef="s1" targetRef="leaf" /><bpmn:sequenceFlow id="g2" sourceRef="leaf" targetRef="e1" />'
          : `<bpmn:sequenceFlow id="h${n}a" sourceRef="s${n}" targetRef="sp${n - 1}" /><bpmn:sequenceFlow id="h${n}b" sourceRef="sp${n - 1}" targetRef="e${n}" />`) +
        '</bpmn:subProcess>';
  return `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d" targetNamespace="x"><bpmn:process id="p"><bpmn:startEvent id="start" />${body(depth)}<bpmn:endEvent id="end" /><bpmn:sequenceFlow id="f1" sourceRef="start" targetRef="sp${depth}" /><bpmn:sequenceFlow id="f2" sourceRef="sp${depth}" targetRef="end" /></bpmn:process></bpmn:definitions>`;
};

describe('traceScenario on the onboarding process', () => {
  it('picks the yes-labelled branch, else the one with the most steps ahead', () => {
    expect(pickBranch(ix, 'gw_docs')).toBe('f6');
    expect(pickBranch(ix, 'gw_path')).toBe('f8');
    expect(pickBranch(ix, 'gw_prob')).toBe('f20');
  });

  it('walks the main path through the parallel group to the happy end', () => {
    const items = traceScenario(ix, 'start_offer', []);
    expect(kinds(items)).toEqual([
      'step:start_offer',
      'step:task_collect',
      'step:task_verify',
      'decision:gw_docs',
      'step:task_decision',
      'decision:gw_path',
      'parallel:gw_par1',
      'step:task_orientasi',
      'step:task_probation',
      'decision:gw_prob',
      'step:end_pass',
    ]);
    const parallel = items.find((i) => i.t === 'parallel');
    expect(parallel?.t === 'parallel' && parallel.branches).toHaveLength(3);
    expect(parallel?.t === 'parallel' && parallel.join?.id).toBe('gw_par2');
  });

  it('ignores a choice that is not a flow of the gateway', () => {
    const items = traceScenario(ix, 'start_offer', [], { choices: { gw_docs: 'nope' } });
    expect(kinds(items)).toContain('step:task_decision');
  });

  it('follows the user-chosen branch and ends a loop with a "back to" step', () => {
    const items = traceScenario(ix, 'start_offer', [], { choices: { gw_docs: 'f4' } });
    const last = items[items.length - 1];
    expect(last.t).toBe('merge');
    expect(last.t === 'merge' && last.mode).toBe('loopback');
    expect(last.t === 'merge' && last.target.id).toBe('task_collect');
  });

  it('ends with a "joins the main path" step when it meets a stop id', () => {
    const items = traceScenario(ix, 'task_orientasi', ['f9'], {
      stop: new Set(['task_probation']),
    });
    const last = items[items.length - 1];
    expect(last.t === 'merge' && last.mode).toBe('rejoin');
  });
});

describe('subprocesses, event subprocesses and links', () => {
  it('goes inside a subprocess from its start event and comes back out', async () => {
    const sub = await load('e2e/fixtures/nested-boundary.bpmn');
    expect(kinds(traceScenario(sub, 'start', []))).toEqual([
      'step:start',
      'enter:review',
      'step:review_start',
      'step:check',
      'step:review_end',
      'leave:review',
      'step:end',
    ]);
    const enter = traceScenario(sub, 'start', []).find((i) => i.t === 'enter');
    expect(enter?.t === 'enter' && enter.size).toBe(3);
  });

  it('keeps a subprocess nested deeper than the cap as one step', async () => {
    const { graph } = await importBpmnXml(nested(3), 'nested.bpmn');
    const items = traceScenario(indexGraph(graph), 'start', []);
    const k = kinds(items);
    expect(k).toContain('enter:sp3');
    expect(k).toContain('enter:sp2');
    expect(k).toContain('step:sp1');
    expect(k).not.toContain('step:leaf');
  });

  it('runs an event subprocess from its trigger, flagged as interrupting', async () => {
    const ev = await load('e2e/fixtures/event-subprocess.bpmn');
    const items = traceEventSubprocess(ev, ev.els.get('on_error')!);
    expect(kinds(items)).toEqual([
      'enter:on_error',
      'step:error_start',
      'step:recover',
      'step:recovered',
    ]);
    expect(items[0].t === 'enter' && items[0].event?.interrupting).toBe(true);
  });

  it('jumps from a link throw event to its catch event without narrating the catch', async () => {
    const link = await load('src/lib/fixtures/link.bpmn');
    const start = link.graph.elements.find((e) => e.type === 'bpmn:StartEvent')!.id;
    expect(kinds(traceScenario(link, start, []))).toEqual([
      'step:s1',
      'step:t1',
      'jump:throw1',
      'step:t2',
      'step:e1',
    ]);
  });
});

const proc = (body: string) =>
  `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d" targetNamespace="x"><bpmn:process id="p">${body}</bpmn:process></bpmn:definitions>`;
const flow = (a: string, b: string) => `<bpmn:sequenceFlow id="${a}_${b}" sourceRef="${a}" targetRef="${b}" />`;
const task = (id: string) => `<bpmn:task id="${id}" name="${id}" />`;
const build = async (nodes: string, pairs: [string, string][]) => {
  const { graph } = await importBpmnXml(proc(nodes + pairs.map(([a, b]) => flow(a, b)).join('')), 'g.bpmn');
  return indexGraph(graph);
};

describe('parallel arms that meet somewhere other than a join gateway', () => {
  it('treats an exclusive merge both arms reach as the join and narrates what follows once', async () => {
    const g = await build(
      '<bpmn:startEvent id="s" /><bpmn:parallelGateway id="ps" />' +
        task('A') + task('B') + '<bpmn:exclusiveGateway id="xm" />' + task('T') + '<bpmn:endEvent id="e" />',
      [['s', 'ps'], ['ps', 'A'], ['ps', 'B'], ['A', 'xm'], ['B', 'xm'], ['xm', 'T'], ['T', 'e']]
    );
    const items = traceScenario(g, 's', []);
    const par = items.find((i) => i.t === 'parallel');
    expect(par?.t === 'parallel' && par.join?.id).toBe('xm');
    expect(par?.t === 'parallel' && par.branches.map((b) => b.items.map((i) => i.el.id))).toEqual([['A'], ['B']]);
    const k = kinds(items);
    expect(k.filter((x) => x === 'step:T')).toHaveLength(1);
    expect(k.filter((x) => x === 'step:e')).toHaveLength(1);
  });

  it('finds the outer join when a parallel split is nested in an arm', async () => {
    const g = await build(
      '<bpmn:startEvent id="s" /><bpmn:parallelGateway id="p1" />' + task('A') +
        '<bpmn:parallelGateway id="p2" />' + task('C') + task('D') +
        '<bpmn:parallelGateway id="j2" />' + task('E') + '<bpmn:parallelGateway id="j1" />' +
        task('T') + '<bpmn:endEvent id="e" />',
      [['s', 'p1'], ['p1', 'A'], ['p1', 'p2'], ['p2', 'C'], ['p2', 'D'], ['C', 'j2'], ['D', 'j2'],
        ['j2', 'E'], ['A', 'j1'], ['E', 'j1'], ['j1', 'T'], ['T', 'e']]
    );
    const items = traceScenario(g, 's', []);
    const outer = items.find((i) => i.t === 'parallel');
    expect(outer?.t === 'parallel' && outer.join?.id).toBe('j1');
    const arm = outer?.t === 'parallel' ? outer.branches[1] : undefined;
    const inner = arm?.items.find((i) => (i as { t: string }).t === 'parallel') as unknown as
      | { branches: { items: { el: { id: string } }[] }[] }
      | undefined;
    expect(inner?.branches.map((b) => b.items.map((i) => i.el.id))).toEqual([['C'], ['D']]);
    expect(kinds(items)).toContain('step:T');
  });

  it('ends a task cycle inside an arm at the first revisit', async () => {
    const g = await build(
      '<bpmn:startEvent id="s" /><bpmn:parallelGateway id="ps" />' + task('X1') + task('X2') + task('Y') +
        '<bpmn:endEvent id="e" />',
      [['s', 'ps'], ['ps', 'X1'], ['ps', 'Y'], ['X1', 'X2'], ['X2', 'X1'], ['Y', 'e']]
    );
    const par = traceScenario(g, 's', []).find((i) => i.t === 'parallel');
    const ids = par?.t === 'parallel' ? par.branches[0].items.map((i) => i.el.id) : [];
    expect(ids).toEqual(['X1', 'X2']);
  });
});
