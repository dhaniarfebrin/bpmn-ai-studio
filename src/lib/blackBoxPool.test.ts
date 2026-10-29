// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { diffGraphs, sameContainers } from './graphDiff';
import { normalizeRichGraph } from './richGraphNormalize';
import { applyGraphEditPlan } from './richGraphOps';
import type { RichGraph } from './richGraphSchema';
import * as skill from './skill';
import { validateGraphSemantics } from './semanticValidate';
import { blackBoxGraph as graph } from './testing/blackBoxGraph';

describe('black-box pools: schema, semantics, normalize', () => {
  it('the schema keeps blackBox on a pool', () => {
    expect(graph().pools?.map((pool) => pool.blackBox)).toEqual([undefined, true]);
  });

  it('semantics accept a message flow to a black box and reject lanes or elements inside one', () => {
    const errors = (g: RichGraph) =>
      validateGraphSemantics(normalizeRichGraph(g).graph).filter((i) => i.severity === 'error');
    expect(errors(graph())).toEqual([]);

    const withLane = graph({
      lanes: [
        { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' },
        { id: 'lane_in_box', name: 'Inside', order: 0, poolId: 'pool_client' },
      ],
    });
    expect(errors(withLane).map((i) => i.code)).toEqual(['black-box-content']);

    const withElement = graph({
      lanes: [
        { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' },
        { id: 'lane_in_box', name: 'Inside', order: 0, poolId: 'pool_client' },
      ],
      elements: [
        ...graph().elements,
        { id: 'X', type: 'bpmn:Task', name: 'Hidden', laneId: 'lane_in_box' },
      ],
    });
    expect(errors(withElement).map((i) => i.code)).toEqual(['black-box-content', 'black-box-content']);
  });

  it('normalize never adds a lane to a black box, even as the only lane-less pool', () => {
    const { graph: normalized } = normalizeRichGraph(graph({ pools: [{ id: 'pool_client', name: 'Client', blackBox: true }], lanes: [], elements: [], flows: [] }));
    expect(normalized.lanes ?? []).toEqual([]);
    const multi = normalizeRichGraph(graph()).graph;
    expect(multi.lanes?.map((lane) => lane.poolId)).toEqual(['pool_shop']);
  });

  it('a lane without a pool joins the first real pool, never a black box listed before it', () => {
    const { graph: normalized } = normalizeRichGraph(
      graph({
        pools: [
          { id: 'pool_client', name: 'Client', blackBox: true },
          { id: 'pool_shop', name: 'Shop' },
        ],
        lanes: [{ id: 'lane_sales', name: 'Sales', order: 0 }],
      }),
    );
    expect(normalized.lanes?.[0].poolId).toBe('pool_shop');
  });

  it('a graph whose only pool is a black box gets a pool for its own process, so the process is not named Client', () => {
    const input = graph({
      pools: [{ id: 'pool_client', name: 'Client', blackBox: true }],
      lanes: [{ id: 'lane_sales', name: 'Sales', order: 0 }],
      flows: [
        { id: 'F1', from: 'S', to: 'T', kind: 'sequence' },
        { id: 'M1', from: 'T', to: 'pool_client', kind: 'message' },
      ],
    });
    const { graph: normalized, warnings } = normalizeRichGraph(input);
    expect(normalized.pools?.map((pool) => [pool.name, pool.blackBox])).toEqual([
      ['Shop process', undefined],
      ['Client', true],
    ]);
    expect(normalized.lanes?.[0].poolId).toBe(normalized.pools?.[0].id);
    expect(warnings.map((w) => w.code)).toContain('missing-pool');
    expect(normalizeRichGraph(normalized).graph).toEqual(normalized);
    expect(validateGraphSemantics(normalized).filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('black-box pools: diff and ops', () => {
  it('a blackBox change is a container change', () => {
    const before = graph();
    const after = structuredClone(before);
    after.pools![1].blackBox = undefined;
    expect(sameContainers(before, after)).toBe(false);
    expect(diffGraphs(before, after).containersChanged).toBe(true);
    expect(sameContainers(before, structuredClone(before))).toBe(true);
  });

  it('create-pool and update-pool accept blackBox', () => {
    const base = graph({ pools: [{ id: 'pool_shop', name: 'Shop' }], flows: graph().flows.slice(0, 2) });
    const created = applyGraphEditPlan(base, {
      ops: [{ kind: 'create-pool', pool: { id: 'pool_client', name: 'Client', blackBox: true } }],
    });
    expect(created.pools?.[1]).toEqual({ id: 'pool_client', name: 'Client', blackBox: true });

    const flipped = applyGraphEditPlan(created, {
      ops: [{ kind: 'update-pool', id: 'pool_client', patch: { blackBox: false } }],
    });
    expect(flipped.pools?.[1].blackBox).toBe(false);
  });

  it('update-pool cannot turn a pool with lanes into a black box', () => {
    expect(() =>
      applyGraphEditPlan(graph(), {
        ops: [{ kind: 'update-pool', id: 'pool_shop', patch: { blackBox: true } }],
      }),
    ).toThrow(/black box/i);
  });

  it('update-pool names the lanes in the way, so the model can repair the plan', () => {
    expect(() =>
      applyGraphEditPlan(graph(), {
        ops: [{ kind: 'update-pool', id: 'pool_shop', patch: { blackBox: true } }],
      }),
    ).toThrow(/update-pool: pool pool_shop cannot become a black box: it has lanes/);
  });

  it('update-pool cannot hollow out the only process pool, which holds the steps without a lane', () => {
    // Stored without lanes: normalize would add a pool for the steps and the edit would silently move them.
    const single = graph({
      process: { id: 'P', name: 'Shop process', kind: 'collaboration' },
      pools: [{ id: 'pool_shop', name: 'Shop' }],
      lanes: undefined,
      elements: graph().elements.map((element) => ({ ...element, laneId: undefined })),
      flows: graph().flows.slice(0, 2),
    });
    const plan = { ops: [{ kind: 'update-pool' as const, id: 'pool_shop', patch: { blackBox: true } }] };

    expect(() => applyGraphEditPlan(single, plan)).toThrow(
      /update-pool: pool pool_shop cannot become a black box: it holds the process steps/,
    );
  });

  it('update-pool can turn an empty pool into a black box while another pool holds the steps', () => {
    const base = graph({
      pools: [
        { id: 'pool_shop', name: 'Shop' },
        { id: 'pool_client', name: 'Client' },
      ],
    });
    const next = applyGraphEditPlan(base, {
      ops: [{ kind: 'update-pool', id: 'pool_client', patch: { blackBox: true } }],
    });
    expect(next.pools?.[1].blackBox).toBe(true);
  });

  it('a lanes-only graph can gain a lone black-box pool; the process keeps its own pool', () => {
    const base = graph({
      pools: undefined,
      lanes: [{ id: 'lane_sales', name: 'Sales', order: 0 }],
      process: { id: 'P', name: 'Shop process', kind: 'process' },
      flows: graph().flows.slice(0, 2),
    });
    const next = applyGraphEditPlan(base, {
      ops: [{ kind: 'create-pool', pool: { id: 'pool_client', name: 'Client', blackBox: true } }],
    });
    const normalized = normalizeRichGraph(next).graph;
    expect(normalized.pools?.map((pool) => pool.name)).toEqual(['Shop process', 'Client']);
    expect(normalized.lanes?.[0].poolId).toBe(normalized.pools?.[0].id);
  });
});

describe('black-box pools: prompts', () => {
  it('the generator, editor and ops prompts describe a black-box pool', () => {
    for (const prompt of [skill.RICH_GRAPH_ANALYZE_PROMPT, skill.RICH_GRAPH_EDIT_PROMPT, skill.RICH_GRAPH_OPS_PROMPT]) {
      expect(prompt).toContain('"blackBox": true');
      expect(prompt).toContain('no lanes or elements');
    }
    expect(skill.RICH_GRAPH_OPS_PROMPT).toContain('pool patches may only set "name" and "blackBox"');
  });
});
