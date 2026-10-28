// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { diffGraphs, sameContainerStructure } from './graphDiff';
import { normalizeRichGraph } from './richGraphNormalize';
import { applyGraphEditPlan } from './richGraphOps';
import type { RichGraph, RichGraphElement } from './richGraphSchema';
import { createRng, randomRichGraph, type Rng } from './testing/randomGraph';

const SEEDS = Array.from({ length: 150 }, (_, index) => index + 1);

function baseGraph(seed: number): RichGraph {
  return normalizeRichGraph(
    randomRichGraph(seed, {
      pools: (seed & 1) !== 0,
      nestedLanes: (seed & 2) !== 0,
      unicode: (seed & 4) !== 0,
      emptyNames: (seed & 8) !== 0,
      maxElements: 6 + (seed % 13),
    }),
  ).graph;
}

const byId = <T extends { id: string }>(items: T[]): T[] =>
  [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

// A mutation edits the graph in place and returns false when it does not apply.
type Mutation = (graph: RichGraph, rng: Rng) => boolean;

const TASK_TYPES = ['bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask'] as const;
let fresh = 0;
const freshId = (prefix: string) => `${prefix}_new_${(fresh += 1)}`;
const tasks = (graph: RichGraph): RichGraphElement[] =>
  graph.elements.filter((el) => el.type.endsWith('Task'));

const ELEMENT_MUTATIONS: Mutation[] = [
  // rename
  (graph, rng) => {
    const el = rng.pick(graph.elements);
    el.name = `${el.name} edited ${rng.int(100)}`;
    return true;
  },
  // retype a task
  (graph, rng) => {
    const el = rng.pick(tasks(graph));
    const next = TASK_TYPES.filter((type) => type !== el.type);
    el.type = rng.pick(next);
    return true;
  },
  // move to another lane of the same pool (a cross-pool move would change flow kinds)
  (graph, rng) => {
    const el = rng.pick(graph.elements);
    const lanes = graph.lanes ?? [];
    const current = lanes.find((lane) => lane.id === el.laneId);
    const others = lanes.filter((lane) => lane.poolId === current?.poolId && lane.id !== current?.id);
    if (!current || others.length === 0) return false;
    el.laneId = rng.pick(others).id;
    return true;
  },
  // set, change or clear nested attributes
  (graph, rng) => {
    const el = rng.pick(graph.elements);
    if (el.attributes && rng.chance(0.5)) delete el.attributes;
    else el.attributes = { assignee: `user ${rng.int(100)}`, inputs: ['a', 'b'] };
    return true;
  },
  // relabel or unlabel a flow
  (graph, rng) => {
    const flow = rng.pick(graph.flows);
    if (flow.label && rng.chance(0.5)) delete flow.label;
    else flow.label = `label ${rng.int(100)}`;
    return true;
  },
  // condition and default flag
  (graph, rng) => {
    const flow = rng.pick(graph.flows.filter((f) => f.kind === 'sequence'));
    flow.condition = `\${n > ${rng.int(10)}}`;
    flow.default = !flow.default;
    return true;
  },
  // insert a task on a sequence flow: one flow removed, one element and two flows created
  (graph, rng) => {
    const flow = rng.pick(graph.flows.filter((f) => f.kind === 'sequence'));
    const source = graph.elements.find((el) => el.id === flow.from);
    const id = freshId('Task');
    graph.elements.push({
      id,
      type: 'bpmn:Task',
      name: `Inserted ${id}`,
      ...(source?.laneId ? { laneId: source.laneId } : {}),
    });
    graph.flows = graph.flows.filter((f) => f.id !== flow.id);
    graph.flows.push(
      { ...flow, id: freshId('Flow'), to: id },
      { id: freshId('Flow'), from: id, to: flow.to, kind: 'sequence' },
    );
    return true;
  },
  // remove a task that sits alone on a path: element and its two flows removed, one flow created
  (graph, rng) => {
    const candidates = tasks(graph).filter((task) => {
      const touching = graph.flows.filter((f) => f.from === task.id || f.to === task.id);
      return (
        touching.length === 2 &&
        touching.every((f) => f.kind === 'sequence') &&
        touching.some((f) => f.to === task.id) &&
        touching.some((f) => f.from === task.id)
      );
    });
    if (candidates.length === 0) return false;
    const task = rng.pick(candidates);
    const incoming = graph.flows.find((f) => f.to === task.id)!;
    const outgoing = graph.flows.find((f) => f.from === task.id)!;
    graph.elements = graph.elements.filter((el) => el.id !== task.id);
    graph.flows = graph.flows.filter((f) => f !== incoming && f !== outgoing);
    graph.flows.push({ ...incoming, id: freshId('Flow'), to: outgoing.to });
    return true;
  },
];

function mutateElements(graph: RichGraph, rng: Rng): RichGraph {
  const result = structuredClone(graph);
  const wanted = 1 + rng.int(3);
  let applied = 0;
  for (let attempt = 0; attempt < 40 && applied < wanted; attempt++) {
    if (rng.pick(ELEMENT_MUTATIONS)(result, rng)) applied += 1;
  }
  return result;
}

// What each container mutation must report: containersChanged, and whether
// sameContainerStructure (names ignored) still holds.
type Expected = { changed: boolean; sameStructure: boolean };
type ContainerMutation = (graph: RichGraph, rng: Rng) => Expected | null;

const CONTAINER_MUTATIONS: ContainerMutation[] = [
  (graph, rng) => {
    if (!graph.pools?.length) return null;
    rng.pick(graph.pools).name += ' renamed';
    return { changed: true, sameStructure: true };
  },
  (graph, rng) => {
    if (!graph.lanes?.length) return null;
    rng.pick(graph.lanes).name += ' renamed';
    return { changed: true, sameStructure: true };
  },
  // the process name renders only when there are no pools
  (graph) => {
    graph.process.name += ' renamed';
    return { changed: !graph.pools?.length, sameStructure: true };
  },
  (graph) => {
    graph.process.kind = graph.process.kind === 'process' ? 'collaboration' : 'process';
    return { changed: true, sameStructure: false };
  },
  // swap the order of two lanes that share a pool and a parent
  (graph, rng) => {
    const lanes = graph.lanes ?? [];
    const first = rng.pick(lanes);
    const second = lanes.find(
      (lane) =>
        lane.id !== first?.id && lane.poolId === first?.poolId && lane.parentLaneId === first?.parentLaneId,
    );
    if (!first || !second) return null;
    [first.order, second.order] = [second.order, first.order];
    return { changed: true, sameStructure: false };
  },
  // detach a nested lane from its parent
  (graph, rng) => {
    const nested = (graph.lanes ?? []).filter((lane) => lane.parentLaneId !== undefined);
    if (nested.length === 0) return null;
    delete rng.pick(nested).parentLaneId;
    return { changed: true, sameStructure: false };
  },
  // move a lane to another pool
  (graph, rng) => {
    if ((graph.pools?.length ?? 0) < 2 || !graph.lanes?.length) return null;
    const lane = rng.pick(graph.lanes);
    lane.poolId = graph.pools!.find((pool) => pool.id !== lane.poolId)!.id;
    return { changed: true, sameStructure: false };
  },
  // fields that never render: roles, descriptions, history, element notes and layout
  (graph, rng) => {
    graph.description += ' (updated)';
    graph.meta.updatedAt = '2027-01-01T00:00:00.000Z';
    graph.process.goal = 'goal';
    for (const pool of graph.pools ?? []) pool.role = 'role';
    for (const lane of graph.lanes ?? []) lane.responsibilities = ['r'];
    const el = rng.pick(graph.elements);
    el.description = 'note';
    el.layout = { center: { x: 10, y: 20 }, scale: 1 };
    return { changed: false, sameStructure: true };
  },
];

// Independent statement of "what the canvas renders about containers".
function containerView(graph: RichGraph): string {
  const pools = graph.pools ?? [];
  const lanes = [...(graph.lanes ?? [])].sort(
    (a, b) =>
      (a.poolId ?? '').localeCompare(b.poolId ?? '') || a.order - b.order || a.id.localeCompare(b.id),
  );
  return JSON.stringify({
    pools: pools.map((pool) => [pool.id, pool.name]),
    lanes: lanes.map((lane) => [lane.id, lane.name, lane.order, lane.poolId ?? null, lane.parentLaneId ?? null]),
    process: [graph.process.id, graph.process.kind, pools.length > 0 ? null : graph.process.name],
  });
}

describe('graph diff (seeded random graphs)', () => {
  it.each(SEEDS)('seed %i: element and flow ops reproduce the edited graph', (seed) => {
    const before = baseGraph(seed);
    const after = mutateElements(before, createRng(seed * 7919 + 1));

    const { ops, containersChanged } = diffGraphs(before, after);
    expect(ops.length, `seed ${seed}: mutation produced no diff`).toBeGreaterThan(0);
    expect(containersChanged, `seed ${seed}: element edits must not touch containers`).toBe(false);

    const applied = applyGraphEditPlan(before, { ops });
    const want = normalizeRichGraph(after).graph;
    expect(byId(applied.elements), `seed ${seed}: elements`).toEqual(byId(want.elements));
    expect(byId(applied.flows), `seed ${seed}: flows`).toEqual(byId(want.flows));
    expect(diffGraphs(applied, want).ops, `seed ${seed}: replay leaves no diff`).toEqual([]);
  });

  it.each(SEEDS)('seed %i: containersChanged follows pools, lanes and process', (seed) => {
    const before = baseGraph(seed);
    expect(diffGraphs(before, structuredClone(before))).toMatchObject({ ops: [], containersChanged: false });

    const rng = createRng(seed * 104729 + 3);
    const after = structuredClone(before);
    let expected: Expected | null = null;
    for (let attempt = 0; attempt < 40 && !expected; attempt++) {
      expected = rng.pick(CONTAINER_MUTATIONS)(after, rng);
    }
    if (!expected) throw new Error(`seed ${seed}: no container mutation applied`);

    const { containersChanged } = diffGraphs(before, after);
    expect(containersChanged, `seed ${seed}: containersChanged`).toBe(expected.changed);
    expect(containersChanged, `seed ${seed}: matches the rendered view`).toBe(
      containerView(before) !== containerView(after),
    );
    expect(sameContainerStructure(before, after), `seed ${seed}: sameContainerStructure`).toBe(
      expected.sameStructure,
    );
  });
});
