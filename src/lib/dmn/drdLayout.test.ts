// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applyDmnOps } from './dmnApply';
import { type DmnElement, emptyDefinitions, parseDmn, serializeDmn } from './dmnModdle';
import { layoutDrd, removeDrdFor } from './drdLayout';
import { counterIds, loadFixture, ops } from './testUtils';

interface Rect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];
const elementsOf = (definitions: DmnElement) =>
  list(list(definitions.dmnDI as DmnElement, 'diagrams')[0], 'diagramElements');
const shapes = (definitions: DmnElement): Rect[] =>
  elementsOf(definitions)
    .filter((element) => element.$type === 'dmndi:DMNShape')
    .map((shape) => ({ id: (shape.dmnElementRef as DmnElement).id as string, ...(shape.bounds as Omit<Rect, 'id'>) }));
const edges = (definitions: DmnElement) => elementsOf(definitions).filter((element) => element.$type === 'dmndi:DMNEdge');
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function expectInvariants(definitions: DmnElement) {
  const drawn = shapes(definitions);
  const nodes = list(definitions, 'drgElement').filter((element) => element.$type !== 'dmn:DecisionService');
  // Every node has exactly one shape.
  expect(drawn.map((shape) => shape.id).sort()).toEqual(nodes.map((node) => node.id as string).sort());
  // No two shapes overlap.
  for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++) expect(overlaps(drawn[i], drawn[j]), `${drawn[i].id} x ${drawn[j].id}`).toBe(false);
  // Every requirement has an edge with two waypoints.
  const requirements = nodes.flatMap((node) => [...list(node, 'informationRequirement'), ...list(node, 'knowledgeRequirement')]);
  const drawnEdges = edges(definitions);
  expect(drawnEdges.map((edge) => (edge.dmnElementRef as DmnElement).id).sort()).toEqual(requirements.map((requirement) => requirement.id as string).sort());
  for (const edge of drawnEdges) expect(list(edge, 'waypoint').length).toBe(2);
}

const BIG = [
  { op: 'addInputData', key: 'a', name: 'A' },
  { op: 'addInputData', key: 'b', name: 'B' },
  { op: 'addInputData', key: 'c', name: 'C' },
  { op: 'addDecision', key: 'd1', name: 'D1', literal: { text: '1' }, requires: { inputs: ['a', 'b'] } },
  { op: 'addDecision', key: 'd2', name: 'D2', literal: { text: '2' }, requires: { inputs: ['c'], decisions: ['d1'] } },
  { op: 'addDecision', key: 'd3', name: 'D3', literal: { text: '3' }, requires: { decisions: ['d1', 'd2'] } },
];

describe('layoutDrd', () => {
  it('lays out an empty diagram: decisions in one row above the input data row', () => {
    const definitions = emptyDefinitions('none', 'x');
    expect(applyDmnOps(definitions, ops(...BIG), counterIds()).ok).toBe(true);
    expectInvariants(definitions);
    const byId = Object.fromEntries(shapes(definitions).map((shape) => [shape.id, shape]));
    expect(new Set(['d1', 'd2', 'd3'].map((id) => byId[id].y)).size).toBe(1);
    expect(new Set(['a', 'b', 'c'].map((id) => byId[id].y)).size).toBe(1);
    expect(byId.d1.y + byId.d1.height).toBeLessThan(byId.a.y);
    expect(byId.d1.x).toBeLessThan(byId.d2.x);
  });

  it('puts new nodes right of the existing ones and never moves an existing shape', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    const before = shapes(definitions);
    const xmlBefore = await serializeDmn(definitions);
    const result = applyDmnOps(definitions, ops(...BIG), counterIds());
    expect(result.ok).toBe(true);
    const after = shapes(definitions);
    for (const shape of before) expect(after.find((candidate) => candidate.id === shape.id)).toEqual(shape);
    const rightEdge = Math.max(...before.map((shape) => shape.x + shape.width));
    for (const shape of after.filter((candidate) => !before.some((old) => old.id === candidate.id))) expect(shape.x).toBeGreaterThan(rightEdge);
    expectInvariants(definitions);
    const xmlAfter = await serializeDmn(definitions);
    for (const id of ['DS_risk', 'DS_label', 'DS_bkm', 'DS_age', 'DE_1', 'DE_4']) {
      expect(new RegExp(`<dmndi:DMN(Shape|Edge) id="${id}"[\\s\\S]*?</dmndi:DMN(Shape|Edge)>`).exec(xmlAfter)?.[0]).toBe(
        new RegExp(`<dmndi:DMN(Shape|Edge) id="${id}"[\\s\\S]*?</dmndi:DMN(Shape|Edge)>`).exec(xmlBefore)?.[0],
      );
    }
  });

  it('gives DI to a file that has none (shapes for every node, nothing invented twice)', async () => {
    const definitions = await loadFixture('dmn/nodi.dmn', 'c8');
    expect(definitions.dmnDI).toBeUndefined();
    const result = layoutDrd(definitions, counterIds());
    expect(result.shapes.length).toBeGreaterThan(0);
    expectInvariants(definitions);
    expect(layoutDrd(definitions, counterIds())).toEqual({ shapes: [], edges: [] });
  });

  it('draws edges between the shape borders, from the required element to the requirer', async () => {
    const definitions = emptyDefinitions('none', 'x');
    applyDmnOps(definitions, ops({ op: 'addInputData', key: 'a', name: 'A' }, { op: 'addDecision', key: 'd', name: 'D', literal: { text: '1' }, requires: { inputs: ['a'] } }), counterIds());
    const [edge] = edges(definitions);
    const [from, to] = list(edge, 'waypoint') as unknown as { x: number; y: number }[];
    const a = shapes(definitions).find((shape) => shape.id === 'a')!;
    const d = shapes(definitions).find((shape) => shape.id === 'd')!;
    expect(from.y).toBeGreaterThanOrEqual(a.y);
    expect(from.y).toBeLessThanOrEqual(a.y + a.height);
    expect(to.y).toBeGreaterThanOrEqual(d.y);
    expect(to.y).toBeLessThanOrEqual(d.y + d.height);
    // The input data sits below the decision, so the edge runs upwards.
    expect(from.y).toBeGreaterThan(to.y);
  });

  it('survives a serialize and parse with no warnings and the same shapes', async () => {
    const definitions = emptyDefinitions('c7', 'x');
    applyDmnOps(definitions, ops(...BIG), counterIds());
    const reparsed = await parseDmn(await serializeDmn(definitions), 'c7');
    expect(reparsed.warnings).toEqual([]);
    expect(shapes(reparsed.definitions)).toEqual(shapes(definitions));
    expectInvariants(reparsed.definitions);
  });

  it('removeDrdFor drops only the shapes and edges of the removed ids', async () => {
    const definitions = await loadFixture('dmn/full.dmn');
    removeDrdFor(definitions, new Set(['Decision_label', 'IR_3']));
    expect(shapes(definitions).map((shape) => shape.id)).not.toContain('Decision_label');
    expect(edges(definitions).map((edge) => (edge.dmnElementRef as DmnElement).id)).toEqual(['IR_1', 'IR_2', 'KR_1']);
    expect(shapes(definitions)).toHaveLength(4);
  });
});
