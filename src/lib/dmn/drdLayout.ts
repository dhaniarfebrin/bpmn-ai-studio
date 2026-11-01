import { type IdSource, collectIds, newElementId } from './dmnIds';
import type { DmnElement } from './dmnModdle';

/**
 * Diagram layout for the DRD (decision requirements diagram). It only adds: a shape for every node that
 * has none, an edge for every requirement that has none and whose two ends both have a shape. A shape
 * or edge that exists is never moved or rewritten.
 */

const SIZE = {
  'dmn:Decision': { width: 180, height: 80 },
  'dmn:InputData': { width: 125, height: 45 },
  'dmn:BusinessKnowledgeModel': { width: 135, height: 46 },
  'dmn:KnowledgeSource': { width: 100, height: 63 },
} as const;
type NodeType = keyof typeof SIZE;

const ORIGIN = { x: 150, y: 80 };
const GAP_X = 40;
const GAP_AFTER_EXISTING = 60;
const GAP_ROWS = 100;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrdLayoutResult {
  /** Ids of the elements that got a shape. */
  shapes: string[];
  /** Ids of the requirements that got an edge. */
  edges: string[];
}

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];
const isNode = (element: DmnElement): boolean => element.$type in SIZE;

function boxOf(shape: DmnElement): Box | undefined {
  const bounds = shape.bounds as { x?: number; y?: number; width?: number; height?: number } | undefined;
  if (bounds?.x === undefined || bounds.y === undefined || bounds.width === undefined || bounds.height === undefined) return undefined;
  return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
}

// The point where the line from the centre of `box` towards `to` leaves the box.
function exit(box: Box, to: { x: number; y: number }) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const t = Math.min(dx === 0 ? Infinity : box.width / 2 / Math.abs(dx), dy === 0 ? Infinity : box.height / 2 / Math.abs(dy));
  return { x: Math.round(cx + dx * t), y: Math.round(cy + dy * t) };
}

const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

