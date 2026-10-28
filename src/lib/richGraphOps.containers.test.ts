import { describe, expect, it } from 'vitest';
import { applyGraphEditPlan, parseGraphEditPlan, type GraphEditPlan } from './richGraphOps';
import type { RichGraph } from './richGraphSchema';

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Two pools.',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'collab', name: 'Order', kind: 'collaboration' },
    pools: [
      { id: 'pool_a', name: 'Shop' },
      { id: 'pool_b', name: 'Bank' },
    ],
    lanes: [
      { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_a' },
      { id: 'lane_ops', name: 'Ops', order: 1, poolId: 'pool_a' },
      { id: 'lane_bank', name: 'Bank', order: 0, poolId: 'pool_b' },
    ],
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'lane_sales' },
      { id: 'task', type: 'bpmn:UserTask', name: 'Take order', laneId: 'lane_sales' },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'lane_sales' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'task', kind: 'sequence' },
      { id: 'f2', from: 'task', to: 'end', kind: 'sequence' },
    ],
  };
}

const apply = (ops: unknown[], base = graph()) =>
  applyGraphEditPlan(base, { ops } as GraphEditPlan);

describe('container edit-plan ops', () => {
  it('creates a pool and marks the process a collaboration', () => {
    const base = { ...graph(), pools: undefined, lanes: undefined, process: { id: 'p', name: 'Order', kind: 'process' as const } };
    for (const element of base.elements) delete element.laneId;
    const next = apply([{ kind: 'create-pool', pool: { id: 'pool_c', name: 'Client' } }], base);
    expect(next.pools?.map((pool) => pool.name)).toEqual(['Client']);
    expect(next.process.kind).toBe('collaboration');
  });

  it('renames a pool', () => {
    const next = apply([{ kind: 'update-pool', id: 'pool_b', patch: { name: 'Lender' } }]);
    expect(next.pools?.find((pool) => pool.id === 'pool_b')?.name).toBe('Lender');
  });

  it('removes a pool without lanes', () => {
    const next = apply([
      { kind: 'update-lane', id: 'lane_bank', patch: { poolId: 'pool_a' } },
      { kind: 'remove-pool', id: 'pool_b' },
    ]);
    expect(next.pools?.map((pool) => pool.id)).toEqual(['pool_a']);
  });

  it('creates, updates and removes lanes', () => {
    const next = apply([
      { kind: 'create-lane', lane: { id: 'lane_legal', name: 'Legal', order: 2, poolId: 'pool_a' } },
      { kind: 'update-lane', id: 'lane_sales', patch: { name: 'Front desk', order: 3 } },
      { kind: 'remove-lane', id: 'lane_ops' },
    ]);
    const lanes = next.lanes ?? [];
    expect(lanes.map((lane) => lane.id)).toContain('lane_legal');
    expect(lanes.find((lane) => lane.id === 'lane_sales')?.name).toBe('Front desk');
    expect(lanes.some((lane) => lane.id === 'lane_ops')).toBe(false);
  });

  it('nests a lane under a parent lane', () => {
    const next = apply([{ kind: 'update-lane', id: 'lane_ops', patch: { parentLaneId: 'lane_sales' } }]);
    expect(next.lanes?.find((lane) => lane.id === 'lane_ops')?.parentLaneId).toBe('lane_sales');
  });

  it('renames the process', () => {
    const next = apply([{ kind: 'update-process', patch: { name: 'Checkout' } }]);
    expect(next.process.name).toBe('Checkout');
  });

  it('rejects removing a pool that still has lanes', () => {
    expect(() => apply([{ kind: 'remove-pool', id: 'pool_b' }])).toThrow(/lanes/);
  });

  it('rejects removing a lane that elements use', () => {
    expect(() => apply([{ kind: 'remove-lane', id: 'lane_sales' }])).toThrow(/lane_sales/);
  });

  it('rejects duplicate container ids', () => {
    expect(() => apply([{ kind: 'create-pool', pool: { id: 'pool_a', name: 'Again' } }])).toThrow(/duplicate/);
    expect(() =>
      apply([{ kind: 'create-lane', lane: { id: 'task', name: 'Clash', order: 0, poolId: 'pool_a' } }]),
    ).toThrow(/duplicate/);
  });

  it('rejects an unknown pool or lane', () => {
    expect(() =>
      apply([{ kind: 'create-lane', lane: { id: 'lane_x', name: 'X', order: 0, poolId: 'pool_zz' } }]),
    ).toThrow(/pool_zz/);
    expect(() => apply([{ kind: 'update-lane', id: 'lane_ops', patch: { poolId: 'pool_zz' } }])).toThrow(/pool_zz/);
    expect(() => apply([{ kind: 'update-pool', id: 'pool_zz', patch: { name: 'X' } }])).toThrow(/pool_zz/);
    expect(() => apply([{ kind: 'remove-lane', id: 'lane_zz' }])).toThrow(/lane_zz/);
  });

  it('rejects patch fields outside the typed shape', () => {
    expect(() => apply([{ kind: 'update-pool', id: 'pool_a', patch: { id: 'pool_x' } }])).toThrow(/id/);
    expect(() => apply([{ kind: 'update-process', patch: { kind: 'process' } }])).toThrow(/kind/);
  });

  it('still rejects an unknown op kind', () => {
    expect(() => apply([{ kind: 'rename-everything' }])).toThrow(/Unsupported/);
  });

  it('applies a mixed plan all-or-nothing', () => {
    const base = graph();
    const before = structuredClone(base);
    expect(() =>
      apply(
        [
          { kind: 'update-pool', id: 'pool_a', patch: { name: 'Store' } },
          { kind: 'update-element', id: 'task', patch: { name: 'Ship order' } },
          { kind: 'remove-lane', id: 'lane_sales' },
        ],
        base,
      ),
    ).toThrow();
    expect(base).toEqual(before);
  });
});

describe('parseGraphEditPlan scope', () => {
  it('keeps a well-formed scope on the full-graph fallback', () => {
    expect(
      parseGraphEditPlan('{"needsFullGraph":true,"scope":{"elements":["task"],"containers":false}}'),
    ).toEqual({ needsFullGraph: true, scope: { elements: ['task'], containers: false } });
  });

  it('drops a malformed scope, so nothing is frozen', () => {
    expect(parseGraphEditPlan('{"needsFullGraph":true,"scope":{"elements":"task"}}')).toEqual({
      needsFullGraph: true,
    });
    expect(parseGraphEditPlan('{"needsFullGraph":true}')).toEqual({ needsFullGraph: true });
  });
});
