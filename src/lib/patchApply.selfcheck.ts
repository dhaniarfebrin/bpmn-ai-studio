import assert from 'node:assert/strict';
import { applyPatch } from './patchApply';
import type { FullGraph } from './graphSchema';

const base: FullGraph = {
  mode: 'full',
  explanation: '',
  nodes: [
    { id: 'n1', type: 'bpmn:StartEvent', center: { x: 1, y: 1 }, scale: 1, connections: { right: { toId: 'n2' } } },
    { id: 'n2', type: 'bpmn:Task', name: 'Do work', center: { x: 3, y: 1 }, scale: 1, connections: {} },
  ],
};

// add_node
{
  const g = applyPatch(base, [{ op: 'add_node', node: { id: 'n3', type: 'bpmn:EndEvent', center: { x: 5, y: 1 }, scale: 1, connections: {} } }]);
  assert.equal(g.nodes.length, 3);
  assert.equal(g.nodes[2].id, 'n3');
}

// rename
{
  const g = applyPatch(base, [{ op: 'rename', id: 'n2', name: 'Updated' }]);
  assert.equal(g.nodes.find(n => n.id === 'n2')?.name, 'Updated');
}

// move
{
  const g = applyPatch(base, [{ op: 'move', id: 'n1', center: { x: 10, y: 5 } }]);
  const n = g.nodes.find(n => n.id === 'n1')!;
  assert.equal(n.center.x, 10);
  assert.equal(n.center.y, 5);
}

// remove_node cleans up connections
{
  const g = applyPatch(base, [{ op: 'remove_node', id: 'n2' }]);
  assert.equal(g.nodes.length, 1);
  assert.equal(g.nodes[0].connections.right, undefined);
}

// connect + disconnect
{
  const g1 = applyPatch(base, [{ op: 'connect', fromId: 'n2', fromSide: 'right', toId: 'n1', kind: 'sequence' }]);
  assert.equal(g1.nodes.find(n => n.id === 'n2')?.connections.right?.toId, 'n1');
  const g2 = applyPatch(g1, [{ op: 'disconnect', fromId: 'n2', toId: 'n1' }]);
  assert.equal(g2.nodes.find(n => n.id === 'n2')?.connections.right, undefined);
}

// add_lane + set_lane + remove_lane
{
  const g1 = applyPatch(base, [{ op: 'add_lane', lane: { id: 'lane1', name: 'L1', order: 0 } }]);
  assert.equal(g1.lanes?.length, 1);
  const g2 = applyPatch(g1, [{ op: 'set_lane', id: 'n1', laneId: 'lane1' }]);
  assert.equal(g2.nodes.find(n => n.id === 'n1')?.laneId, 'lane1');
  const g3 = applyPatch(g2, [{ op: 'remove_lane', id: 'lane1' }]);
  assert.equal(g3.lanes?.length, 0);
  assert.equal(g3.nodes.find(n => n.id === 'n1')?.laneId, undefined);
}

console.log('patchApply selfcheck: all assertions passed');
