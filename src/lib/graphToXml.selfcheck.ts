import { graphToXml } from './graphToXml';
import type { FullGraph } from './graphSchema';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`graphToXml selfcheck FAIL: ${msg}`);
}

function extractLaneBounds(xml: string): { id: string; y: number; height: number }[] {
  const re = /bpmnElement="(Lane_[^"]+)"[^>]*>[\s\S]*?<dc:Bounds[^/]*y="([^"]+)"[^/]*height="([^"]+)"/g;
  const results: { id: string; y: number; height: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    results.push({ id: m[1], y: Number(m[2]), height: Number(m[3]) });
  }
  return results.sort((a, b) => a.y - b.y);
}

const twoLaneGraph: FullGraph = {
  mode: 'full',
  explanation: 'test',
  lanes: [
    { id: 'Lane_A', name: 'A', order: 0 },
    { id: 'Lane_B', name: 'B', order: 1 },
  ],
  nodes: [
    { id: 'Start_1', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_A', center: { x: 2, y: 2 }, scale: 1, connections: {} },
    { id: 'Task_1', type: 'bpmn:Task', name: 'Task', laneId: 'Lane_B', center: { x: 2, y: 6 }, scale: 1, connections: {} },
  ],
};

const threeLaneGraph: FullGraph = {
  mode: 'full',
  explanation: 'test',
  lanes: [
    { id: 'Lane_A', name: 'A', order: 0 },
    { id: 'Lane_B', name: 'B', order: 1 },
    { id: 'Lane_C', name: 'C', order: 2 },
  ],
  nodes: [
    { id: 'Start_1', type: 'bpmn:StartEvent', name: 'S', laneId: 'Lane_A', center: { x: 2, y: 2 }, scale: 1, connections: {} },
    { id: 'Task_1', type: 'bpmn:Task', name: 'T', laneId: 'Lane_B', center: { x: 2, y: 6 }, scale: 1, connections: {} },
    { id: 'End_1', type: 'bpmn:EndEvent', name: 'E', laneId: 'Lane_C', center: { x: 2, y: 10 }, scale: 1, connections: {} },
  ],
};

// Check 1: 2-lane graph — lanes touch (no gap)
const xml2 = graphToXml(twoLaneGraph);
const lanes2 = extractLaneBounds(xml2);
assert(lanes2.length === 2, `expected 2 lane shapes, got ${lanes2.length}`);
const [l2a, l2b] = lanes2;
assert(
  Math.abs((l2a.y + l2a.height) - l2b.y) < 2,
  `2-lane gap: lane[0] bottom=${l2a.y + l2a.height} lane[1] top=${l2b.y}`,
);

// Check 2: 3-lane graph — all adjacent pairs touch, total height sums up
const xml3 = graphToXml(threeLaneGraph);
const lanes3 = extractLaneBounds(xml3);
assert(lanes3.length === 3, `expected 3 lane shapes, got ${lanes3.length}`);
for (let i = 0; i < lanes3.length - 1; i++) {
  const bottom = lanes3[i].y + lanes3[i].height;
  const top = lanes3[i + 1].y;
  assert(Math.abs(bottom - top) < 2, `3-lane gap at pair [${i},${i+1}]: bottom=${bottom} top=${top}`);
}

console.log('graphToXml selfcheck PASS');
