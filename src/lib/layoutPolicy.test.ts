import { describe, expect, it } from 'vitest';
import type { GraphOp } from './graphDiff';
import {
  createdElementIds,
  isStructuralEdit,
  layoutRegressions,
  needsFreshLayout,
  restructuredIds,
} from './layoutPolicy';
import { laneDiagram, subprocessDiagram, taskDiagram } from './testing/layoutXml';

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

describe('restructuredIds', () => {
  it('names what the edit created, reconnected or moved to another container', () => {
    const ops: GraphOp[] = [
      { kind: 'create-element', element },
      { kind: 'create-flow', flow },
      { kind: 'update-flow', id: 'g', patch: { to: 'c' } },
      { kind: 'update-element', id: 'm', patch: { laneId: 'L2' } },
    ];
    expect(restructuredIds(ops)).toEqual(['n', 'f', 'g', 'm']);
  });

  it('leaves out renames, label edits and removals', () => {
    const ops: GraphOp[] = [
      { kind: 'update-element', id: 'n', patch: { name: 'X' } },
      { kind: 'update-flow', id: 'f', patch: { label: 'Yes' } },
      { kind: 'remove-element', id: 'e' },
      { kind: 'remove-flow', id: 'h' },
    ];
    expect(restructuredIds(ops)).toEqual([]);
  });
});

describe('createdElementIds', () => {
  it('names the shapes the edit created, not its flows or other changes', () => {
    const ops: GraphOp[] = [
      { kind: 'create-element', element },
      { kind: 'create-flow', flow },
      { kind: 'update-flow', id: 'g', patch: { to: 'c' } },
      { kind: 'remove-element', id: 'e' },
    ];
    expect(createdElementIds(ops)).toEqual(['n']);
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

  it('does not react to a layout problem it does not watch', async () => {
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

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe('layoutRegressions: every element counts', () => {
  const tasks = (m2: [string, number, number]): [string, number, number][] => [
    ['a', 0, 100],
    ['m1', 200, 100],
    m2,
    ['b', 600, 100],
  ];
  const through = (m2: [string, number, number]) =>
    taskDiagram(tasks(m2), [['f', 'a', 'b', [[100, 140], [600, 140]]]]);

  it('reports a second node an edge crosses, although it already crossed the first', async () => {
    // Before: f crosses m1 only (m2 is out of the way). After: m2 sits on f as well.
    const found = await layoutRegressions(through(['m2', 400, 300]), through(['m2', 400, 100]));

    expect(found.map((issue) => [issue.code, issue.message])).toEqual([['edge-through-shape', 'edge crosses node m2']]);
  });

  it('does not report the node it already crossed', async () => {
    expect(await layoutRegressions(through(['m2', 400, 100]), through(['m2', 400, 100]))).toEqual([]);
  });

  it('reports a node pushed out of its lane', async () => {
    const inside = laneDiagram([['a', 100, 100]]);
    const outside = laneDiagram([['a', 560, 100]]);

    expect(codes(await layoutRegressions(inside, outside))).toEqual(['node-outside-lane']);
    expect(await layoutRegressions(outside, outside)).toEqual([]);
  });

  it('reports children of a subprocess that now overlap', async () => {
    const apart = subprocessDiagram([['a', 50, 50], ['b', 300, 50]]);
    const stacked = subprocessDiagram([['a', 50, 50], ['b', 90, 70]]);

    // The same pair is a node-overlap too; the subprocess code is watched on its own.
    expect(codes(await layoutRegressions(apart, stacked))).toContain('subprocess-child-overlap');
    expect(await layoutRegressions(stacked, stacked)).toEqual([]);
  });

  describe('two flows on one stretch', () => {
    const [a, b, c] = [['a', 0, 100], ['b', 300, 0], ['c', 300, 200]] as [string, number, number][];
    const first: [string, string, string, [number, number][]] = ['f1', 'a', 'b', [[100, 140], [200, 140], [200, 40], [300, 40]]];
    const taskFork = (route: [number, number][]) =>
      taskDiagram([a, b, c], [first, ['f2', 'a', 'c', route]]);
    // `a` is a gateway: its branches must not read as one flow.
    const fork = (route: [number, number][]) =>
      taskFork(route).replace('<bpmn:task id="a"/>', '<bpmn:exclusiveGateway id="a"/>');
    const merged = fork([[100, 140], [250, 140], [250, 240], [300, 240]]);
    const apart = fork([[50, 180], [50, 240], [300, 240]]);

    it('does not tidy an arranged canvas because a new gateway branch shares a line', async () => {
      expect(await layoutRegressions(apart, merged)).toEqual([]);
    });

    it('lets a task start a second flow beside its first: that is how a new step is connected', async () => {
      const task = (route: [number, number][]) => taskFork(route);
      expect(await layoutRegressions(task([[50, 180], [50, 240], [300, 240]]), task([[100, 140], [250, 140], [250, 240], [300, 240]]))).toEqual([]);
    });

    it('does not report an overlap the canvas already had', async () => {
      expect(await layoutRegressions(merged, merged)).toEqual([]);
    });

    it('does not report flows that merge into one target', async () => {
      const join = (route: [number, number][]) =>
        taskDiagram([b, c, ['d', 600, 100]], [
          ['f1', 'b', 'd', [[400, 40], [500, 40], [500, 140], [600, 140]]],
          ['f2', 'c', 'd', route],
        ]);
      const meet = join([[400, 240], [500, 240], [500, 140], [600, 140]]);
      const wide = join([[400, 240], [550, 240], [550, 140], [600, 140]]);

      expect(await layoutRegressions(wide, meet)).toEqual([]);
    });
  });
});
