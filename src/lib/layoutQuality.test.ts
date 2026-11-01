// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutQuality } from './layoutQuality';
import { laneDiagram, taskDiagram } from './testing/layoutXml';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const bounds = (x: number, y: number, w: number, h: number) => `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const shape = (id: string, b: string, label = '') =>
  `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">${b}${label ? `<bpmndi:BPMNLabel>${label}</bpmndi:BPMNLabel>` : ''}</bpmndi:BPMNShape>`;
const edge = (id: string, pts: [number, number][]) =>
  `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('')}</bpmndi:BPMNEdge>`;
const processDiagram = (semantics: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D"><bpmn:process id="P">${semantics}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

const hard = async (xml: string) => (await layoutQuality(xml)).hard;

describe('layoutQuality', () => {
  it('finds nothing wrong in a clean diagram', async () => {
    const q = await layoutQuality(taskDiagram([['a', 0, 100], ['b', 300, 100]], [['f', 'a', 'b', [[100, 140], [300, 140]]]]));
    expect(q.defects).toEqual([]);
    expect(q.soft).toEqual({
      labelOverLabel: 0,
      labelOverEdge: 0,
      gatewaySharedLines: 0,
      crossings: 0,
      bends: 0,
      branchLabelFar: 0,
      labelOnBorder: 0,
      labelTall: 0,
      sharedSegments: 0,
      doubleTracks: 0,
      arrowCrossings: 0,
      shapeHugs: 0,
      sameSideFlows: 0,
      detours: 0,
      excursions: 0,
      mainBranchBent: 0,
      negativeUp: 0,
      labelOutsideContainer: 0,
    });
    expect(q.area).toBe(400 * 80);
  });

  it('counts overlapping nodes', async () => {
    expect((await hard(taskDiagram([['a', 0, 100], ['b', 50, 120]]))).nodeOverlap).toBe(1);
  });

  it('counts an edge through a shape that is not one of its ends', async () => {
    const xml = taskDiagram([['a', 0, 100], ['m', 200, 100], ['b', 400, 100]], [['f', 'a', 'b', [[100, 140], [400, 140]]]]);
    expect((await layoutQuality(xml)).defects).toEqual(['edgeThroughShape f m']);
  });

  it('counts an end that is not on the outline of its shape, and a slanted segment', async () => {
    const xml = taskDiagram([['a', 0, 100], ['b', 300, 100]], [['f', 'a', 'b', [[50, 140], [300, 170]]]]);
    const q = await hard(xml);
    expect(q.endpointOffOutline).toBe(1);
    expect(q.diagonalSegment).toBe(1);
  });

  it('knows that an event is round and a gateway is a diamond', async () => {
    const semantics = '<bpmn:startEvent id="s"/><bpmn:exclusiveGateway id="g"/><bpmn:sequenceFlow id="f" sourceRef="s" targetRef="g"/>';
    const on = processDiagram(semantics, shape('s', bounds(0, 0, 36, 36)) + shape('g', bounds(100, -7, 50, 50)) + edge('f', [[36, 18], [100, 18]]));
    expect((await hard(on)).endpointOffOutline).toBe(0);
    // The box corner of the event and a point inside the gateway's box but off the diamond.
    const off = processDiagram(semantics, shape('s', bounds(0, 0, 36, 36)) + shape('g', bounds(100, -7, 50, 50)) + edge('f', [[36, 0], [105, 0]]));
    expect((await hard(off)).endpointOffOutline).toBe(2);
  });

  it('counts a label on a shape, on another label and on an edge', async () => {
    const semantics =
      '<bpmn:task id="t"/><bpmn:task id="u"/><bpmn:endEvent id="e" name="Done"/><bpmn:endEvent id="x" name="Gone"/><bpmn:sequenceFlow id="f" sourceRef="t" targetRef="u"/>';
    const xml = processDiagram(
      semantics,
      shape('t', bounds(0, 0, 100, 80)) +
        shape('u', bounds(300, 0, 100, 80)) +
        shape('e', bounds(200, 200, 36, 36), bounds(30, 60, 40, 14)) +
        shape('x', bounds(300, 200, 36, 36), bounds(150, 30, 40, 14)) +
        edge('f', [[100, 40], [300, 40]]),
    );
    const q = await layoutQuality(xml);
    expect(q.hard.labelOverShape).toBe(1);
    expect(q.soft.labelOverEdge).toBe(1);
  });

  it('counts a node outside its lane', async () => {
    expect((await hard(laneDiagram([['a', 550, 100]]))).nodeOutsideLane).toBe(1);
    expect((await hard(laneDiagram([['a', 100, 100]]))).nodeOutsideLane).toBe(0);
  });

  it('counts pools drawn out of their declared order', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D"><bpmn:collaboration id="C"><bpmn:participant id="P1" processRef="A"/><bpmn:participant id="P2" processRef="B"/></bpmn:collaboration><bpmn:process id="A"/><bpmn:process id="B"/><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="C">${shape('P1', bounds(0, 400, 600, 200))}${shape('P2', bounds(0, 0, 600, 200))}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
    expect((await hard(xml)).participantOrder).toBe(1);
  });

  it('counts crossings, bends and gateway branches that share a line', async () => {
    const semantics =
      '<bpmn:exclusiveGateway id="g"/><bpmn:task id="a"/><bpmn:task id="b"/><bpmn:sequenceFlow id="fa" sourceRef="g" targetRef="a"/><bpmn:sequenceFlow id="fb" sourceRef="g" targetRef="b"/>';
    const xml = processDiagram(
      semantics,
      shape('g', bounds(0, 175, 50, 50)) +
        shape('a', bounds(300, 0, 100, 80)) +
        shape('b', bounds(300, 300, 100, 80)) +
        edge('fa', [[50, 200], [200, 200], [200, 40], [300, 40]]) +
        edge('fb', [[50, 200], [200, 200], [200, 340], [300, 340]]),
    );
    const q = await layoutQuality(xml);
    expect(q.soft.gatewaySharedLines).toBe(1);
    expect(q.soft.bends).toBe(4);
    expect(q.notes).toEqual(['sharedSegments fa fb', 'gatewaySharedLines g out']);
  });

  it('counts a branch name far from where its branch starts, a label on a lane line, tall labels and cut words', async () => {
    const semantics =
      '<bpmn:laneSet id="LS"><bpmn:lane id="L1"><bpmn:flowNodeRef>g</bpmn:flowNodeRef><bpmn:flowNodeRef>a</bpmn:flowNodeRef><bpmn:flowNodeRef>s</bpmn:flowNodeRef><bpmn:flowNodeRef>e</bpmn:flowNodeRef></bpmn:lane><bpmn:lane id="L2"/></bpmn:laneSet>' +
      '<bpmn:startEvent id="s" name="Application received"/><bpmn:endEvent id="e" name="Kuota Tidak Cukup"/><bpmn:exclusiveGateway id="g"/><bpmn:task id="a"/>' +
      '<bpmn:sequenceFlow id="fa" name="Yes" sourceRef="g" targetRef="a"/>';
    const label = (b: string) => `<bpmndi:BPMNLabel>${b}</bpmndi:BPMNLabel>`;
    const xml = processDiagram(
      semantics,
      shape('L1', bounds(0, 0, 800, 300)) +
        shape('L2', bounds(0, 300, 800, 300)) +
        shape('g', bounds(100, 115, 50, 50)) +
        shape('a', bounds(500, 100, 100, 80)) +
        // Drawn as "Applicatio" / "n received" in a 54 px box; three lines in a 59 px box.
        shape('s', bounds(100, 200, 36, 36), bounds(91, 240, 54, 27)) +
        shape('e', bounds(300, 230, 36, 36), bounds(288, 270, 59, 40)) +
        `<bpmndi:BPMNEdge id="fa_di" bpmnElement="fa"><di:waypoint x="150" y="140"/><di:waypoint x="500" y="140"/>${label(bounds(310, 120, 19, 14))}</bpmndi:BPMNEdge>`,
    );
    const q = await layoutQuality(xml);
    expect(q.soft).toMatchObject({ branchLabelFar: 1, labelOnBorder: 1, labelTall: 1 });
    expect(q.notes).toEqual(['branchLabelFar fa', 'labelOnBorder e', 'labelTall e']);
    expect(q.hard.labelBreaksWord).toBe(1);
    expect(q.defects).toEqual(['labelBreaksWord s']);
  });

  it('counts task text that bpmn-js draws over the type icon or with a word cut in two', async () => {
    const semantics =
      '<bpmn:userTask id="u" name="Check the leave quota balance"/><bpmn:userTask id="ok" name="Check the leave quota balance"/>' +
      '<bpmn:task id="plain" name="Check the leave quota balance"/><bpmn:task id="w" name="Pneumonoultramicroscopicsilicovolcanoconiosis"/>' +
      '<bpmn:subProcess id="sp" name="Check the leave quota balance"/>';
    const xml = processDiagram(
      semantics,
      shape('u', bounds(0, 0, 100, 80)) +
        shape('ok', bounds(200, 0, 100, 100)) +
        shape('plain', bounds(400, 0, 100, 80)) +
        shape('w', bounds(600, 0, 100, 80)) +
        shape('sp', bounds(0, 200, 300, 200)).replace('bpmnElement="sp"', 'bpmnElement="sp" isExpanded="true"'),
    );
    const q = await layoutQuality(xml);
    expect(q.hard.taskTextOverIcon).toBe(2);
    expect(q.defects).toEqual(['taskTextOverIcon u', 'taskTextOverIcon w']);
  });
});
