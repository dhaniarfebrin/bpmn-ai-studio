import { describe, expect, it } from 'vitest';
import { freezeOutOfScope } from './editScope';
import { parseRichGraph } from './richGraphParse';
import { stripForEdit } from './richGraphStrip';
import type { RichGraph } from './richGraphSchema';

function base(): RichGraph {
  return {
    version: 1,
    description: 'Order process.',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'collab', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'pool_a', name: 'Shop' }],
    lanes: [
      { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_a' },
      { id: 'lane_ops', name: 'Ops', order: 1, poolId: 'pool_a' },
    ],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'lane_sales' },
      {
        id: 'review',
        type: 'bpmn:UserTask',
        name: 'Review',
        laneId: 'lane_sales',
        description: 'Checks the order.',
        attributes: { assignee: 'Clerk', custom: { cost: 3 } },
      },
      { id: 'ship', type: 'bpmn:ServiceTask', name: 'Ship', laneId: 'lane_ops' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'lane_ops' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'review', kind: 'sequence' },
      { id: 'f2', from: 'review', to: 'ship', kind: 'sequence' },
      { id: 'f3', from: 'ship', to: 'end', kind: 'sequence' },
    ],
  };
}

// What a full-graph model reply looks like: descriptions and custom
// attributes were stripped before the model saw the graph.
function modelReply(): RichGraph {
  const reply = base();
  const review = reply.elements.find((element) => element.id === 'review')!;
  delete review.description;
  review.attributes = { assignee: 'Clerk' };
  return reply;
}

const named = (graph: RichGraph, id: string) =>
  graph.elements.find((element) => element.id === id)?.name;

