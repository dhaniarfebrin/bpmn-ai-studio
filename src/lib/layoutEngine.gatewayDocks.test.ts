// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { layoutProcess } from './layoutEngine/index.js';
import { readPlanes, type Edge, type Moddle } from './polishLayout/model';

// The engine gives every flow of a split or merge gateway its own dock (F2). The XML has no
// <bpmn:incoming>/<bpmn:outgoing> references, like the XML the app generates.

const task = (id: string) => `<bpmn:task id="${id}" name="${id}" />`;
const flow = (id: string, from: string, to: string) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}" />`;
const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P" isExecutable="false">${body}</bpmn:process>
</bpmn:definitions>`;

async function edges(source: string): Promise<Edge[]> {
  const { xml: laidOut } = await layoutProcess(source);
  const { rootElement } = await (new BpmnModdle() as Moddle).fromXML(laidOut);
  return readPlanes(rootElement).flatMap((plane) => plane.edges);
}

const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;

describe('layout engine gateway docks', () => {
  it('gives each branch of a three-way fork and each flow into its join a dock of its own', async () => {
    // One lane per branch, so all three branches leave on the same side of the fork.
    const lane = (id: string, nodes: string[]) =>
      `<bpmn:lane id="${id}">${nodes.map((n) => `<bpmn:flowNodeRef>${n}</bpmn:flowNodeRef>`).join('')}</bpmn:lane>`;
    const all = await edges(
      xml(
        [
          `<bpmn:laneSet id="LS">${lane('L1', ['s', 'fork', 'a', 'join', 'e'])}${lane('L2', ['b'])}${lane('L3', ['c'])}</bpmn:laneSet>`,
          '<bpmn:startEvent id="s" />',
          '<bpmn:parallelGateway id="fork" />',
          '<bpmn:parallelGateway id="join" />',
          '<bpmn:endEvent id="e" />',
          task('a'),
          task('b'),
          task('c'),
          flow('f0', 's', 'fork'),
          flow('fa', 'fork', 'a'),
          flow('fb', 'fork', 'b'),
          flow('fc', 'fork', 'c'),
          flow('ja', 'a', 'join'),
          flow('jb', 'b', 'join'),
          flow('jc', 'c', 'join'),
          flow('f9', 'join', 'e'),
        ].join(''),
      ),
    );
    const out = all.filter((e) => e.source?.id === 'fork').map((e) => key(e.pts[0]));
    const into = all.filter((e) => e.target?.id === 'join').map((e) => key(e.pts[e.pts.length - 1]));
    expect(out).toHaveLength(3);
    expect(new Set(out).size).toBe(3);
    expect(into).toHaveLength(3);
    expect(new Set(into).size).toBe(3);
  });

  it('keeps a flow into a gateway off the vertex a branch leaves by', async () => {
    // `top` and `low` sit on rows of their own, so the flow from `top` and a branch to `low`
    // would both use a top or bottom vertex of `gw`.
    const all = await edges(
      xml(
        [
          '<bpmn:startEvent id="s" />',
          '<bpmn:exclusiveGateway id="split" />',
          '<bpmn:exclusiveGateway id="gw" />',
          '<bpmn:endEvent id="e1" />',
          '<bpmn:endEvent id="e2" />',
          '<bpmn:endEvent id="e3" />',
          task('top'),
          task('mid'),
          task('low'),
          task('high'),
          flow('f0', 's', 'split'),
          flow('f1', 'split', 'top'),
          flow('f2', 'split', 'mid'),
          flow('f3', 'top', 'gw'),
          flow('f4', 'mid', 'gw'),
          flow('f5', 'gw', 'low'),
          flow('f6', 'gw', 'high'),
          flow('f7', 'gw', 'e3'),
          flow('f8', 'low', 'e1'),
          flow('f9', 'high', 'e2'),
        ].join(''),
      ),
    );
    const leaving = all.filter((e) => e.source?.id === 'gw').map((e) => key(e.pts[0]));
    const arriving = all.filter((e) => e.target?.id === 'gw').map((e) => key(e.pts[e.pts.length - 1]));
    expect(new Set([...leaving, ...arriving]).size).toBe(leaving.length + arriving.length);
  });
});
