import { describe, expect, it } from 'vitest';
import type { GraphOp } from './graphDiff';
import { isStructuralEdit, layoutRegressions, needsFreshLayout } from './layoutPolicy';

const element = { id: 'n', type: 'bpmn:Task' as const, name: 'N' };
const flow = { id: 'f', from: 'a', to: 'b', kind: 'sequence' as const };

describe('isStructuralEdit', () => {
  const structural: [string, GraphOp[], boolean][] = [
    ['an added element', [{ kind: 'create-element', element }], false],
    ['a removed element', [{ kind: 'remove-element', id: 'n' }], false],
    ['an added flow', [{ kind: 'create-flow', flow }], false],
    ['a removed flow', [{ kind: 'remove-flow', id: 'f' }], false],
    ['a flow that now starts elsewhere', [{ kind: 'update-flow', id: 'f', patch: { from: 'c' } }], false],
    ['a flow that now ends elsewhere', [{ kind: 'update-flow', id: 'f', patch: { to: 'c' } }], false],
    ['an element moved to another lane', [{ kind: 'update-element', id: 'n', patch: { laneId: 'L2' } }], false],
    ['changed containers', [], true],
  ];
  it.each(structural)('counts %s', (_name, ops, containersChanged) => {
    expect(isStructuralEdit(ops, containersChanged)).toBe(true);
  });

  const cosmetic: [string, GraphOp[]][] = [
    ['a rename', [{ kind: 'update-element', id: 'n', patch: { name: 'X' } }]],
    ['a type change', [{ kind: 'update-element', id: 'n', patch: { type: 'bpmn:UserTask' } }]],
    ['a loop', [{ kind: 'update-element', id: 'n', patch: { loop: { type: 'standard' } } }]],
    ['a flow label', [{ kind: 'update-flow', id: 'f', patch: { label: 'Yes' } }]],
    ['a flow condition', [{ kind: 'update-flow', id: 'f', patch: { condition: 'x > 1' } }]],
    ['nothing', []],
  ];
  it.each(cosmetic)('does not count %s', (_name, ops) => {
    expect(isStructuralEdit(ops, false)).toBe(false);
  });
});

describe('needsFreshLayout', () => {
  it('asks for a fresh layout only for a structural edit on a diagram never arranged by hand', () => {
    expect(needsFreshLayout(false, true)).toBe(true);
    expect(needsFreshLayout(true, true)).toBe(false);
    expect(needsFreshLayout(false, false)).toBe(false);
    expect(needsFreshLayout(true, false)).toBe(false);
  });
});

type Box = [id: string, x: number, y: number];

// Three tasks in one process; `a` -> `b` runs along y = 140 unless told otherwise.
function diagram(boxes: Box[], edge: Array<[number, number]> = [[200, 140], [300, 140]]): string {
  const shapes = boxes
    .map(
      ([id, x, y]) =>
        `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="100" height="80"/></bpmndi:BPMNShape>`,
    )
    .join('');
  const points = edge.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:task id="a"/><bpmn:task id="b"/><bpmn:task id="c"/>
    <bpmn:sequenceFlow id="f" sourceRef="a" targetRef="b"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${shapes}
    <bpmndi:BPMNEdge id="f_di" bpmnElement="f">${points}</bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const clean = diagram([['a', 100, 100], ['b', 300, 100], ['c', 500, 100]]);

describe('layoutRegressions', () => {
  it('is empty when the edit leaves the arrangement clean', async () => {
    const after = diagram([['a', 100, 100], ['b', 300, 100], ['c', 500, 300]]);
    expect(await layoutRegressions(clean, after)).toEqual([]);
  });

  it('reports a new overlap', async () => {
    const after = diagram([['a', 100, 100], ['b', 300, 100], ['c', 340, 120]]);
    const found = await layoutRegressions(clean, after);
    expect(found.map((issue) => issue.code)).toEqual(['node-overlap']);
  });

  it('reports a new edge through a shape', async () => {
    const after = diagram([['a', 100, 100], ['b', 500, 100], ['c', 300, 100]], [[200, 140], [500, 140]]);
    const found = await layoutRegressions(clean, after);
    expect(found.some((issue) => issue.code === 'edge-through-shape')).toBe(true);
  });

  it('ignores a problem the canvas already had', async () => {
    const messy = diagram([['a', 100, 100], ['b', 300, 100], ['c', 340, 120]]);
    // Same pair overlapping before and after, but listed in the other order.
    const after = diagram([['c', 340, 120], ['b', 300, 100], ['a', 100, 100]]);
    expect(await layoutRegressions(messy, after)).toEqual([]);
  });

  it('only watches overlap and edge-through-shape', async () => {
    // A diagonal edge is a layout problem too, but not one this check reacts to.
    const after = diagram([['a', 100, 100], ['b', 300, 100], ['c', 500, 100]], [[200, 140], [300, 160]]);
    expect(await layoutRegressions(clean, after)).toEqual([]);
  });

  it('fails open when a canvas cannot be read', async () => {
    expect(await layoutRegressions(null, clean)).toEqual([]);
    expect(await layoutRegressions(clean, null)).toEqual([]);
    expect(await layoutRegressions(clean, '<not xml')).toEqual([]);
  });
});
