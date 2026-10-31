// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getTemplate, listTemplates } from '@/features/chat/templates';
import { validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { edgeWaypoints } from './diWaypoints';
import { autoLayoutXml } from './autoLayout';
import { graphToXml } from './graphToXml';
import { polishLayout } from './polishLayout';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import { diIssues } from './testing/diShape';

const NOW = '2026-01-01T00:00:00.000Z';

function graph(over: Record<string, unknown>) {
  return RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Process', kind: 'process' },
    ...over,
  });
}

// The XSD check needs xmllint; like the sibling lint tests, say nothing when it is not installed.
const expectXsdValid = async (xml: string, label?: string) => {
  const { xsd } = await validateBpmn(xml);
  if (xsd.status !== 'skipped') expect(xsd.output, label).toBe('');
};

const render = (g: RichGraph) => graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));

const simple = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Begin' },
    { id: 'A', type: 'bpmn:UserTask', name: 'Check' },
    { id: 'B', type: 'bpmn:Task', name: 'Late' },
    { id: 'T', type: 'bpmn:BoundaryEvent', name: 'Timeout', attachedTo: 'A', eventDefinition: 'timer' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'Done' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'E', label: 'ok' },
    { id: 'F3', from: 'T', to: 'B' },
    { id: 'F4', from: 'B', to: 'E' },
  ],
});

const annotated = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Begin' },
    { id: 'A', type: 'bpmn:Task', name: 'Check' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'Done' },
    { id: 'N', type: 'bpmn:TextAnnotation', name: '', text: 'Note' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'E' },
    { id: 'F3', from: 'N', to: 'A', kind: 'association' },
  ],
});

const lanes = graph({
  process: { id: 'P', name: 'Process', kind: 'collaboration' },
  lanes: [
    { id: 'L1', name: 'Sales', order: 0 },
    { id: 'L2', name: 'Ops', order: 1 },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Begin', laneId: 'L1' },
    { id: 'A', type: 'bpmn:Task', name: 'Pack', laneId: 'L2' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'Done', laneId: 'L1' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'E' },
  ],
});

const pools = graph({
  process: { id: 'P', name: 'Process', kind: 'collaboration' },
  pools: [
    { id: 'PA', name: 'Shop' },
    { id: 'PB', name: 'Bank' },
  ],
  lanes: [
    { id: 'LA', name: 'Clerk', order: 0, poolId: 'PA' },
    { id: 'LB', name: 'Teller', order: 0, poolId: 'PB' },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Order', laneId: 'LA' },
    { id: 'A', type: 'bpmn:SendTask', name: 'Ask', laneId: 'LA' },
    { id: 'R', type: 'bpmn:ReceiveTask', name: 'Receive', laneId: 'LB' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'Paid', laneId: 'LB' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'R', to: 'E' },
    { id: 'M1', from: 'A', to: 'R', kind: 'message' },
  ],
});

describe('graphToXml writes edge waypoints', () => {
  it.each([
    ['simple', simple],
    ['lanes', lanes],
    ['two pools with a message flow', pools],
  ])('%s: valid DI and XSD', async (_name, g) => {
    const xml = render(g);
    expect(xml).toContain('<di:waypoint');
    expect(await diIssues(xml)).toEqual([]);
    await expectXsdValid(xml);
  });

  it('an association edge has waypoints', async () => {
    const xml = render(annotated);
    expect(xml).toMatch(/BPMNEdge id="Edge_F3"[^>]*>\s*<di:waypoint/);
    expect(await diIssues(xml)).toEqual([]);
  });

  it('every bundled template is valid DI and XSD', async () => {
    for (const { id } of listTemplates('en')) {
      const xml = render(getTemplate(id, 'en'));
      expect(await diIssues(xml), id).toEqual([]);
      await expectXsdValid(xml, id);
    }
  }, 60_000);
});

