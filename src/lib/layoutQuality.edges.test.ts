// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getTemplate } from '../features/chat/templates';
import { layoutQuality } from './layoutQuality';
import { RichGraph } from './richGraphSchema';
import { renderCase } from './testing/layoutCorpusCases';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const bounds = (x: number, y: number, w: number, h: number) => `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const shape = (id: string, b: string) => `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">${b}</bpmndi:BPMNShape>`;
const edge = (id: string, pts: [number, number][]) =>
  `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('')}</bpmndi:BPMNEdge>`;
const processDiagram = (semantics: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D"><bpmn:process id="P">${semantics}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
const tasks = (...ids: string[]) => ids.map((id) => `<bpmn:task id="${id}"/>`).join('');
const flow = (id: string, from: string, to: string) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}"/>`;

describe('layoutQuality edge metrics', () => {
  it('counts a message flow through a pool that is neither of its ends', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D"><bpmn:collaboration id="C"><bpmn:participant id="P1" processRef="A"/><bpmn:participant id="P2"/><bpmn:participant id="P3"/><bpmn:messageFlow id="m" sourceRef="a" targetRef="P3"/><bpmn:messageFlow id="ok" sourceRef="a" targetRef="P2"/></bpmn:collaboration><bpmn:process id="A"><bpmn:task id="a"/></bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="C">${
      shape('P1', bounds(0, 0, 600, 200)) +
      shape('P2', bounds(0, 280, 600, 60)) +
      shape('P3', bounds(0, 420, 600, 60)) +
      shape('a', bounds(100, 60, 100, 80)) +
      edge('m', [[150, 140], [150, 420]]) +
      edge('ok', [[175, 140], [175, 280]])
    }</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
    const q = await layoutQuality(xml);
    expect(q.hard.messageThroughPool).toBe(1);
    expect(q.defects).toEqual(['messageThroughPool m P2']);
  });

  it('counts two flows on one line, two flows a few pixels apart, and a crossing at an arrowhead', async () => {
    const xml = processDiagram(
      tasks('a', 'b', 'c', 'd', 'e', 'h') + flow('f1', 'a', 'b') + flow('f2', 'a', 'c') + flow('f3', 'd', 'e') + flow('f4', 'h', 'b'),
      shape('a', bounds(0, 0, 100, 80)) +
        shape('b', bounds(400, 0, 100, 80)) +
        shape('c', bounds(400, 460, 100, 80)) +
        shape('d', bounds(0, 300, 100, 80)) +
        shape('e', bounds(400, 120, 100, 80)) +
        shape('h', bounds(340, -200, 100, 80)) +
        // f1 and f2 share 150 px of y=40; f3 climbs 8 px beside f2; f4 crosses f1 10 px before its arrowhead.
        edge('f1', [[100, 40], [400, 40]]) +
        edge('f2', [[100, 40], [250, 40], [250, 500], [400, 500]]) +
        edge('f3', [[100, 340], [242, 340], [242, 160], [400, 160]]) +
        edge('f4', [[390, -120], [390, 60], [400, 60]]),
    );
    const q = await layoutQuality(xml);
    expect(q.soft.sharedSegments).toBe(1);
    expect(q.soft.doubleTracks).toBe(1);
    expect(q.soft.arrowCrossings).toBe(1);
    expect(q.notes).toEqual(expect.arrayContaining(['sharedSegments f1 f2', 'doubleTracks f2 f3', 'arrowCrossings f1 f4']));
  });
});

// The audit's diagrams with message flows, through the whole pipeline.
const hand = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/fixtures/layout-corpus.json'), 'utf8')) as Record<string, unknown>;

