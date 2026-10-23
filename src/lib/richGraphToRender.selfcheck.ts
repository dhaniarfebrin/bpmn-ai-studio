import { richGraphToRenderGraph } from './richGraphToRender';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`richGraphToRender selfcheck FAIL: ${msg}`);
}

const now = '2026-07-11T00:00:00Z';

// --- 1: Round-trip ids ---
const g1: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', layout: { center: { x: 2, y: 2 } } },
    { id: 'A', type: 'bpmn:Task', name: 'A', layout: { center: { x: 5, y: 2 } } },
    { id: 'B', type: 'bpmn:Task', name: 'B', layout: { center: { x: 8, y: 2 } } },
    { id: 'C', type: 'bpmn:Task', name: 'C', layout: { center: { x: 11, y: 2 } } },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E', layout: { center: { x: 14, y: 2 } } },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'B' },
    { id: 'F3', from: 'B', to: 'C' },
    { id: 'F4', from: 'C', to: 'E' },
  ],
});

const r1 = richGraphToRenderGraph(g1);
assert(r1.nodes.length === 5, `1: node count ${r1.nodes.length}`);
for (const id of ['S', 'A', 'B', 'C', 'E']) {
  assert(!!r1.nodes.find(n => n.id === id), `1: missing node ${id}`);
}

// --- 2: Flow preservation ---
assert(r1.flows.length === 4, `2: flow count ${r1.flows.length}`);
for (const f of g1.flows) {
  const match = r1.flows.find(rf => rf.from === f.from && rf.to === f.to);
  assert(!!match, `2: missing flow ${f.from}->${f.to}`);
}

// --- 3: Lane semantic fields stripped ---
const g3: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'collaboration' },
  lanes: [
    {
      id: 'Lane_HR', name: 'HR', order: 0,
      role: 'Human Resources',
      responsibilities: ['screening', 'onboarding'],
    },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', laneId: 'Lane_HR', layout: { center: { x: 2, y: 2 } } },
  ],
  flows: [],
});

const r3 = richGraphToRenderGraph(g3);
assert(r3.lanes.length === 1, `3: lane count ${r3.lanes.length}`);
const lane = r3.lanes[0];
assert(lane.id === 'Lane_HR' && lane.name === 'HR' && lane.order === 0, `3: lane fields`);
// TypeScript-level guarantee: RenderGraph.lanes has no 'role' or 'responsibilities'.
// Runtime check: extra fields should not leak through.
assert(!(lane as unknown as { role?: string }).role, `3: 'role' leaked into RenderGraph`);
assert(!(lane as unknown as { responsibilities?: string[] }).responsibilities, `3: 'responsibilities' leaked`);

// --- 4: Auto-layout for elements without coords ---
const g4: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'A', type: 'bpmn:Task', name: 'A' },
    { id: 'B', type: 'bpmn:Task', name: 'B' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'B' },
    { id: 'F3', from: 'B', to: 'E' },
  ],
});

const r4 = richGraphToRenderGraph(g4);
for (const n of r4.nodes) {
  assert(Number.isInteger(n.center.x) && Number.isInteger(n.center.y), `4: non-int coord ${n.id}`);
  assert(n.center.x >= 0 && n.center.y >= 0, `4: negative coord ${n.id}`);
}
// Check topological order in x
const xById = new Map(r4.nodes.map(n => [n.id, n.center.x]));
assert((xById.get('S') ?? 0) < (xById.get('A') ?? 0), `4: S.x < A.x`);
assert((xById.get('A') ?? 0) < (xById.get('B') ?? 0), `4: A.x < B.x`);
assert((xById.get('B') ?? 0) < (xById.get('E') ?? 0), `4: B.x < E.x`);
// Dedup check
const positions = new Set(r4.nodes.map(n => `${n.center.x},${n.center.y}`));
assert(positions.size === r4.nodes.length, `4: duplicate positions`);

