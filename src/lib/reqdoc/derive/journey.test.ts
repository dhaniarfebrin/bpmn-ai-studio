import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from '../../bpmnImport';
import { ARTIFACT_TYPES } from '../../graphSchema';
import type { RichGraph } from '../../richGraphSchema';
import { onboarding } from '../../video/testkit';
import { richLeaveInput, TEMPLATE_IDS, templateInput } from '../fixtures';
import { journeyOrder } from './journey';

const load = async (file: string) => {
  const { graph } = await importBpmnXml(readFileSync(join(process.cwd(), file), 'utf8'), file);
  return graph;
};

/** A small graph from `[id, type]` pairs and `[from, to]` flows, built the way the importer hands it over. */
const mini = (
  nodes: Array<[string, string, Record<string, unknown>?]>,
  flows: Array<[string, string, string?]>
): RichGraph =>
  ({
    ...richLeaveInput().graph,
    pools: [],
    lanes: [],
    elements: nodes.map(([id, type, extra]) => ({ id, type, name: id, ...extra })),
    flows: flows.map(([from, to, name], i) => ({
      id: `f${i}`,
      from,
      to,
      kind: 'sequence',
      ...(name ? { label: name } : {}),
    })),
  }) as unknown as RichGraph;

const order = (g: RichGraph) => journeyOrder(g).entries.map((e) => e.id);

/** The flow elements that must each appear once: no artifact, no boundary event (its host carries it). */
const expected = (g: RichGraph) =>
  g.elements
    .filter((e) => !ARTIFACT_TYPES[e.type] && e.type !== 'bpmn:BoundaryEvent')
    .map((e) => e.id)
    .sort();

/** Independent reach: a plain BFS from the top-level starts over sequence flows, children and boundaries included. */
function bfsReached(g: RichGraph): Set<string> {
  const byId = new Map(g.elements.map((e) => [e.id, e]));
  const out = new Map<string, string[]>();
  const add = (a: string, b: string) => out.set(a, [...(out.get(a) ?? []), b]);
  for (const f of g.flows) if ((f.kind ?? 'sequence') === 'sequence') add(f.from, f.to);
  for (const e of g.elements) {
    if (e.type === 'bpmn:BoundaryEvent' && e.attachedTo) add(e.attachedTo, e.id);
    if (e.subprocessId && !e.triggeredByEvent && e.type === 'bpmn:StartEvent')
      add(e.subprocessId, e.id);
  }
  const seen = new Set<string>();
  const queue = g.elements
    .filter((e) => e.type === 'bpmn:StartEvent' && !e.subprocessId && !e.triggeredByEvent)
    .map((e) => e.id);
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(out.get(id) ?? []));
    // A node inside a subprocess without a start event is reached with its container.
    if (byId.get(id)?.type.includes('SubProcess'))
      for (const k of g.elements)
        if (k.subprocessId === id && !g.flows.some((f) => f.to === k.id)) queue.push(k.id);
  }
  return seen;
}