describe('edgeWaypoints', () => {
  const box = (x: number, y: number, width = 100, height = 80) => ({ x, y, width, height });

  it('goes around a shape on the way, on the right', () => {
    const route = edgeWaypoints(box(0, 0), box(0, 400), [box(0, 200)]);
    expect(route).toEqual([
      { x: 100, y: 40 },
      { x: 160, y: 40 },
      { x: 160, y: 440 },
      { x: 100, y: 440 },
    ]);
    expect(edgeWaypoints(box(0, 0), box(0, 200), [box(0, 400)])).toHaveLength(2);
  });

  it('goes right-mid to left-mid for a target on the same row', () => {
    expect(edgeWaypoints(box(0, 0), box(200, 0))).toEqual([
      { x: 100, y: 40 },
      { x: 200, y: 40 },
    ]);
  });

  it('adds an elbow at the mid X when the rows differ', () => {
    expect(edgeWaypoints(box(0, 0), box(200, 100))).toEqual([
      { x: 100, y: 40 },
      { x: 150, y: 40 },
      { x: 150, y: 140 },
      { x: 200, y: 140 },
    ]);
  });

  it('goes bottom to top when the columns overlap, top to bottom for a target above', () => {
    expect(edgeWaypoints(box(0, 0), box(0, 200))).toEqual([
      { x: 50, y: 80 },
      { x: 50, y: 200 },
    ]);
    expect(edgeWaypoints(box(0, 200), box(40, 0))[0]).toEqual({ x: 50, y: 200 });
  });

  it('goes right to left for a target on the left', () => {
    expect(edgeWaypoints(box(300, 0), box(0, 0))).toEqual([
      { x: 300, y: 40 },
      { x: 100, y: 40 },
    ]);
  });

  it('loops a self edge and rounds the points', () => {
    const loop = edgeWaypoints(box(0, 0), box(0, 0));
    expect(loop.length).toBeGreaterThanOrEqual(2);
    for (const p of edgeWaypoints(box(0.4, 0.4, 36, 36), box(100.6, 50.2, 36, 36))) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
    }
  });
});

// The schema lists a process or subprocess's flow elements before its artifacts.
describe('graphToXml child order', () => {
  const rich = graph({
    process: { id: 'P', name: 'Process', kind: 'collaboration' },
    lanes: [{ id: 'L1', name: 'Sales', order: 0 }],
    elements: [
      { id: 'N0', type: 'bpmn:TextAnnotation', name: '', text: 'Process note' },
      { id: 'S', type: 'bpmn:StartEvent', name: 'Begin', laneId: 'L1' },
      { id: 'A', type: 'bpmn:ScriptTask', name: 'Calc', laneId: 'L1', loop: { type: 'sequential' }, group: 'Checks' },
      { id: 'SP', type: 'bpmn:SubProcess', name: 'Pack', laneId: 'L1', group: 'Checks' },
      { id: 'SPS', type: 'bpmn:StartEvent', name: 'In', subprocessId: 'SP' },
      { id: 'SPT', type: 'bpmn:Task', name: 'Pick', subprocessId: 'SP' },
      { id: 'N1', type: 'bpmn:TextAnnotation', name: '', text: 'Inner note', subprocessId: 'SP' },
      { id: 'SPE', type: 'bpmn:EndEvent', name: 'Out', subprocessId: 'SP' },
      { id: 'D', type: 'bpmn:DataObjectReference', name: 'Order' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'Done', laneId: 'L1' },
      { id: 'G', type: 'bpmn:Group', name: 'Checks' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'A' },
      { id: 'F2', from: 'A', to: 'SP' },
      { id: 'F3', from: 'SP', to: 'E' },
      { id: 'C1', from: 'SPS', to: 'SPT' },
      { id: 'C2', from: 'SPT', to: 'SPE' },
      { id: 'X1', from: 'N0', to: 'A', kind: 'association' },
      { id: 'X2', from: 'N1', to: 'SPT', kind: 'association' },
    ],
  });

  it('passes the XSD with annotations, associations and groups in a process and a subprocess', async () => {
    const xml = render(rich);
    await expectXsdValid(xml);
    expect(await diIssues(xml)).toEqual([]);
  });

  it('writes the artifacts after the flow elements', () => {
    const xml = render(rich);
    const process = /<bpmn:process[\s\S]*<\/bpmn:process>/.exec(xml)?.[0] ?? '';
    expect(process.lastIndexOf('<bpmn:sequenceFlow')).toBeLessThan(process.indexOf('<bpmn:textAnnotation id="N0"'));
    const sub = /<bpmn:subProcess[\s\S]*<\/bpmn:subProcess>/.exec(xml)?.[0] ?? '';
    expect(sub.lastIndexOf('<bpmn:sequenceFlow')).toBeLessThan(sub.indexOf('<bpmn:textAnnotation id="N1"'));
    // Associations are artifacts too.
    expect(process.lastIndexOf('<bpmn:sequenceFlow')).toBeLessThan(process.indexOf('<bpmn:association id="X1"'));
    expect(sub.lastIndexOf('<bpmn:sequenceFlow')).toBeLessThan(sub.indexOf('<bpmn:association id="X2"'));
  });

  it('puts categoryValueRef before incoming and outgoing', () => {
    const task = /<bpmn:scriptTask id="A"[\s\S]*?<\/bpmn:scriptTask>/.exec(render(rich))?.[0] ?? '';
    expect(task).toContain('<bpmn:categoryValueRef>');
    expect(task.indexOf('<bpmn:categoryValueRef>')).toBeLessThan(task.indexOf('<bpmn:incoming>'));
    expect(task.indexOf('<bpmn:incoming>')).toBeLessThan(task.indexOf('<bpmn:outgoing>'));
    expect(task.indexOf('<bpmn:outgoing>')).toBeLessThan(task.indexOf('<bpmn:multiInstanceLoopCharacteristics'));
  });
});