// --- 5: model layout is ignored, scale forced to 1 ---
const g5a: RichGraphType = RichGraph.parse({
  ...g1,
  elements: g1.elements.map(el => ({ ...el, layout: { center: { x: 2, y: 2 }, scale: 1 } })),
});
const g5b: RichGraphType = RichGraph.parse({
  ...g1,
  elements: g1.elements.map(el => ({ ...el, layout: { center: { x: 90, y: 40 }, scale: 2 } })),
});
const r5a = richGraphToRenderGraph(g5a);
const r5b = richGraphToRenderGraph(g5b);
assert(JSON.stringify(r5a) === JSON.stringify(r5b), '5: layout values changed the render graph');
for (const n of r5a.nodes) assert(n.scale === 1, `5: scale not 1 for ${n.id}`);

// --- 6: Pool-aware vertical banding ---
const g6: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'collaboration' },
  pools: [
    { id: 'Pool_1', name: 'Customer' },
    { id: 'Pool_2', name: 'Vendor' },
  ],
  lanes: [
    { id: 'L1a', name: 'L1a', order: 0, poolId: 'Pool_1' },
    { id: 'L1b', name: 'L1b', order: 1, poolId: 'Pool_1' },
    { id: 'L2a', name: 'L2a', order: 0, poolId: 'Pool_2' },
    { id: 'L2b', name: 'L2b', order: 1, poolId: 'Pool_2' },
    { id: 'L2c', name: 'L2c', order: 2, poolId: 'Pool_2' },
  ],
  elements: [
    { id: 'A1', type: 'bpmn:Task', name: 'A1', laneId: 'L1a' },
    { id: 'A2', type: 'bpmn:Task', name: 'A2', laneId: 'L1b' },
    { id: 'B1', type: 'bpmn:Task', name: 'B1', laneId: 'L2a' },
    { id: 'B2', type: 'bpmn:Task', name: 'B2', laneId: 'L2b' },
    { id: 'B3', type: 'bpmn:Task', name: 'B3', laneId: 'L2c' },
  ],
  flows: [],
});

const r6 = richGraphToRenderGraph(g6);
const y6 = new Map(r6.nodes.map(n => [n.id, n.center.y]));
assert(y6.get('A1') === 2, `6: A1.y ${y6.get('A1')} != 2`);
assert(y6.get('A2') === 6, `6: A2.y ${y6.get('A2')} != 6`);
assert(y6.get('B1') === 10, `6: B1.y ${y6.get('B1')} != 10`);
assert(y6.get('B2') === 14, `6: B2.y ${y6.get('B2')} != 14`);
assert(y6.get('B3') === 18, `6: B3.y ${y6.get('B3')} != 18`);
const lane6 = new Map(r6.lanes.map(l => [l.id, l]));
assert(lane6.get('L1a')?.poolId === 'Pool_1', `6: L1a.poolId ${lane6.get('L1a')?.poolId}`);
assert(lane6.get('L2c')?.poolId === 'Pool_2', `6: L2c.poolId ${lane6.get('L2c')?.poolId}`);

// --- 7: default/condition survive into RenderGraph ---
const g7: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'A', type: 'bpmn:Task', name: 'A' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A', default: true },
    { id: 'F2', from: 'A', to: 'E', condition: 'amount > 100' },
  ],
});

const r7 = richGraphToRenderGraph(g7);
const f7 = new Map(r7.flows.map(f => [f.id, f]));
assert(f7.get('F1')?.default === true, `7: F1.default ${f7.get('F1')?.default}`);
assert(f7.get('F2')?.condition === 'amount > 100', `7: F2.condition ${f7.get('F2')?.condition}`);
assert(f7.get('F1')?.condition === undefined, '7: F1.condition should stay undefined');
assert(f7.get('F2')?.default === undefined, '7: F2.default should stay undefined');

// --- 8: eventDefinition passes through ---
const g8: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'M', type: 'bpmn:IntermediateThrowEvent', name: 'M', eventDefinition: 'message' },
    { id: 'T', type: 'bpmn:IntermediateCatchEvent', name: 'T', eventDefinition: 'timer' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'M' },
    { id: 'F2', from: 'M', to: 'T' },
    { id: 'F3', from: 'T', to: 'E' },
  ],
});

