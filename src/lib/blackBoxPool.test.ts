// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import { alignContainerIds } from './containerIds';
import { diffGraphs, sameContainers } from './graphDiff';
import { graphToXml } from './graphToXml';
import { withProcessPool } from './richGraphBlackBox';
import { normalizeRichGraph } from './richGraphNormalize';
import { applyGraphEditPlan } from './richGraphOps';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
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

// What a manual canvas edit would find: the stored graph, rendered, re-imported and aligned.
async function liveFrom(stored: RichGraph): Promise<RichGraph> {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(stored).graph));
  return alignContainerIds((await importBpmnXml(xml, 'canvas.bpmn')).graph, stored);
}

describe('black-box pools: the pool for the process is stored, not only rendered', () => {
  const lanesOnly = () =>
    graph({
      pools: undefined,
      lanes: [{ id: 'lane_sales', name: 'Sales', order: 0 }],
      process: { id: 'P', name: 'Shop process', kind: 'process' },
      flows: graph().flows.slice(0, 2),
    });
  const addClient = { kind: 'create-pool' as const, pool: { id: 'pool_client', name: 'Client', blackBox: true } };

  it('create-pool with blackBox on a lanes-only graph stores the process pool and puts the lanes in it', () => {
    const next = applyGraphEditPlan(lanesOnly(), { ops: [addClient] });
    expect(next.pools).toEqual([{ id: 'Pool_P', name: 'Shop process' }, { id: 'pool_client', name: 'Client', blackBox: true }]);
    expect(next.lanes?.map((lane) => lane.poolId)).toEqual(['Pool_P']);
    // Stored unnormalized otherwise: nothing else was repaired into the result.
    expect(next.process.kind).toBe('collaboration');
    expect(normalizeRichGraph(next).warnings.map((w) => w.code)).not.toContain('missing-pool');
  });

  it('the first manual canvas edit after that finds the same containers, so nothing reconciles as a container change', async () => {
    const stored = applyGraphEditPlan(lanesOnly(), { ops: [addClient] });
    const live = await liveFrom(stored);
    expect(sameContainers(stored, live)).toBe(true);
    expect(diffGraphs(stored, live).containersChanged).toBe(false);
  });

  it('a graph without any lane gets the same pool, and the canvas shows exactly the stored pools', async () => {
    const bare = graph({
      pools: undefined,
      lanes: undefined,
      process: { id: 'P', name: 'Shop process', kind: 'process' },
      elements: graph().elements.map((element) => ({ ...element, laneId: undefined })),
      flows: graph().flows.slice(0, 2),
    });
    const stored = applyGraphEditPlan(bare, { ops: [addClient] });
    expect(stored.pools?.map((pool) => pool.name)).toEqual(['Shop process', 'Client']);
    // The unnamed lane normalize adds for any lane-less pool stays render-only, as for a plain pool.
    // The import also records the id of the process behind each pool (`processId`). A stored pool
    // that has none gets the id the renderer derived from the pool's own, and the import reads it back.
    const live = (await liveFrom(stored)).pools;
    expect(live).toEqual(stored.pools?.map((pool) => (pool.blackBox ? pool : { ...pool, processId: `Process_${pool.id}` })));
  });

  it('a pool id that is taken gets a free one, and a graph that already has a process pool is left alone', () => {
    const taken = lanesOnly();
    taken.elements.push({ id: 'Pool_P', type: 'bpmn:Task', name: 'Odd', laneId: 'lane_sales' });
    expect(applyGraphEditPlan(taken, { ops: [addClient] }).pools?.[0].id).toBe('Pool_P_2');

    const withShop = applyGraphEditPlan(graph(), {
      ops: [{ kind: 'create-pool', pool: { id: 'pool_bank', name: 'Bank', blackBox: true } }],
    });
    expect(withShop.pools?.map((pool) => pool.id)).toEqual(['pool_shop', 'pool_client', 'pool_bank']);
  });

  it('a full edit that returns that shape is stored with the pool too', () => {
    const full = graph({ pools: [{ id: 'pool_client', name: 'Client', blackBox: true }], lanes: [{ id: 'lane_sales', name: 'Sales', order: 0 }] });
    const stored = withProcessPool(full);
    expect(stored.pools?.map((pool) => pool.name)).toEqual(['Shop process', 'Client']);
    expect(stored.lanes?.[0].poolId).toBe('Pool_P');
    expect(full.pools).toHaveLength(1);
    expect(withProcessPool(stored)).toBe(stored);
    expect(withProcessPool(graph({ pools: [{ id: 'pool_client', name: 'Client', blackBox: true }], lanes: [], elements: [], flows: [] }))).toMatchObject({ pools: [{ id: 'pool_client' }] });
  });

  it('a lane whose pool does not exist joins the added process pool, never keeps the dangling id', () => {
    const full = graph({
      pools: [{ id: 'pool_client', name: 'Client', blackBox: true }],
      lanes: [
        { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_gone' },
        { id: 'lane_ops', name: 'Ops', order: 1 },
      ],
    });
    const stored = withProcessPool(full);
    const poolIds = new Set(stored.pools?.map((pool) => pool.id));
    expect(stored.lanes?.map((lane) => lane.poolId)).toEqual(['Pool_P', 'Pool_P']);
    expect(stored.lanes?.every((lane) => lane.poolId !== undefined && poolIds.has(lane.poolId))).toBe(true);
    expect(full.lanes?.[0].poolId).toBe('pool_gone');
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

describe('reconcile keeps the process ids of the stored graph', () => {
  const stored = () =>
    graph({
      pools: [
        { id: 'pool_shop', name: 'Shop', processId: 'loan_process' },
        { id: 'pool_client', name: 'Client', blackBox: true },
      ],
    });

  it('a re-imported canvas has the same pool ids and the real process id, not Process_N', async () => {
    const live = await liveFrom(stored());
    expect(live.pools?.map((pool) => [pool.id, pool.processId])).toEqual([
      ['pool_shop', 'loan_process'],
      ['pool_client', undefined],
    ]);
    expect(live.process.id).toBe('P');
  });

  it('a canvas drawn with positional ids is mapped back by name and gets the real process id back', async () => {
    const live = await liveFrom(stored());
    const legacy: RichGraph = {
      ...live,
      process: { ...live.process, id: 'Process_1' },
      pools: [
        { id: 'Participant_1', name: 'Shop', processId: 'Process_1' },
        { id: 'Participant_2', name: 'Client', blackBox: true },
      ],
      lanes: live.lanes?.map((lane) => ({ ...lane, poolId: 'Participant_1' })),
      flows: live.flows.map((flow) => ({ ...flow, to: flow.to === 'pool_client' ? 'Participant_2' : flow.to })),
    };
    const aligned = alignContainerIds(legacy, stored());
    expect(aligned.pools?.map((pool) => [pool.id, pool.processId])).toEqual([
      ['pool_shop', 'loan_process'],
      ['pool_client', undefined],
    ]);
    expect(aligned.lanes?.map((lane) => lane.poolId)).toEqual(['pool_shop']);
    expect(aligned.flows.find((flow) => flow.kind === 'message')?.to).toBe('pool_client');
  });

  it('a process id the canvas has is never replaced by one made of a position, and one it lacks is not invented', async () => {
    const live = await liveFrom(stored());
    // The user gave the process another real id on the canvas.
    const renamed: RichGraph = { ...live, pools: live.pools?.map((pool) => (pool.processId ? { ...pool, processId: 'loan_v2' } : pool)) };
    expect(alignContainerIds(renamed, stored()).pools?.[0].processId).toBe('loan_v2');
    // The stored pool has no id of its own: nothing to restore, the canvas's stays.
    const bare = graph({ pools: [{ id: 'pool_shop', name: 'Shop' }, { id: 'pool_client', name: 'Client', blackBox: true }] });
    const liveBare = await liveFrom(bare);
    expect(alignContainerIds(liveBare, bare).pools?.[0].processId).toBe('Process_pool_shop');
  });

  it('a graph without pool keeps its process id through render and re-import', async () => {
    const lone = graph({
      pools: undefined,
      lanes: undefined,
      process: { id: 'P', name: 'Loans', kind: 'process', processId: 'loan_process' },
      elements: graph().elements.map((element) => ({ ...element, laneId: undefined })),
      flows: graph().flows.slice(0, 2),
    });
    const live = await liveFrom(lone);
    expect(live.process.processId).toBe('loan_process');
    expect(live.process.id).toBe('P');
  });
});
