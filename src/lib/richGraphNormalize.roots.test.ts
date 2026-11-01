import { describe, expect, it } from 'vitest';
import type { RichGraph } from './richGraphSchema';
import { normalizeRichGraph } from './richGraphNormalize';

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

const codes = (g: RichGraph) => normalizeRichGraph(g).warnings.map((w) => w.code);

describe('id renames are reported', () => {
  it('lists an element that yielded its id to a root element', () => {
    const g = graph({
      messages: [{ id: 'pack_order', name: 'Order' }],
      elements: [{ id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack order', laneId: 'L1' }],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.elements[0].id).toBe('pack_order_2');
    expect(out.graph.messages?.[0].id).toBe('pack_order');
    expect(out.renames).toEqual([{ from: 'pack_order', to: 'pack_order_2' }]);
  });

  it('lists the later of two elements that share an id', () => {
    const g = graph({
      elements: [
        { id: 'x', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1' },
        { id: 'x', type: 'bpmn:UserTask', name: 'Pack', laneId: 'L1' },
      ],
    });
    expect(normalizeRichGraph(g).renames).toEqual([{ from: 'x', to: 'x_2' }]);
  });

  it('reports no rename for a clean graph', () => {
    const g = graph({ elements: [{ id: 'a', type: 'bpmn:UserTask', name: 'A', laneId: 'L1' }] });
    expect(normalizeRichGraph(g).renames).toEqual([]);
  });
});

describe('a ref to a root that does not exist creates the root', () => {
  it('creates a message for a send task, named from the task, else from the ref', () => {
    const g = graph({
      elements: [
        { id: 'notify', type: 'bpmn:SendTask', name: 'Notify', laneId: 'L1', ref: 'order_msg' },
        { id: 'plain', type: 'bpmn:SendTask', name: '', laneId: 'L1', ref: 'ship_note' },
      ],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.messages).toEqual([
      { id: 'order_msg', name: 'Notify' },
      { id: 'ship_note', name: 'Ship note' },
    ]);
    expect(out.graph.elements[0].ref).toBe('order_msg');
    expect(out.warnings.map((w) => w.code)).toContain('ref-created');
    expect(out.warnings.map((w) => w.code)).not.toContain('ref-invalid');
  });

  it('names a message flow root from the flow label', () => {
    const g = graph({
      pools: [
        { id: 'A', name: 'A' },
        { id: 'B', name: 'B' },
      ],
      lanes: [
        { id: 'LA', name: 'a', order: 0, poolId: 'A' },
        { id: 'LB', name: 'b', order: 0, poolId: 'B' },
      ],
      elements: [
        { id: 's', type: 'bpmn:SendTask', name: 'Send', laneId: 'LA' },
        { id: 'r', type: 'bpmn:ReceiveTask', name: 'Receive', laneId: 'LB' },
      ],
      flows: [{ id: 'm1', from: 's', to: 'r', kind: 'message', label: 'Invoice', ref: 'inv' }],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.messages).toEqual([{ id: 'inv', name: 'Invoice' }]);
    expect(out.graph.flows[0].ref).toBe('inv');
  });

  it('creates a signal, an error and an escalation in their own lists', () => {
    const g = graph({
      elements: [
        { id: 'sig', type: 'bpmn:IntermediateCatchEvent', name: 'Wait stock', laneId: 'L1', eventDefinition: 'signal', ref: 'stock' },
        { id: 'err', type: 'bpmn:EndEvent', name: 'Fail', laneId: 'L1', eventDefinition: 'error', ref: 'boom' },
        { id: 'esc', type: 'bpmn:IntermediateThrowEvent', name: 'Raise', laneId: 'L1', eventDefinition: 'escalation', ref: 'up' },
      ],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.signals?.map((r) => r.id)).toEqual(['stock']);
    expect(out.graph.errors?.map((r) => r.id)).toEqual(['boom']);
    expect(out.graph.escalations?.map((r) => r.id)).toEqual(['up']);
    expect(out.graph.signals?.[0].name).toBe('Wait stock');
    expect(out.warnings.some((w) => w.code === 'ref-invalid')).toBe(false);
  });

  it('shares one root between two owners of the same ref', () => {
    const g = graph({
      elements: [
        { id: 'a', type: 'bpmn:SendTask', name: 'A', laneId: 'L1', ref: 'm' },
        { id: 'b', type: 'bpmn:ReceiveTask', name: 'B', laneId: 'L1', ref: 'm' },
      ],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.messages).toHaveLength(1);
    expect(out.graph.elements.map((e) => e.ref)).toEqual(['m', 'm']);
  });

  it('never gives the root the id of an element, and repoints the ref', () => {
    const g = graph({
      elements: [{ id: 'Order', type: 'bpmn:SendTask', name: 'Order', laneId: 'L1', ref: 'Order' }],
    });
    const out = normalizeRichGraph(g);
    const root = out.graph.messages?.[0];
    expect(root?.id).toBe('Message_Order');
    expect(out.graph.elements[0].id).toBe('Order');
    expect(out.graph.elements[0].ref).toBe('Message_Order');
    expect(root?.name).toBe('Order');
  });

  it('never gives the root a process id, a pool id or a lane id', () => {
    const g = graph({
      process: { id: 'Process_1', name: 'P', kind: 'process', processId: 'order_flow' },
      elements: [
        { id: 'a', type: 'bpmn:SendTask', name: 'A', laneId: 'L1', ref: 'order_flow' },
        { id: 'b', type: 'bpmn:SendTask', name: 'B', laneId: 'L1', ref: 'L1' },
      ],
    });
    const out = normalizeRichGraph(g);
    const ids = out.graph.messages?.map((r) => r.id) ?? [];
    expect(ids).toEqual(['Message_order_flow', 'Message_L1']);
    expect(out.graph.elements.map((e) => e.ref)).toEqual(ids);
  });

  it('makes a valid XML id out of a ref that is not one', () => {
    const g = graph({
      elements: [{ id: 'a', type: 'bpmn:SendTask', name: 'Send', laneId: 'L1', ref: '1 bad ref!' }],
    });
    const out = normalizeRichGraph(g);
    const id = out.graph.messages?.[0].id ?? '';
    expect(id).toMatch(/^[A-Za-z_][\w.-]*$/);
    expect(out.graph.elements[0].ref).toBe(id);
  });

  it('keeps dropping a ref of the wrong kind', () => {
    const g = graph({
      signals: [{ id: 'sig1', name: 'Sig' }],
      elements: [{ id: 'a', type: 'bpmn:SendTask', name: 'A', laneId: 'L1', ref: 'sig1' }],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.elements[0].ref).toBeUndefined();
    expect(out.graph.messages ?? []).toEqual([]);
    expect(out.warnings.map((w) => w.code)).toContain('ref-invalid');
  });

  it('keeps dropping a ref on an owner that cannot carry one', () => {
    const g = graph({
      elements: [{ id: 'a', type: 'bpmn:UserTask', name: 'A', laneId: 'L1', ref: 'whatever' }],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.elements[0].ref).toBeUndefined();
    expect(out.graph.messages ?? []).toEqual([]);
    expect(out.warnings.map((w) => w.code)).toContain('ref-invalid');
  });

  it('leaves an existing root alone', () => {
    const g = graph({
      messages: [{ id: 'm', name: 'Existing' }],
      elements: [{ id: 'a', type: 'bpmn:SendTask', name: 'A', laneId: 'L1', ref: 'm' }],
    });
    const out = normalizeRichGraph(g);
    expect(out.graph.messages).toEqual([{ id: 'm', name: 'Existing' }]);
    expect(out.warnings.map((w) => w.code)).not.toContain('ref-created');
  });
});

describe('a second pass changes nothing', () => {
  const cases: Record<string, RichGraph> = {
    'id collision with a root': graph({
      messages: [{ id: 'pack_order', name: 'Order' }],
      elements: [{ id: 'pack_order', type: 'bpmn:UserTask', name: 'Pack', laneId: 'L1' }],
    }),
    'duplicate element ids': graph({
      elements: [
        { id: 'x', type: 'bpmn:StartEvent', name: 'S', laneId: 'L1' },
        { id: 'x', type: 'bpmn:UserTask', name: 'P', laneId: 'L1' },
      ],
    }),
    'created root': graph({
      elements: [
        { id: 'Order', type: 'bpmn:SendTask', name: 'Order', laneId: 'L1', ref: 'Order' },
        { id: 'b', type: 'bpmn:EndEvent', name: 'B', laneId: 'L1', eventDefinition: 'error', ref: 'boom' },
      ],
    }),
    'wrong-kind ref': graph({
      signals: [{ id: 's', name: 'S' }],
      elements: [{ id: 'a', type: 'bpmn:SendTask', name: 'A', laneId: 'L1', ref: 's' }],
    }),
  };
  for (const [name, input] of Object.entries(cases)) {
    it(name, () => {
      const first = normalizeRichGraph(input);
      const second = normalizeRichGraph(first.graph);
      expect(second.graph).toEqual(first.graph);
      expect(second.renames).toEqual([]);
      expect(second.warnings).toEqual([]);
    });
  }
  it('codes of the first pass are known', () => {
    expect(codes(cases['created root'])).toContain('ref-created');
  });
});