const r8 = richGraphToRenderGraph(g8);
const n8 = new Map(r8.nodes.map(n => [n.id, n]));
assert(n8.get('M')?.eventDefinition === 'message', `8: M.eventDefinition ${n8.get('M')?.eventDefinition}`);
assert(n8.get('T')?.eventDefinition === 'timer', `8: T.eventDefinition ${n8.get('T')?.eventDefinition}`);
assert(n8.get('S')?.eventDefinition === undefined, '8: S.eventDefinition should stay undefined');

// --- 9: boundary event, subprocess children, column exclusion ---
const g9: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Test',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '' },
  process: { id: 'Process_1', name: 'P', kind: 'collaboration' },
  lanes: [
    { id: 'LMain', name: 'Main', order: 0 },
    { id: 'LSide', name: 'Side', order: 1 },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', laneId: 'LSide' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E', laneId: 'LSide' },
    { id: 'Sub', type: 'bpmn:SubProcess', name: 'Sub', laneId: 'LMain' },
    { id: 'C1', type: 'bpmn:Task', name: 'C1', laneId: 'LMain', subprocessId: 'Sub' },
    { id: 'C2', type: 'bpmn:Task', name: 'C2', laneId: 'LMain', subprocessId: 'Sub' },
    { id: 'N', type: 'bpmn:Task', name: 'N', laneId: 'LMain' },
    {
      id: 'B', type: 'bpmn:BoundaryEvent', name: 'B', laneId: 'LMain',
      attachedTo: 'Sub', cancelActivity: false, eventDefinition: 'timer',
    },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'Sub' },
    { id: 'F2', from: 'Sub', to: 'N' },
    { id: 'F3', from: 'N', to: 'E' },
  ],
});

const r9 = richGraphToRenderGraph(g9);
const pos9 = new Map(r9.nodes.map(n => [n.id, n.center]));
const sub9 = pos9.get('Sub')!;
const b9 = pos9.get('B')!;
assert(b9.x === sub9.x && b9.y === sub9.y, `9: boundary (${b9.x},${b9.y}) != host (${sub9.x},${sub9.y})`);
const c1 = pos9.get('C1')!;
const c2 = pos9.get('C2')!;
assert(c1.x === sub9.x + 2 && c1.y === sub9.y, `9: C1 (${c1.x},${c1.y}) not Sub+2`);
assert(c2.x === sub9.x + 4 && c2.y === sub9.y, `9: C2 (${c2.x},${c2.y}) not Sub+4`);
assert(pos9.get('N')!.x === 2 + 3 * 1, `9: next normal node x ${pos9.get('N')!.x} != 5`);

const nodes9 = new Map(r9.nodes.map(n => [n.id, n]));
assert(nodes9.get('B')?.attachedTo === 'Sub', `9: B.attachedTo ${nodes9.get('B')?.attachedTo}`);
assert(nodes9.get('B')?.cancelActivity === false, `9: B.cancelActivity ${nodes9.get('B')?.cancelActivity}`);
assert(nodes9.get('B')?.eventDefinition === 'timer', `9: B.eventDefinition ${nodes9.get('B')?.eventDefinition}`);
assert(nodes9.get('C1')?.subprocessId === 'Sub', `9: C1.subprocessId ${nodes9.get('C1')?.subprocessId}`);
assert(nodes9.get('Sub')?.subprocessId === undefined, '9: Sub.subprocessId should stay undefined');

// Subprocess's own cell does not move because of its children.
const g9b: RichGraphType = RichGraph.parse({
  ...g9,
  elements: g9.elements.filter(el => el.subprocessId === undefined && el.id !== 'B'),
});
const sub9b = new Map(richGraphToRenderGraph(g9b).nodes.map(n => [n.id, n.center])).get('Sub')!;
assert(sub9.x === sub9b.x && sub9.y === sub9b.y, `9: Sub moved to (${sub9.x},${sub9.y}) by children`);

console.log('richGraphToRender selfcheck PASS');
