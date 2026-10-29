import type { RichGraph, RichGraphElement, RichGraphFlow } from '../richGraphSchema';
import { createRng, randomRichGraph } from './randomGraph';

// Seeded graphs for the layout quality corpus: randomRichGraph plus what it does not generate
// (expanded subprocesses, boundary events, data objects and stores, text annotations, rework
// loops), added to the steps of the first process. Same seed, same graph.
export function corpusGraph(seed: number): RichGraph {
  const base = randomRichGraph(seed, {
    pools: seed % 3 !== 0,
    nestedLanes: seed % 4 === 1,
    maxElements: 6 + (seed % 17),
  });
  return decorate(base, seed);
}

function decorate(graph: RichGraph, seed: number): RichGraph {
  const rng = createRng(seed * 7919 + 13);
  const elements: RichGraphElement[] = graph.elements.map((el) => ({ ...el }));
  const flows: RichGraphFlow[] = [...graph.flows];
  const tasks = elements.filter((el) => el.type.endsWith('Task'));
  const pool = (graph.pools ?? []).find((p) => !p.blackBox);
  const lanesOfPool = new Set((graph.lanes ?? []).filter((l) => l.poolId === pool?.id).map((l) => l.id));
  const inFirst = tasks.filter((el) => !pool || el.laneId === undefined || lanesOfPool.has(el.laneId));
  const free = [...inFirst];
  const take = () => (free.length > 0 ? free.splice(rng.int(free.length), 1)[0] : undefined);
  const add = (el: RichGraphElement) => elements.push(el);
  const link = (id: string, from: string, to: string, kind: RichGraphFlow['kind'] = 'sequence') =>
    flows.push({ id, from, to, kind });

  const sub = rng.chance(0.5) ? take() : undefined;
  if (sub) {
    sub.type = 'bpmn:SubProcess';
    // Children with and without the subprocess's lane: both are valid input.
    const lane = sub.laneId && seed % 2 === 0 ? { laneId: sub.laneId } : {};
    add({ id: `${sub.id}_s`, type: 'bpmn:StartEvent', name: 'In', subprocessId: sub.id, ...lane });
    add({ id: `${sub.id}_t`, type: 'bpmn:Task', name: 'Inner step', subprocessId: sub.id, ...lane });
    add({ id: `${sub.id}_e`, type: 'bpmn:EndEvent', name: 'Out', subprocessId: sub.id, ...lane });
    link(`${sub.id}_f1`, `${sub.id}_s`, `${sub.id}_t`);
    link(`${sub.id}_f2`, `${sub.id}_t`, `${sub.id}_e`);
  }
  const host = rng.chance(0.5) ? take() : undefined;
  if (host) {
    const lane = host.laneId ? { laneId: host.laneId } : {};
    add({
      id: `${host.id}_b`,
      type: 'bpmn:BoundaryEvent',
      name: 'Late',
      attachedTo: host.id,
      cancelActivity: true,
      eventDefinition: 'timer',
      timer: { type: 'duration', value: 'PT1H' },
      ...lane,
    });
    add({ id: `${host.id}_be`, type: 'bpmn:EndEvent', name: 'Timed out', ...lane });
    link(`${host.id}_bf`, `${host.id}_b`, `${host.id}_be`);
  }
  const writer = rng.chance(0.5) ? take() : undefined;
  if (writer) {
    add({ id: `${writer.id}_d`, type: 'bpmn:DataObjectReference', name: 'Form data' });
    link(`${writer.id}_da`, writer.id, `${writer.id}_d`, 'association');
  }
  const reader = rng.chance(0.35) ? take() : undefined;
  if (reader) {
    add({ id: `${reader.id}_ds`, type: 'bpmn:DataStoreReference', name: 'Records' });
    link(`${reader.id}_dsa`, `${reader.id}_ds`, reader.id, 'association');
  }
  const noted = rng.chance(0.5) ? take() : undefined;
  if (noted) {
    add({ id: `${noted.id}_n`, type: 'bpmn:TextAnnotation', name: '', text: 'Check the policy first' });
    link(`${noted.id}_na`, `${noted.id}_n`, noted.id, 'association');
  }
  // A rework loop: a decision sends the work back to the step before it.
  const split = elements.find(
    (el) => el.type === 'bpmn:ExclusiveGateway' && flows.filter((f) => f.from === el.id).length > 1,
  );
  const before = split && flows.find((f) => f.to === split.id)?.from;
  if (split && before && rng.chance(0.4)) {
    flows.push({ id: `${split.id}_back`, from: split.id, to: before, kind: 'sequence', label: 'Redo' });
  }
  return { ...graph, elements, flows };
}
