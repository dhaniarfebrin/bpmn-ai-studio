import assert from 'node:assert/strict';
import type { RichGraph, RichGraphElement } from './richGraphSchema';
import { diffGraphs, sameContainerStructure, sameContainers } from './graphDiff';

const now = '2026-01-01T00:00:00.000Z';

function graph(over: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [],
    flows: [],
    ...over,
  };
}

function element(id: string, over: Partial<RichGraphElement> = {}): RichGraphElement {
  return { id, type: 'bpmn:Task', name: id, ...over };
}

// 1: identical graphs (ignoring meta/description/layout) produce no ops.
{
  const base = graph({ elements: [element('A'), element('B')], flows: [{ id: 'F', from: 'A', to: 'B', kind: 'sequence' }] });
  const sameGraph = graph({
    ...base,
    description: 'changed',
    meta: { ...base.meta, updatedAt: '2027-01-01T00:00:00.000Z' },
    elements: base.elements.map((el) => ({ ...el, layout: { center: { x: 5, y: 5 }, scale: 1 } })),
  });
  const result = diffGraphs(base, sameGraph);
  assert.equal(result.ops.length, 0, 'identical: no ops');
  assert.equal(result.structural, false, 'identical: not structural');
}

// 2: one added element -> one create-element.
{
  const prev = graph({ elements: ['A', 'B', 'C', 'D'].map((id) => element(id)) });
  const next = graph({ elements: [...prev.elements, element('E')] });
  const { ops } = diffGraphs(prev, next);
  assert.equal(ops.length, 1, 'add: one op');
  assert.equal(ops[0].kind, 'create-element', 'add: create-element');
  assert.equal(ops[0].kind === 'create-element' && ops[0].element.id, 'E', 'add: id E');
}

// 3: rename -> one update-element carrying only `name`.
{
  const prev = graph({ elements: [element('A')] });
  const next = graph({ elements: [element('A', { name: 'Renamed' })] });
  const { ops } = diffGraphs(prev, next);
  assert.equal(ops.length, 1, 'rename: one op');
  assert.equal(ops[0].kind, 'update-element', 'rename: update-element');
  assert.deepEqual(ops[0].kind === 'update-element' && ops[0].patch, { name: 'Renamed' }, 'rename: patch only name');
}

// 4: removing an element and its flow -> flow removal first, then element.
{
  const prev = graph({
    elements: [element('A'), element('B')],
    flows: [{ id: 'F', from: 'A', to: 'B', kind: 'sequence' }],
  });
  const next = graph({ elements: [element('B')] });
  const { ops } = diffGraphs(prev, next);
  assert.deepEqual(
    ops.map((op) => op.kind),
    ['remove-flow', 'remove-element'],
    'delete: flow then element',
  );
  assert.equal(ops[0].kind === 'remove-flow' && ops[0].id, 'F', 'delete: flow id');
  assert.equal(ops[1].kind === 'remove-element' && ops[1].id, 'A', 'delete: element id');
}

// 5: new pool marks the diff structural.
{
  const prev = graph({ elements: [element('A')] });
  const next = graph({
    pools: [{ id: 'Pool_1', name: 'Company' }],
    elements: [element('A')],
  });
  const result = diffGraphs(prev, next);
  assert.equal(result.ops.length, 0, 'pool: pools emit no ops');
  assert.equal(result.structural, true, 'pool: structural');
}

// 6: element churn above 30% is structural; exactly 30% is not.
{
  const prev = graph({ elements: Array.from({ length: 10 }, (_, i) => element(`E${i}`)) });
  const rename = (count: number) =>
    graph({ elements: prev.elements.map((el, i) => (i < count ? { ...el, name: `R${i}` } : el)) });
  assert.equal(diffGraphs(prev, rename(3)).structural, false, 'churn: 30% not structural');
  assert.equal(diffGraphs(prev, rename(4)).structural, true, 'churn: 40% structural');
}

