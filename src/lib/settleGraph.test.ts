import { describe, expect, it } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { settleGraph } from './settleGraph';

const stamp = '2026-01-01T00:00:00.000Z';

function graph(over: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: 'p', editHistory: [] },
    process: { id: 'Process_1', name: 'P', kind: 'process' },
    lanes: [{ id: 'L1', name: 'Staff', order: 0 }],
    elements: [],
    flows: [],
    ...over,
  };
}

describe('settleGraph', () => {
  it('returns the renamed task as a form move', () => {
    const out = settleGraph(
      graph({
        messages: [{ id: 'pack_order', name: 'Order' }],
        elements: [{ id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack', laneId: 'L1' }],
      }),
    );
    expect(out.graph.elements[0].id).toBe('pack_order_2');
    expect(out.taskMoves).toEqual([{ from: 'pack_order', to: 'pack_order_2' }]);
  });

  it('moves nothing when the renamed element is not a User Task', () => {
    const out = settleGraph(
      graph({
        messages: [{ id: 'pack', name: 'Order' }],
        elements: [{ id: 'pack', type: 'bpmn:ServiceTask', name: 'Pack', laneId: 'L1' }],
      }),
    );
    expect(out.taskMoves).toEqual([]);
  });

  it('moves nothing when a User Task still has the old id', () => {
    const out = settleGraph(
      graph({
        elements: [
          { id: 'x', type: 'bpmn:UserTask', name: 'First', laneId: 'L1' },
          { id: 'x', type: 'bpmn:UserTask', name: 'Second', laneId: 'L1' },
        ],
      }),
    );
    expect(out.graph.elements.map((e) => e.id)).toEqual(['x', 'x_2']);
    expect(out.taskMoves).toEqual([]);
  });

  it('gives a root created on a Camunda 8 diagram its engine placeholders', () => {
    const out = settleGraph(
      graph({
        target: 'c8',
        elements: [
          { id: 'catch', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', laneId: 'L1', eventDefinition: 'message', ref: 'paid' },
        ],
      }),
    );
    expect(out.graph.messages?.map((m) => m.id)).toEqual(['paid']);
    expect(out.graph.elements[0].ref).toBe('paid');
    // Zeebe needs a correlation key on the message of a catch event: the created root got one.
    expect(JSON.stringify(out.graph.messages?.[0].ext)).toContain('zeebe:Subscription');
    // Nothing is left for a second placeholder pass to fill.
    expect(settleGraph(out.graph).graph).toEqual(out.graph);
  });
});
