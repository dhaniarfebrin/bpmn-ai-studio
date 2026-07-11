import { preprocessRichGraph, parseRichGraph } from './richGraphParse';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`richGraphParse selfcheck FAIL: ${msg}`);
}

// --- 1: Nested pools[].lanes[].elementRefs → flat lanes + element.laneId + collaboration ---
{
  const nested = {
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    pools: [
      {
        id: 'pool_1',
        name: 'Pool',
        lanes: [
          { id: 'lane_a', name: 'A', elementRefs: ['e1'] },
          { id: 'lane_b', name: 'B', elementRefs: ['e2', 'e3'] },
        ],
      },
    ],
    elements: [
      { id: 'e1', type: 'bpmn:StartEvent', name: 'S' },
      { id: 'e2', type: 'bpmn:Task', name: 'T' },
      { id: 'e3', type: 'bpmn:EndEvent', name: 'E' },
    ],
    flows: [],
  };

  const out = preprocessRichGraph(nested) as {
    process: { kind: string };
    pools: { id: string; lanes?: unknown }[];
    lanes: { id: string; poolId?: string; order: number }[];
    elements: { id: string; laneId?: string }[];
  };

  assert(out.process.kind === 'collaboration', `1a: process.kind must be collaboration`);
  assert(out.pools[0].lanes === undefined, `1b: nested lanes should be removed from pool`);
  assert(Array.isArray(out.lanes) && out.lanes.length === 2, `1c: lanes hoisted to top-level`);
  assert(out.lanes[0].poolId === 'pool_1' && out.lanes[1].poolId === 'pool_1', `1d: poolId set`);
  assert(out.lanes[0].order === 0 && out.lanes[1].order === 1, `1e: order derived from array index`);
  assert(
    out.elements.find((e) => e.id === 'e1')?.laneId === 'lane_a',
    `1f: e1 must be in lane_a`,
  );
  assert(
    out.elements.find((e) => e.id === 'e2')?.laneId === 'lane_b',
    `1g: e2 must be in lane_b`,
  );
  assert(
    out.elements.find((e) => e.id === 'e3')?.laneId === 'lane_b',
    `1h: e3 must be in lane_b`,
  );
}

// --- 2: Already-flat shape passes through unchanged (idempotent) ---
{
  const flat = {
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'collaboration' },
    pools: [{ id: 'pool_1', name: 'Pool' }],
    lanes: [{ id: 'lane_a', name: 'A', order: 0, poolId: 'pool_1' }],
    elements: [{ id: 'e1', type: 'bpmn:StartEvent', name: 'S', laneId: 'lane_a' }],
    flows: [],
  };

  const out1 = preprocessRichGraph(flat) as typeof flat;
  const out2 = preprocessRichGraph(out1) as typeof flat;
  assert(JSON.stringify(out1) === JSON.stringify(out2), `2a: preprocessor must be idempotent`);
  assert(out1.lanes.length === 1 && out1.lanes[0].poolId === 'pool_1', `2b: lanes preserved`);
  assert(out1.elements[0].laneId === 'lane_a', `2c: laneId preserved`);
  assert(out1.process.kind === 'collaboration', `2d: process.kind preserved`);
}

// --- 3: Lanes exist but no pools → default pool synthesized ---
{
  const noPool = {
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'MyProcess', kind: 'process' },
    lanes: [{ id: 'lane_a', name: 'A', order: 0 }],
    elements: [{ id: 'e1', type: 'bpmn:StartEvent', name: 'S', laneId: 'lane_a' }],
    flows: [],
  };

  const out = preprocessRichGraph(noPool) as {
    process: { kind: string };
    pools: { id: string; name: string }[];
    lanes: { id: string; poolId?: string }[];
  };

  assert(Array.isArray(out.pools) && out.pools.length === 1, `3a: default pool synthesized`);
  assert(out.pools[0].id === 'pool_default', `3b: default pool id`);
  assert(out.pools[0].name === 'MyProcess', `3c: default pool inherits process.name`);
  assert(out.lanes[0].poolId === 'pool_default', `3d: lane poolId back-filled`);
  assert(out.process.kind === 'collaboration', `3e: kind forced collaboration`);
}

// --- 4: Full parseRichGraph accepts nested shape ---
{
  const nested = {
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    pools: [
      {
        id: 'pool_1',
        name: 'Pool',
        lanes: [
          { id: 'lane_a', name: 'A', elementRefs: ['e1'] },
        ],
      },
    ],
    elements: [{ id: 'e1', type: 'bpmn:StartEvent', name: 'S' }],
    flows: [],
  };
  const parsed = parseRichGraph(JSON.stringify(nested));
  assert(parsed.process.kind === 'collaboration', `4a: end-to-end parse — kind`);
  assert(!!parsed.lanes && parsed.lanes.length === 1, `4b: end-to-end parse — lanes hoisted`);
  assert(parsed.elements[0].laneId === 'lane_a', `4c: end-to-end parse — laneId set`);
}

// --- 5: Flat lanes missing "order" → backfilled from array index ---
{
  const flatNoOrder = {
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    lanes: [
      { id: 'lane_a', name: 'A' },
      { id: 'lane_b', name: 'B' },
    ],
    elements: [{ id: 'e1', type: 'bpmn:StartEvent', name: 'S', laneId: 'lane_a' }],
    flows: [],
  };
  const parsed = parseRichGraph(JSON.stringify(flatNoOrder));
  assert(parsed.lanes?.[0].order === 0, `5a: lane[0].order backfilled to 0`);
  assert(parsed.lanes?.[1].order === 1, `5b: lane[1].order backfilled to 1`);
}

console.log('richGraphParse selfcheck PASS');