// 7: cross-pool flow create/remove is structural; same-pool is not.
{
  const prev = graph({
    process: { id: 'P', name: 'P', kind: 'collaboration' },
    pools: [
      { id: 'PA', name: 'A' },
      { id: 'PB', name: 'B' },
    ],
    lanes: [
      { id: 'LA', name: 'LA', order: 0, poolId: 'PA' },
      { id: 'LB', name: 'LB', order: 1, poolId: 'PB' },
    ],
    elements: [element('A', { laneId: 'LA' }), element('B', { laneId: 'LB' })],
  });
  const cross = graph({ ...prev, flows: [{ id: 'F1', from: 'A', to: 'B', kind: 'message' }] });
  const crossResult = diffGraphs(prev, cross);
  assert.equal(crossResult.structural, true, 'cross-pool create: structural');
  assert.deepEqual(crossResult.ops.map((op) => op.kind), ['create-flow'], 'cross-pool: one create-flow');

  const same = graph({ ...prev, flows: [{ id: 'F2', from: 'A', to: 'A', kind: 'sequence' }] });
  assert.equal(diffGraphs(prev, same).structural, false, 'same-pool create: not structural');

  const removed = diffGraphs(cross, prev);
  assert.equal(removed.structural, true, 'cross-pool remove: structural');
  assert.deepEqual(removed.ops.map((op) => op.kind), ['remove-flow'], 'cross-pool remove: one remove-flow');
}

// 8: mixed ops ordered removals (flows, elements), updates, creates (elements, flows).
{
  const prev = graph({
    elements: [element('A'), element('B')],
    flows: [{ id: 'F1', from: 'A', to: 'B', kind: 'sequence' }],
  });
  const next = graph({
    elements: [element('B', { name: 'B2' }), element('C'), element('D')],
    flows: [{ id: 'F2', from: 'C', to: 'D', kind: 'sequence' }],
  });
  const { ops } = diffGraphs(prev, next);
  assert.deepEqual(
    ops.map((op) => (op.kind === 'create-element' || op.kind === 'create-flow' ? op.kind : `${op.kind}:${op.id}`)),
    [
      'remove-flow:F1',
      'remove-element:A',
      'update-element:B',
      'create-element',
      'create-element',
      'create-flow',
    ],
    'mixed: deterministic order',
  );
  assert.equal(ops[0].kind === 'remove-flow' && ops[0].id, 'F1', 'mixed: removed flow first');
  assert.equal(ops[1].kind === 'remove-element' && ops[1].id, 'A', 'mixed: removed element second');
  assert.deepEqual(
    ops.slice(3, 5).map((op) => op.kind === 'create-element' && op.element.id),
    ['C', 'D'],
    'mixed: created elements sorted by id',
  );
}