describe('graphToXml child order, every element kind', () => {
  const kitchen = graph({
    process: { id: 'P', name: 'Process', kind: 'collaboration' },
    description: 'd',
    lanes: [
      { id: 'L1', name: 'Sales', order: 0, description: 'Lane doc' },
      { id: 'L2', name: 'Ops', order: 1 },
    ],
    messages: [{ id: 'Msg_1', name: 'Order' }],
    signals: [{ id: 'Sig_1', name: 'Alarm' }],
    errors: [{ id: 'Err_1', name: 'Fail', code: 'E1' }],
    escalations: [{ id: 'Esc_1', name: 'Up', code: 'U1' }],
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Begin', laneId: 'L1', description: 'doc', eventDefinition: 'message', ref: 'Msg_1' },
      { id: 'GW', type: 'bpmn:ExclusiveGateway', name: 'Ok?', laneId: 'L1', description: 'doc' },
      { id: 'T', type: 'bpmn:UserTask', name: 'Check', laneId: 'L1', description: 'doc', loop: { type: 'standard', condition: 'x > 1', maximum: 3 }, group: 'Checks' },
      { id: 'MI', type: 'bpmn:Task', name: 'Each', laneId: 'L2', loop: { type: 'parallel', cardinality: '3', completionCondition: 'done' } },
      { id: 'SC', type: 'bpmn:ScriptTask', name: 'Calc', laneId: 'L2', script: 'x', scriptFormat: 'javascript', loop: { type: 'sequential' } },
      { id: 'CA', type: 'bpmn:CallActivity', name: 'Call', laneId: 'L2', calledElement: 'Other', description: 'doc' },
      { id: 'TR', type: 'bpmn:Transaction', name: 'Tx', laneId: 'L2', transaction: { method: '##Compensate' } },
      { id: 'TS', type: 'bpmn:Task', name: 'In tx', subprocessId: 'TR' },
      { id: 'AH', type: 'bpmn:AdHocSubProcess', name: 'Adhoc', laneId: 'L2' },
      { id: 'AT', type: 'bpmn:Task', name: 'In adhoc', subprocessId: 'AH' },
      { id: 'BE', type: 'bpmn:BoundaryEvent', name: 'Late', attachedTo: 'T', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1M' } },
      { id: 'BE2', type: 'bpmn:BoundaryEvent', name: 'Err', attachedTo: 'SC', eventDefinition: 'error', ref: 'Err_1' },
      { id: 'IT', type: 'bpmn:IntermediateThrowEvent', name: 'Alarm', laneId: 'L2', eventDefinition: 'signal', ref: 'Sig_1' },
      { id: 'IC', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', laneId: 'L2', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1M' } },
      { id: 'EG', type: 'bpmn:EventBasedGateway', name: '', laneId: 'L2' },
      { id: 'DS', type: 'bpmn:DataStoreReference', name: 'Store' },
      { id: 'DO', type: 'bpmn:DataObjectReference', name: 'Doc', group: 'Checks' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'Done', laneId: 'L1', eventDefinition: 'terminate' },
      { id: 'N', type: 'bpmn:TextAnnotation', name: '', text: 'Note' },
      { id: 'G', type: 'bpmn:Group', name: 'Checks' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'GW', description: 'flow doc' },
      { id: 'F2', from: 'GW', to: 'T', label: 'yes', condition: 'ok', default: true },
      { id: 'F3', from: 'GW', to: 'MI', label: 'no' },
      { id: 'F4', from: 'T', to: 'SC' },
      { id: 'F5', from: 'MI', to: 'SC' },
      { id: 'F6', from: 'SC', to: 'CA' },
      { id: 'F7', from: 'CA', to: 'TR' },
      { id: 'F8', from: 'TR', to: 'AH' },
      { id: 'F9', from: 'AH', to: 'IT' },
      { id: 'F10', from: 'IT', to: 'EG' },
      { id: 'F11', from: 'EG', to: 'IC' },
      { id: 'F12', from: 'IC', to: 'E' },
      { id: 'F13', from: 'BE', to: 'E' },
      { id: 'F14', from: 'BE2', to: 'E' },
      { id: 'A1', from: 'N', to: 'T', kind: 'association' },
    ],
  });

  it('passes the XSD', async () => {
    const xml = render(kitchen);
    await expectXsdValid(xml);
  });
});