// A requirement points at the element it needs; the edge runs from that element to the requiring decision.
function requiredElementId(requirement: DmnElement): string | undefined {
  const reference = (requirement.requiredDecision ?? requirement.requiredInput ?? requirement.requiredKnowledge ?? requirement.requiredAuthority) as
    | DmnElement
    | undefined;
  return (reference?.href as string | undefined)?.replace(/^#/, '');
}

function requirementsOf(decision: DmnElement): DmnElement[] {
  return [...list(decision, 'informationRequirement'), ...list(decision, 'knowledgeRequirement'), ...list(decision, 'authorityRequirement')];
}

function ensureDiagram(definitions: DmnElement, used: Set<string>, source?: IdSource): DmnElement {
  const moddle = definitions.$model;
  let dmnDI = definitions.dmnDI as DmnElement | undefined;
  if (!dmnDI) {
    dmnDI = moddle.create('dmndi:DMNDI', { diagrams: [] }) as DmnElement;
    dmnDI.$parent = definitions;
    definitions.dmnDI = dmnDI;
  }
  const diagrams = list(dmnDI, 'diagrams');
  if (diagrams.length === 0) {
    const diagram = moddle.create('dmndi:DMNDiagram', {
      id: newElementId(used, 'DMNDiagram', source),
      diagramElements: [],
    }) as DmnElement;
    diagram.$parent = dmnDI;
    dmnDI.diagrams = [diagram];
    return diagram;
  }
  const first = diagrams[0];
  if (!first.diagramElements) first.diagramElements = [];
  return first;
}

/**
 * Adds DRD shapes and edges that are missing. Decisions and BKMs go in one row, input data in a row
 * below, both to the right of the existing shapes (or at the origin of an empty diagram). Rows are
 * centred on each other. Edges are straight lines between the two shape borders.
 */
export function layoutDrd(definitions: DmnElement, source?: IdSource): DrdLayoutResult {
  const result: DrdLayoutResult = { shapes: [], edges: [] };
  const nodes = list(definitions, 'drgElement').filter(isNode);
  const decisions = nodes.filter((node) => node.$type === 'dmn:Decision');
  const allRequirements = decisions.flatMap(requirementsOf);

  const used = collectIds(definitions);
  const existingDiagram = list((definitions.dmnDI as DmnElement | undefined) ?? definitions, 'diagrams')[0] as DmnElement | undefined;
  const existingElements = existingDiagram ? list(existingDiagram, 'diagramElements') : [];
  const refId = (element: DmnElement) => (element.dmnElementRef as DmnElement | undefined)?.id;

  const hasShape = new Set(existingElements.filter((element) => element.$type === 'dmndi:DMNShape').map(refId));
  const hasEdge = new Set(existingElements.filter((element) => element.$type === 'dmndi:DMNEdge').map(refId));
  const missingNodes = nodes.filter((node) => !hasShape.has(node.id));
  const missingEdges = allRequirements.filter((requirement) => !hasEdge.has(requirement.id));
  if (missingNodes.length === 0 && missingEdges.length === 0) return result;

  const diagram = ensureDiagram(definitions, used, source);
  const moddle = definitions.$model;
  const boxes = new Map<string, Box>();
  let minY = Infinity;
  let maxRight = -Infinity;
  for (const element of existingElements) {
    if (element.$type !== 'dmndi:DMNShape') continue;
    const box = boxOf(element);
    const id = refId(element);
    if (!box || !id) continue;
    boxes.set(id, box);
    minY = Math.min(minY, box.y);
    maxRight = Math.max(maxRight, box.x + box.width);
  }

  const place = (element: DmnElement, box: Box) => {
    const shape = moddle.create('dmndi:DMNShape', {
      id: newElementId(used, 'DMNShape', source),
      dmnElementRef: element,
      bounds: moddle.create('dc:Bounds', { ...box }),
    }) as DmnElement;
    shape.$parent = diagram;
    (diagram.diagramElements as DmnElement[]).push(shape);
    boxes.set(element.id as string, box);
    result.shapes.push(element.id as string);
  };

  const top = [missingNodes.filter((node) => node.$type !== 'dmn:InputData'), missingNodes.filter((node) => node.$type === 'dmn:InputData')];
  const rowWidth = (row: DmnElement[]) => row.reduce((sum, node) => sum + SIZE[node.$type as NodeType].width, 0) + Math.max(0, row.length - 1) * GAP_X;
  const widest = Math.max(rowWidth(top[0]), rowWidth(top[1]));
  const startX = boxes.size > 0 ? maxRight + GAP_AFTER_EXISTING : ORIGIN.x;
  const startY = boxes.size > 0 ? minY : ORIGIN.y;
  const rowHeight = top[0].length > 0 ? Math.max(...top[0].map((node) => SIZE[node.$type as NodeType].height)) : 0;
  const rowY = [startY, startY + (top[0].length > 0 ? rowHeight + GAP_ROWS : 0)];
  top.forEach((row, rowIndex) => {
    let x = startX + (widest - rowWidth(row)) / 2;
    for (const node of row) {
      const size = SIZE[node.$type as NodeType];
      place(node, { x: Math.round(x), y: rowY[rowIndex], ...size });
      x += size.width + GAP_X;
    }
  });

  for (const decision of decisions) {
    for (const requirement of requirementsOf(decision)) {
      if (hasEdge.has(requirement.id)) continue;
      const requiredId = requiredElementId(requirement);
      const from = requiredId ? boxes.get(requiredId) : undefined;
      const to = boxes.get(decision.id as string);
      if (!from || !to) continue;
      const edge = moddle.create('dmndi:DMNEdge', {
        id: newElementId(used, 'DMNEdge', source),
        dmnElementRef: requirement,
        waypoint: [exit(from, centre(to)), exit(to, centre(from))].map((point) => moddle.create('dc:Point', point)),
      }) as DmnElement;
      edge.$parent = diagram;
      (diagram.diagramElements as DmnElement[]).push(edge);
      result.edges.push(requirement.id as string);
    }
  }
  return result;
}

/** Drops the shapes and edges that point at removed elements or requirements; every other shape stays as it is. */
export function removeDrdFor(definitions: DmnElement, removedIds: ReadonlySet<string>): void {
  const dmnDI = definitions.dmnDI as DmnElement | undefined;
  if (removedIds.size === 0 || !dmnDI) return;
  for (const diagram of list(dmnDI, 'diagrams')) {
    const kept = list(diagram, 'diagramElements').filter((element) => {
      const ref = (element.dmnElementRef as DmnElement | undefined)?.id;
      return ref === undefined || !removedIds.has(ref);
    });
    if (kept.length !== list(diagram, 'diagramElements').length) diagram.diagramElements = kept;
  }
}