// sameContainers gates incremental apply: metadata changes are safe, lane changes are not.
{
  const a = graph({
    process: { id: 'P', name: 'P', kind: 'collaboration' },
    pools: [{ id: 'Pool_1', name: 'Company' }],
    lanes: [{ id: 'L1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
  });
  const metaOnly = graph({ ...a, description: 'changed' });
  const laneChange = graph({ ...a, lanes: [{ id: 'L1', name: 'Legal', order: 0, poolId: 'Pool_1' }] });
  assert.equal(sameContainers(a, metaOnly), true, 'metadata-only change keeps containers');
  assert.equal(sameContainers(a, laneChange), false, 'lane change is not incremental');
}

// containersChanged: pools, lanes and process name/kind are outside GraphOp, so
// a change to them must still be reported, or the canvas never shows it.
{
  const base = graph({
    process: { id: 'P', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'Pool_1', name: 'Company' }],
    lanes: [{ id: 'L1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
    elements: [element('A', { laneId: 'L1' })],
  });
  const changed = (over: Partial<RichGraph>, label: string) => {
    const result = diffGraphs(base, graph({ ...base, ...over }));
    assert.equal(result.ops.length, 0, `${label}: no element ops`);
    assert.equal(result.containersChanged, true, `${label}: containers changed`);
  };
  changed({ pools: [...base.pools!, { id: 'Pool_2', name: 'Client' }] }, 'add pool');
  changed({ pools: [{ id: 'Pool_1', name: 'Customer' }] }, 'rename pool');
  changed({ lanes: [{ id: 'L1', name: 'Legal', order: 0, poolId: 'Pool_1' }] }, 'rename lane');
  changed(
    { lanes: [...base.lanes!, { id: 'L2', name: 'Empty', order: 1, poolId: 'Pool_1' }] },
    'add empty lane',
  );
  changed({ process: { id: 'P', name: 'Order', kind: 'process' } }, 'process kind');

  const elementEdit = diffGraphs(base, graph({ ...base, elements: [element('A', { laneId: 'L1', name: 'Renamed' })] }));
  assert.equal(elementEdit.ops.length, 1, 'element edit: one op');
  assert.equal(elementEdit.containersChanged, false, 'element edit: containers unchanged');
  // Structure ignores names: a rename moves nothing, so positions can survive it.
  const renamed = graph({ ...base, pools: [{ id: 'Pool_1', name: 'Customer' }], process: { id: 'P', name: 'Refund', kind: 'collaboration' } });
  assert.equal(sameContainerStructure(base, renamed), true, 'rename keeps structure');
  assert.equal(sameContainers(base, renamed), false, 'rename changes containers');
  const added = graph({ ...base, pools: [...base.pools!, { id: 'Pool_2', name: 'Client' }] });
  assert.equal(sameContainerStructure(base, added), false, 'added pool changes structure');
  const noop = diffGraphs(base, graph({ ...base, description: 'changed' }));
  assert.equal(noop.containersChanged, false, 'metadata-only: containers unchanged');
}

// Lanes compare by (poolId, order, id), not by array position: graphToXml sorts
// them by `order`, so a pure reorder of the array renders identically.
{
  const lanes = (rows: [string, number][]) =>
    rows.map(([id, order]) => ({ id, name: id, order, poolId: 'Pool_1' }));
  const two = graph({
    process: { id: 'P', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'Pool_1', name: 'Company' }],
    lanes: lanes([['L1', 0], ['L2', 1]]),
  });
  const reversed = graph({ ...two, lanes: lanes([['L2', 1], ['L1', 0]]) });
  const reorder = diffGraphs(two, reversed);
  assert.equal(reorder.containersChanged, false, 'array reorder: containers unchanged');
  assert.equal(reorder.structural, false, 'array reorder: not structural');
  assert.equal(sameContainerStructure(two, reversed), true, 'array reorder: same structure');
  const swapped = graph({ ...two, lanes: lanes([['L1', 1], ['L2', 0]]) });
  assert.equal(diffGraphs(two, swapped).containersChanged, true, 'order change counts');
  assert.equal(sameContainerStructure(two, swapped), false, 'order change moves lanes');
}

// The process name renders only when the graph has no pools (graphToXml uses the
// pool name first), so only then does a rename count as a container change.
{
  const pooled = graph({
    process: { id: 'P', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'Pool_1', name: 'Company' }],
    lanes: [{ id: 'L1', name: 'Sales', order: 0, poolId: 'Pool_1' }],
  });
  const pooledRenamed = graph({ ...pooled, process: { id: 'P', name: 'Refund', kind: 'collaboration' } });
  const pooledDiff = diffGraphs(pooled, pooledRenamed);
  assert.equal(pooledDiff.containersChanged, false, 'pooled: process rename is invisible');
  assert.equal(sameContainers(pooled, pooledRenamed), true, 'pooled: same containers');

  const bare = graph({ process: { id: 'P', name: 'Order', kind: 'process' } });
  const bareRenamed = graph({ ...bare, process: { id: 'P', name: 'Refund', kind: 'process' } });
  assert.equal(diffGraphs(bare, bareRenamed).containersChanged, true, 'pool-less: process rename renders');
  assert.equal(sameContainerStructure(bare, bareRenamed), true, 'pool-less: rename keeps structure');
}

console.log('graphDiff selfcheck PASS');