describe('journeyOrder', () => {
  it('reads a straight line in order', () => {
    const g = mini(
      [
        ['s', 'bpmn:StartEvent'],
        ['a', 'bpmn:UserTask'],
        ['b', 'bpmn:ServiceTask'],
        ['e', 'bpmn:EndEvent'],
      ],
      [
        ['s', 'a'],
        ['a', 'b'],
        ['b', 'e'],
      ]
    );
    const j = journeyOrder(g);
    expect(order(g)).toEqual(['s', 'a', 'b', 'e']);
    expect(j.entries.map((e) => e.number)).toEqual([1, 2, 3, 4]);
    expect(j.entries.every((e) => e.reached)).toBe(true);
  });

  it('follows the yes branch first at a split and marks the join as printed once', () => {
    const g = mini(
      [
        ['s', 'bpmn:StartEvent'],
        ['gw', 'bpmn:ExclusiveGateway'],
        ['no', 'bpmn:UserTask'],
        ['yes', 'bpmn:UserTask'],
        ['m', 'bpmn:ExclusiveGateway'],
        ['e', 'bpmn:EndEvent'],
      ],
      [
        ['s', 'gw'],
        ['gw', 'no', 'No'],
        ['gw', 'yes', 'Yes'],
        ['no', 'm'],
        ['yes', 'm'],
        ['m', 'e'],
      ]
    );
    const j = journeyOrder(g);
    expect(order(g)).toEqual(['s', 'gw', 'yes', 'm', 'e', 'no']);
    const no = j.byId.get('no')!;
    expect(no.enter).toMatchObject({ kind: 'branch', from: 'gw', label: 'No' });
    expect(no.links).toEqual([expect.objectContaining({ to: 'm', kind: 'join' })]);
    expect(j.byId.get('yes')!.links).toEqual([expect.objectContaining({ to: 'm', kind: 'next' })]);
  });

  it('marks a flow back to a step on the path as a loop', async () => {
    const g = await load('e2e/fixtures/walk-loop.bpmn');
    const j = journeyOrder(g);
    expect(order(g)).toEqual(['start', 'fill', 'review']);
    expect(j.byId.get('review')!.links).toEqual([
      expect.objectContaining({ to: 'fill', kind: 'back' }),
    ]);
  });

  it('opens parallel branches one after the other and says they run together', () => {
    const g = mini(
      [
        ['s', 'bpmn:StartEvent'],
        ['fork', 'bpmn:ParallelGateway'],
        ['a', 'bpmn:UserTask'],
        ['b', 'bpmn:UserTask'],
        ['join', 'bpmn:ParallelGateway'],
        ['e', 'bpmn:EndEvent'],
      ],
      [
        ['s', 'fork'],
        ['fork', 'a'],
        ['fork', 'b'],
        ['a', 'join'],
        ['b', 'join'],
        ['join', 'e'],
      ]
    );
    const j = journeyOrder(g);
    expect(order(g)).toEqual(['s', 'fork', 'a', 'join', 'e', 'b']);
    expect(j.byId.get('b')!.enter).toMatchObject({ kind: 'branch', parallel: true });
  });

  it('nests the children of a subprocess and follows a boundary event as an exception of its host', async () => {
    const g = await load('e2e/fixtures/walk-subprocess-boundary.bpmn');
    const j = journeyOrder(g);
    const sub = g.elements.find((e) => e.type === 'bpmn:SubProcess')!;
    const kids = g.elements.filter((e) => e.subprocessId === sub.id);
    expect(kids.length).toBeGreaterThan(0);
    for (const k of kids) expect(j.byId.get(k.id)!.depth).toBe(j.byId.get(sub.id)!.depth + 1);
    expect(j.entries.some((e) => e.enter?.kind === 'exception')).toBe(true);
    expect(j.byId.has(g.elements.find((e) => e.type === 'bpmn:BoundaryEvent')!.id)).toBe(false);
  });

  it('reads the exception of a step after its main flow, and still names the exit when the target is shared', async () => {
    const g = await load('e2e/fixtures/coverage-valid.bpmn');
    const j = journeyOrder(g);
    const boundary = g.elements.find((e) => e.type === 'bpmn:BoundaryEvent')!;
    const flow = g.flows.find((f) => f.from === boundary.id)!;
    const host = j.byId.get(boundary.attachedTo!)!;
    // `end` is reached by the main flow first, so the exception does not print it ahead of the gateway.
    expect(order(g).indexOf(flow.to)).toBeGreaterThan(order(g).indexOf('gateway'));
    expect(j.byId.get(flow.to)!.enter?.kind).not.toBe('exception');
    expect(host.links.some((l) => l.boundary === boundary.id && l.to === flow.to)).toBe(true);
  });

  it('reads each pool after the other, in pool order', async () => {
    const g = await load('e2e/fixtures/walk-pools.bpmn');
    const j = journeyOrder(g);
    expect(j.entries.length).toBe(expected(g).length);
    expect(order(g)).toEqual([
      'customer_start',
      'customer_task',
      'customer_end',
      'supplier_start',
      'supplier_receive',
      'supplier_end',
    ]);
    // The message flow is not a reading step: nothing links across the pools.
    expect(j.byId.get('customer_task')!.links.map((l) => l.to)).toEqual(['customer_end']);
  });

  it('puts what no start event reaches in a last group and says so', () => {
    const g = mini(
      [
        ['s', 'bpmn:StartEvent'],
        ['a', 'bpmn:UserTask'],
        ['lost', 'bpmn:UserTask'],
        ['lost2', 'bpmn:EndEvent'],
      ],
      [
        ['s', 'a'],
        ['lost', 'lost2'],
      ]
    );
    const j = journeyOrder(g);
    expect(order(g)).toEqual(['s', 'a', 'lost', 'lost2']);
    expect(j.byId.get('a')!.reached).toBe(true);
    expect(j.byId.get('lost')!).toMatchObject({ reached: false, enter: { kind: 'unreached' } });
    expect(j.byId.get('lost2')!.reached).toBe(false);
  });
});

describe('journeyOrder on every fixture', () => {
  const graphs = async (): Promise<Array<[string, RichGraph]>> => [
    ['leave-rich', richLeaveInput().graph],
    ['onboarding', onboarding],
    ...TEMPLATE_IDS.map((id): [string, RichGraph] => [id, templateInput(id, 'en').graph]),
    ...(await Promise.all(
      ['walk-loop', 'walk-pools', 'walk-subprocess-boundary'].map(
        async (n): Promise<[string, RichGraph]> => [n, await load(`e2e/fixtures/${n}.bpmn`)]
      )
    )),
  ];

  it('lists every flow element once, numbered in a row, and reaches what a plain BFS reaches', async () => {
    for (const [name, g] of await graphs()) {
      const j = journeyOrder(g);
      const ids = j.entries.map((e) => e.id);
      expect([...ids].sort(), name).toEqual(expected(g));
      expect(
        j.entries.map((e) => e.number),
        name
      ).toEqual(ids.map((_, i) => i + 1));
      const bfs = bfsReached(g);
      const reached = new Set(j.entries.filter((e) => e.reached).map((e) => e.id));
      // Boundary events are not entries; every other element the BFS reaches is.
      for (const id of bfs) if (j.byId.has(id)) expect(reached.has(id), `${name}:${id}`).toBe(true);
      for (const id of reached) expect(bfs.has(id), `${name}:${id}`).toBe(true);
    }
  });

  it('is repeatable', async () => {
    for (const [, g] of await graphs()) expect(order(g)).toEqual(order(g));
  });
});
