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

  it('rejects a lone create-pool on a lanes-only graph', () => {
    const lanesOnly = { ...graph(), pools: undefined, process: { id: 'p', name: 'Order', kind: 'process' as const } };
    for (const lane of lanesOnly.lanes!) delete lane.poolId;
    expect(() =>
      apply([{ kind: 'create-pool', pool: { id: 'pool_c', name: 'Client' } }], lanesOnly),
    ).toThrow(/poolId/);
  });

  it('adds a second pool to a lanes-only graph when the plan places every lane', () => {
    const lanesOnly = { ...graph(), pools: undefined, process: { id: 'p', name: 'Order', kind: 'process' as const } };
    for (const lane of lanesOnly.lanes!) delete lane.poolId;
    const next = apply(
      [
        { kind: 'create-pool', pool: { id: 'pool_main', name: 'Order' } },
        ...lanesOnly.lanes!.map((lane) => ({ kind: 'update-lane', id: lane.id, patch: { poolId: 'pool_main' } })),
        { kind: 'create-pool', pool: { id: 'pool_c', name: 'Client' } },
      ],
      lanesOnly,
    );
    expect(next.pools?.map((pool) => pool.id)).toEqual(['pool_main', 'pool_c']);
    expect(next.lanes?.every((lane) => lane.poolId === 'pool_main')).toBe(true);
  });

  it('moves a lane to the top and shifts its siblings', () => {
    const next = apply([{ kind: 'update-lane', id: 'lane_ops', patch: { order: 0 } }]);
    // The lane array order is not meaningful: graphToXml sorts lanes by `order`.
    const shop = (next.lanes ?? []).filter((lane) => lane.poolId === 'pool_a').sort((a, b) => a.order - b.order);
    expect(shop.map((lane) => [lane.id, lane.order])).toEqual([
      ['lane_ops', 0],
      ['lane_sales', 1],
    ]);
  });

  // lane_zeta sorts after lane_sales by id, so a tie would put it second.
  it('moves a lane whose id sorts last to the top', () => {
    const next = apply([
      { kind: 'create-lane', lane: { id: 'lane_zeta', name: 'Zeta', order: 2, poolId: 'pool_a' } },
      { kind: 'update-lane', id: 'lane_zeta', patch: { order: 0 } },
    ]);
    // The lane array order is not meaningful: graphToXml sorts lanes by `order`.
    const shop = (next.lanes ?? []).filter((lane) => lane.poolId === 'pool_a').sort((a, b) => a.order - b.order);
    expect(shop.map((lane) => lane.id)).toEqual(['lane_zeta', 'lane_sales', 'lane_ops']);
  });

  it('inserts a new lane at a taken order', () => {
    const next = apply([
      { kind: 'create-lane', lane: { id: 'lane_zeta', name: 'Zeta', order: 0, poolId: 'pool_a' } },
    ]);
    // The lane array order is not meaningful: graphToXml sorts lanes by `order`.
    const shop = (next.lanes ?? []).filter((lane) => lane.poolId === 'pool_a').sort((a, b) => a.order - b.order);
    expect(shop.map((lane) => lane.id)).toEqual(['lane_zeta', 'lane_sales', 'lane_ops']);
  });

  it('rejects a lane parent cycle or self-parent', () => {
    expect(() => apply([{ kind: 'update-lane', id: 'lane_ops', patch: { parentLaneId: 'lane_ops' } }])).toThrow(/cycle/);
    expect(() =>
      apply([
        { kind: 'update-lane', id: 'lane_ops', patch: { parentLaneId: 'lane_sales' } },
        { kind: 'update-lane', id: 'lane_sales', patch: { parentLaneId: 'lane_ops' } },
      ]),
    ).toThrow(/cycle/);
  });

  it('moves child lanes with their parent to another pool', () => {
    const next = apply([
      { kind: 'update-lane', id: 'lane_ops', patch: { parentLaneId: 'lane_sales' } },
      { kind: 'update-lane', id: 'lane_sales', patch: { poolId: 'pool_b' } },
    ]);
    const ops = next.lanes?.find((lane) => lane.id === 'lane_ops');
    expect(ops?.poolId).toBe('pool_b');
    expect(ops?.parentLaneId).toBe('lane_sales');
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

describe('ids the model cannot see', () => {
  const withProcessIds = (): RichGraph => ({
    ...graph(),
    pools: [
      { id: 'pool_a', name: 'Shop', processId: 'loan_process' },
      { id: 'pool_b', name: 'Bank' },
    ],
    definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg_1', name: 'm' }] },
  });

  it('refuses a pool, lane, element or flow whose id is a process id or a root element id', () => {
    for (const id of ['loan_process', 'Msg_1']) {
      expect(() => apply([{ kind: 'create-pool', pool: { id, name: 'X', blackBox: true } }], withProcessIds())).toThrow(/duplicate id/);
      expect(() => apply([{ kind: 'create-lane', lane: { id, name: 'X', order: 5, poolId: 'pool_a' } }], withProcessIds())).toThrow(/duplicate id/);
      expect(() => apply([{ kind: 'create-element', element: { id, type: 'bpmn:Task', name: 'X', laneId: 'lane_sales' } }], withProcessIds())).toThrow(/duplicate element/);
      expect(() => apply([{ kind: 'create-flow', flow: { id, from: 'start', to: 'task', kind: 'sequence' } }], withProcessIds())).toThrow(/duplicate flow/);
    }
  });

  it('keeps the process id of a pool the model did not touch', () => {
    const next = apply([{ kind: 'update-pool', id: 'pool_a', patch: { name: 'Store' } }], withProcessIds());
    expect(next.pools?.[0]).toMatchObject({ name: 'Store', processId: 'loan_process' });
  });
});