// Black boxes only: nothing lays the diagram out, so the routes written by graphToXml are final.
describe('pools without a process', () => {
  const blackBoxes = graph({
    process: { id: 'P', name: 'Partners', kind: 'collaboration' },
    pools: [
      { id: 'p_a', name: 'Customer', blackBox: true },
      { id: 'p_b', name: 'Supplier', blackBox: true },
      { id: 'p_c', name: 'Bank', blackBox: true },
    ],
    elements: [],
    flows: [
      { id: 'm1', from: 'p_a', to: 'p_b', kind: 'message', label: 'Order' },
      { id: 'm2', from: 'p_b', to: 'p_c', kind: 'message', label: 'Payment' },
      { id: 'm3', from: 'p_c', to: 'p_a', kind: 'message', label: 'Statement' },
    ],
  });

  const shapes = (xml: string) =>
    [...xml.matchAll(/<bpmndi:BPMNShape id="Shape_(\w+)"[^>]*>\s*<dc:Bounds x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g)].map((m) => ({
      id: m[1],
      x: +m[2],
      y: +m[3],
      width: +m[4],
      height: +m[5],
    }));
  const route = (xml: string, id: string) =>
    [...(new RegExp(`<bpmndi:BPMNEdge id="Edge_${id}"[^>]*>([\\s\\S]*?)</bpmndi:BPMNEdge>`).exec(xml)?.[1] ?? '').matchAll(/<di:waypoint x="(\d+)" y="(\d+)"/g)].map((m) => ({ x: +m[1], y: +m[2] }));

  it('routes a flow past the pool between its ends, and is valid DI', async () => {
    const xml = render(blackBoxes);
    expect(await diIssues(xml)).toEqual([]);
    await expectXsdValid(xml);
    const [, middle] = shapes(xml).sort((a, b) => a.y - b.y);
    expect(shapes(xml)).toHaveLength(3);
    for (const p of route(xml, 'm3')) {
      expect(p.x >= middle!.x + middle!.width || p.y < middle!.y || p.y > middle!.y + middle!.height).toBe(true);
    }
    // The vertical stretch of the detour is clear of every pool.
    const right = Math.max(...shapes(xml).map((s) => s.x + s.width));
    const [, bendDown, bendUp] = route(xml, 'm3');
    expect(bendDown.x).toBeGreaterThan(right);
    expect(bendUp.x).toBeGreaterThan(right);
  });

  it('is laid out and polished in one go, so a second polish changes nothing', async () => {
    const result = await autoLayoutXml(render(blackBoxes));
    expect(result.ok).toBe(true);
    if (result.ok) expect(await polishLayout(result.xml)).toBe(result.xml);
  });
});