describe('message flows in the laid-out audit diagrams', () => {
  for (const name of ['mp1-shop-courier', 'mp2-loan-pingpong', 'mp3-two-blackboxes']) {
    it(`${name}: no message flow through another pool, on or beside another flow, or across an arrowhead`, async () => {
      const { xml, laidOut } = await renderCase(RichGraph.parse(hand[name]));
      expect(laidOut).toBe(true);
      const q = await layoutQuality(xml);
      expect(q.defects).toEqual([]);
      const messageIds = new Set([...xml.matchAll(/<bpmn:messageFlow id="([^"]+)"/g)].map((m) => m[1]));
      const bad = q.notes.filter(
        (note) => /^(sharedSegments|doubleTracks|arrowCrossings|labelOver)/.test(note) && note.split(' ').some((id) => messageIds.has(id)),
      );
      expect(bad).toEqual([]);
    });
  }
});

// Q4 audit #4 and #9: merges on one trunk, in and out on one side, a crossing at an arrowhead.
describe('sequence flows in the laid-out audit diagrams', () => {
  const graphs: [string, RichGraph][] = [
    ...(['leave-request', 'customer-complaint', 'invoice-approval', 'it-incident'] as const).map(
      (id): [string, RichGraph] => [`template ${id}`, getTemplate(id, 'en')],
    ),
    ...['step3', 'annotations', 'subprocess'].map((name): [string, RichGraph] => [name, RichGraph.parse(hand[name])]),
  ];
  for (const [name, graph] of graphs) {
    it(`${name}: no two flows on one line and no crossing at an arrowhead`, async () => {
      const { xml, laidOut } = await renderCase(graph);
      expect(laidOut).toBe(true);
      const q = await layoutQuality(xml);
      expect(q.defects).toEqual([]);
      expect(q.notes.filter((note) => /^(sharedSegments|arrowCrossings)/.test(note))).toEqual([]);
    });
  }
});

describe('layoutQuality shape hugs', () => {
  it('counts a flow that passes a few pixels beside a shape that is not one of its ends', async () => {
    const xml = processDiagram(
      tasks('a', 'b', 'c') + flow('f', 'a', 'b'),
      shape('a', bounds(0, 0, 100, 80)) +
        shape('b', bounds(400, 0, 100, 80)) +
        shape('c', bounds(200, 50, 100, 80)) +
        edge('f', [[100, 40], [400, 40]]),
    );
    const q = await layoutQuality(xml);
    expect(q.soft.shapeHugs).toBe(1);
    expect(q.notes).toContain('shapeHugs f c');
  });
});

describe('layoutQuality arrowheads', () => {
  it('counts a flow that runs through the arrowhead of another flow', async () => {
    const xml = processDiagram(
      tasks('a', 'b', 'c', 'd') + flow('f1', 'a', 'b') + flow('f2', 'c', 'd'),
      shape('a', bounds(0, 0, 100, 80)) +
        shape('b', bounds(300, 0, 100, 80)) +
        shape('c', bounds(150, 200, 100, 80)) +
        shape('d', bounds(150, -200, 100, 80)) +
        // f2 climbs along the left side of b, through f1's arrowhead at (300, 40).
        edge('f1', [[100, 40], [300, 40]]) +
        edge('f2', [[200, 200], [200, 150], [300, 150], [300, -60], [200, -60], [200, -120]]),
    );
    const q = await layoutQuality(xml);
    expect(q.notes).toContain('arrowCrossings f1 f2');
  });
});

describe('layoutQuality same-side flows', () => {
  it('counts a step that a flow enters on the side where another one leaves it', async () => {
    const xml = processDiagram(
      tasks('a', 'b', 'c') + flow('f1', 'a', 'b') + flow('f2', 'b', 'c'),
      shape('a', bounds(0, 0, 100, 80)) +
        shape('b', bounds(200, 200, 100, 80)) +
        shape('c', bounds(400, 0, 100, 80)) +
        edge('f1', [[100, 40], [230, 40], [230, 200]]) +
        edge('f2', [[270, 200], [270, 40], [400, 40]]),
    );
    const q = await layoutQuality(xml);
    expect(q.soft.sameSideFlows).toBe(1);
    expect(q.notes).toContain('sameSideFlows b top');
  });
});

describe('layoutQuality detours', () => {
  it('counts a flow more than twice as long as the way between its ends, plus 200 px', async () => {
    const xml = processDiagram(
      tasks('a', 'b', 'c') + flow('near', 'a', 'b') + flow('far', 'a', 'c'),
      shape('a', bounds(0, 0, 100, 80)) +
        shape('b', bounds(200, 0, 100, 80)) +
        shape('c', bounds(0, 200, 100, 80)) +
        edge('near', [[100, 40], [200, 40]]) +
        edge('far', [[50, 80], [50, 120], [700, 120], [700, 240], [100, 240]]),
    );
    const q = await layoutQuality(xml);
    expect(q.soft.detours).toBe(1);
    expect(q.notes).toContain('detours far');
  });
});
