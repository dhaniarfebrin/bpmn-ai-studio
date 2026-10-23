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

console.log('richGraphToRender selfcheck PASS');
