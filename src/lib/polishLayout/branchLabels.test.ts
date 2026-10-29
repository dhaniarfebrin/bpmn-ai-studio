// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { polishLayout } from '../polishLayout';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const box = (x: number, y: number, w: number, h: number) => `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const shape = (id: string, b: string) => `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">${b}</bpmndi:BPMNShape>`;
type Flow = [id: string, from: string, to: string, name: string, pts: [number, number][], label?: string];
const edge = ([id, , , , pts, label]: Flow) =>
  `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('')}${label ? `<bpmndi:BPMNLabel>${label}</bpmndi:BPMNLabel>` : ''}</bpmndi:BPMNEdge>`;

// Lanes start at x -60, so their 30 px header strip stays clear of the content.
// Lane L1 (y 0..300) holds task a, gateway g and task b; lane L2 (y 300..600) holds tasks c and d.
// Tasks are 100 x 80; g is 50 x 50 at (200, 115), so its right vertex is (250, 140).
function diagram(flows: Flow[], tasks: [string, number, number][], gatewayAttrs = ''): string {
  const ids = tasks.map(([id]) => id);
  const lane = (lid: string, members: string[]) =>
    `<bpmn:lane id="${lid}">${members.map((m) => `<bpmn:flowNodeRef>${m}</bpmn:flowNodeRef>`).join('')}</bpmn:lane>`;
  const top = ['g', ...ids.filter((id) => tasks.find((t) => t[0] === id)![2] < 300)];
  const low = ids.filter((id) => tasks.find((t) => t[0] === id)![2] >= 300);
  const semantics =
    `<bpmn:laneSet id="LS">${lane('L1', top)}${lane('L2', low)}</bpmn:laneSet>` +
    tasks.map(([id]) => `<bpmn:task id="${id}"/>`).join('') +
    `<bpmn:exclusiveGateway id="g"${gatewayAttrs}/>` +
    flows.map(([id, from, to, name]) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}"${name ? ` name="${name}"` : ''}/>`).join('');
  const di =
    shape('L1', box(-60, 0, 860, 300)) +
    shape('L2', box(-60, 300, 860, 300)) +
    tasks.map(([id, x, y]) => shape(id, box(x, y, 100, 80))).join('') +
    shape('g', box(200, 115, 50, 50)) +
    flows.map(edge).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false">${semantics}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
}

async function labels(xml: string): Promise<Map<string, { x: number; y: number; width: number; height: number }>> {
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const out = new Map();
  for (const pe of (rootElement as never as { diagrams: { plane: { planeElement: Record<string, never>[] } }[] }).diagrams[0].plane
    .planeElement) {
    const bounds = (pe.label as { bounds?: unknown } | undefined)?.bounds;
    if (bounds) out.set((pe.bpmnElement as { id: string }).id, bounds);
  }
  return out;
}

const TASKS: [string, number, number][] = [
  ['a', 0, 100],
  ['b', 600, 100],
  ['c', 600, 400],
];
// The library's labels: "Yes" halfway along its line, "No" on the line between the lanes.
const YES_NO: Flow[] = [
  ['f0', 'a', 'g', '', [[100, 140], [200, 140]]],
  ['f1', 'g', 'b', 'Yes', [[250, 140], [600, 140]], box(416, 120, 19, 14)],
  ['f2', 'g', 'c', 'No', [[225, 165], [225, 440], [600, 440]], box(230, 293, 15, 14)],
];

describe('placeBranchLabels', () => {
  it('puts each branch name beside its first segment, close to the gateway and off the lane line', async () => {
    const xml = diagram(YES_NO, TASKS);
    const before = await layoutQuality(xml);
    expect(before.soft.branchLabelFar).toBe(2);
    expect(before.soft.labelOnBorder).toBe(1);

    const polished = await polishLayout(xml);
    const q = await layoutQuality(polished);
    expect(q.soft.branchLabelFar).toBe(0);
    expect(q.soft.labelOnBorder).toBe(0);
    expect(q.defects).toEqual([]);
    const placed = await labels(polished);
    // Above the line that leaves the right vertex, 4 px along.
    expect(placed.get('f1')).toMatchObject({ x: 254, y: 140 - 5 - 14 });
    // Right of the line that leaves the bottom vertex, 4 px down.
    expect(placed.get('f2')).toMatchObject({ x: 230, y: 169 });
    expect(await polishLayout(polished)).toBe(polished);
  });

  it('keeps a name close along its line when both sides of its start are taken', async () => {
    // Tasks w1 and w2 flank the start of f2's line (x 225, y 165..250); the middle of that line is
    // the lane border, so the name used to land halfway along the next segment, 200 px away.
    const placed = await labels(await polishLayout(diagram(YES_NO, [...TASKS, ['w1', 235, 170], ['w2', 110, 170]])));
    const f2 = placed.get('f2')!;
    expect(f2.x).toBe(230);
    expect(f2.y).toBeGreaterThanOrEqual(250);
    expect(f2.y + f2.height).toBeLessThanOrEqual(292);
  });

  it('starts the name of a default flow past its slash marker', async () => {
    const xml = diagram(YES_NO, TASKS, ' default="f1"');
    const placed = await labels(await polishLayout(xml));
    expect(placed.get('f1')).toMatchObject({ x: 264, y: 121 });
  });

  it('names a branch where it leaves a shared trunk, not on the trunk', async () => {
    // Two branches go down the same line from the bottom vertex and part at y 240 and y 440.
    const tasks: [string, number, number][] = [
      ['a', 0, 100],
      ['b', 600, 100],
      ['c', 600, 200],
      ['d', 600, 400],
    ];
    const flows: Flow[] = [
      ['f0', 'a', 'g', '', [[100, 140], [200, 140]]],
      ['f1', 'g', 'b', 'Billing', [[250, 140], [600, 140]], box(400, 120, 33, 14)],
      ['f2', 'g', 'c', 'Delivery', [[225, 165], [225, 240], [600, 240]], box(230, 180, 40, 14)],
      ['f3', 'g', 'd', 'Other', [[225, 165], [225, 440], [600, 440]], box(230, 350, 30, 14)],
    ];
    const polished = await polishLayout(diagram(flows, tasks));
    const placed = await labels(polished);
    // The polish moves f3's trunk 18 px aside (x 207), so each branch has a line of its own from
    // the gateway and its name sits at its start: f2 right of its line, f3 left of its own.
    expect(placed.get('f2')).toMatchObject({ x: 225 + 5, y: 165 + 4 });
    expect(placed.get('f3')).toMatchObject({ x: 207 - 5 - 28, y: 147 + 24 });
    expect((await layoutQuality(polished)).soft.branchLabelFar).toBe(0);
  });
});