describe('freezeOutOfScope', () => {
  it('reverts an out-of-scope rename and keeps the in-scope one', () => {
    const result = modelReply();
    result.elements.find((element) => element.id === 'review')!.name = 'Inspect';
    result.elements.find((element) => element.id === 'ship')!.name = 'Dispatch';

    const { graph, frozen } = freezeOutOfScope(base(), result, { elements: ['review'], containers: false }, []);

    expect(named(graph, 'review')).toBe('Inspect');
    expect(named(graph, 'ship')).toBe('Ship');
    expect(frozen).toEqual(['ship']);
  });

  it('reverts lane and type drift on an out-of-scope element', () => {
    const result = modelReply();
    const ship = result.elements.find((element) => element.id === 'ship')!;
    ship.laneId = 'lane_sales';
    ship.type = 'bpmn:UserTask';

    const { graph, frozen } = freezeOutOfScope(base(), result, { elements: [], containers: false }, []);

    const restored = graph.elements.find((element) => element.id === 'ship')!;
    expect(restored.laneId).toBe('lane_ops');
    expect(restored.type).toBe('bpmn:ServiceTask');
    expect(frozen).toEqual(['ship']);
  });

  it('restores stripped descriptions without reporting them as frozen', () => {
    const { graph, frozen } = freezeOutOfScope(base(), modelReply(), { elements: [], containers: false }, []);
    const review = graph.elements.find((element) => element.id === 'review')!;
    expect(review.description).toBe('Checks the order.');
    expect(review.attributes).toEqual({ assignee: 'Clerk', custom: { cost: 3 } });
    expect(frozen).toEqual([]);
  });

  it('keeps new elements and removals', () => {
    const result = modelReply();
    result.elements = result.elements.filter((element) => element.id !== 'ship');
    result.elements.push({ id: 'pack', type: 'bpmn:ManualTask', name: 'Pack', laneId: 'lane_ops' });

    const { graph } = freezeOutOfScope(base(), result, { elements: ['pack'], containers: false }, []);

    expect(graph.elements.map((element) => element.id)).toEqual(['start', 'review', 'end', 'pack']);
  });

  it('reverts container changes when containers is false', () => {
    const result = modelReply();
    result.pools![0].name = 'Store';
    result.lanes![1].name = 'Logistics';
    result.process.name = 'Checkout';

    const { graph, frozen } = freezeOutOfScope(base(), result, { elements: [], containers: false }, []);

    expect(graph.pools).toEqual(base().pools);
    expect(graph.lanes).toEqual(base().lanes);
    expect(graph.process).toEqual(base().process);
    expect(frozen).toEqual(['pool_a', 'lane_ops', 'collab']);
  });

  it('does not report the implicit pool the parser adds to a lanes-only graph', () => {
    const lanesOnly = base();
    delete lanesOnly.pools;
    lanesOnly.process.kind = 'process';
    for (const lane of lanesOnly.lanes!) delete lane.poolId;
    // A no-op model reply, read back like a real one.
    const result = parseRichGraph(JSON.stringify(stripForEdit(lanesOnly)));
    expect(result.pools?.length).toBe(1);

    const { graph, frozen } = freezeOutOfScope(lanesOnly, result, { elements: [], containers: false }, []);

    expect(graph.pools).toBeUndefined();
    expect(graph.process.kind).toBe('process');
    expect(frozen).toEqual([]);
  });

  it('keeps a new lane an in-scope element needs', () => {
    const result = modelReply();
    result.lanes!.push({ id: 'lane_legal', name: 'Legal', order: 2, poolId: 'pool_a' });
    result.elements.find((element) => element.id === 'review')!.laneId = 'lane_legal';

    const { graph } = freezeOutOfScope(base(), result, { elements: ['review'], containers: false }, []);

    expect(graph.lanes?.map((lane) => lane.id)).toEqual(['lane_sales', 'lane_ops', 'lane_legal']);
    expect(graph.elements.find((element) => element.id === 'review')?.laneId).toBe('lane_legal');
  });

  it('drops a dangling poolId from a kept lane when the base has no pools', () => {
    const lanesOnly = base();
    delete lanesOnly.pools;
    lanesOnly.process.kind = 'process';
    for (const lane of lanesOnly.lanes!) delete lane.poolId;
    const reply = stripForEdit(lanesOnly);
    reply.lanes!.push({ id: 'lane_legal', name: 'Legal', order: 2 });
    reply.elements.push({ id: 'check', type: 'bpmn:UserTask', name: 'Check', laneId: 'lane_legal' });
    const result = parseRichGraph(JSON.stringify(reply));
    expect(result.lanes?.find((lane) => lane.id === 'lane_legal')?.poolId).toBe('pool_default');

    const { graph } = freezeOutOfScope(lanesOnly, result, { elements: ['check'], containers: false }, []);

    expect(graph.pools).toBeUndefined();
    expect(graph.lanes?.find((lane) => lane.id === 'lane_legal')).toEqual({ id: 'lane_legal', name: 'Legal', order: 2 });
  });

  it('only the lock keeps a lane name under containers true', () => {
    const result = modelReply();
    result.lanes![1].name = 'Logistics';
    const scope = { elements: [], containers: true };

    expect(freezeOutOfScope(base(), result, scope, []).graph.lanes![1].name).toBe('Logistics');
    const locked = freezeOutOfScope(base(), result, scope, ['lane_ops']);
    expect(locked.graph.lanes![1].name).toBe('Ops');
    expect(locked.frozen).toEqual(['lane_ops']);
  });

  it('keeps container changes when containers is true', () => {
    const result = modelReply();
    result.pools![0].name = 'Store';

    const { graph, frozen } = freezeOutOfScope(base(), result, { elements: [], containers: true }, []);

    expect(graph.pools![0].name).toBe('Store');
    expect(frozen).toEqual([]);
  });

  it('reverts a locked name unless it is in scope', () => {
    const result = modelReply();
    result.pools![0].name = 'Store';
    result.lanes![0].name = 'Front desk';

    const { graph, frozen } = freezeOutOfScope(
      base(),
      result,
      { elements: ['lane_sales'], containers: true },
      ['pool_a', 'lane_sales'],
    );

    expect(graph.pools![0].name).toBe('Shop');
    expect(graph.lanes![0].name).toBe('Front desk');
    expect(frozen).toEqual(['pool_a']);
  });

  it('is a no-op without a scope', () => {
    const result = modelReply();
    result.elements.find((element) => element.id === 'ship')!.name = 'Dispatch';

    const outcome = freezeOutOfScope(base(), result, undefined, ['ship']);

    expect(outcome.graph).toBe(result);
    expect(outcome.frozen).toEqual([]);
  });

  it('does not mutate its inputs', () => {
    const result = modelReply();
    result.elements.find((element) => element.id === 'ship')!.name = 'Dispatch';
    const snapshot = structuredClone(result);
    freezeOutOfScope(base(), result, { elements: [], containers: false }, []);
    expect(result).toEqual(snapshot);
  });

  it('does not count engine data merged back into the result as a change the model made', () => {
    const stored = base();
    stored.process.processId = 'loan_process';
    stored.pools![0].processId = 'shop_process';
    stored.pools![0].ext = { attrs: { 'x:note': 'kept' } };
    stored.pools![0].processExt = { attrs: { 'x:proc': 'kept' } };
    // The model saw the graph without those slots; the merge puts them back before the freeze.
    const result = structuredClone(stored);
    const outcome = freezeOutOfScope(stored, result, { elements: ['review'], containers: false }, []);
    expect(outcome.frozen).toEqual([]);
    expect(outcome.graph.process.processId).toBe('loan_process');
  });
});
