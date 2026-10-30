import { BpmnModdle } from 'bpmn-moddle';
import { isSubprocessType } from './graphSchema';
import { overlappingEdges } from './layoutValidate/edgeOverlap';

export type LayoutIssue = { code: string; message: string; subject?: string };
export type LayoutValidation = { ok: boolean; issues: LayoutIssue[] };
// edgeOverlap is opt-in: auto-layout forks flows from one vertex, so it is no reason to reject a layout.
export type LayoutOptions = { edgeOverlap?: boolean };

type Bounds = { x: number; y: number; width: number; height: number };
type Pt = { x: number; y: number };

type ShapeRec = { elId: string; bounds: Bounds; plane: number };
type EdgeRec = { elId: string; source?: string; target?: string; waypoints: Pt[]; plane: number };

type Semantics = {
  nodes: Map<string, string>;
  subprocessParent: Map<string, string>;
  laneProcess: Map<string, string>;
  laneNodes: { laneId: string; nodeId: string }[];
  participantProcess: Map<string, string>;
  participantOrder: string[];
  flows: Map<string, { source?: string; target?: string }[]>;
};

// Moddle builds untyped plain objects; read them through this.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

const isBoundary = (type: string | undefined) => type === 'bpmn:BoundaryEvent';

const refId = (ref: unknown): string | undefined => {
  if (!ref) return undefined;
  if (typeof ref === 'string') return ref;
  const id = (ref as Loose).id;
  return typeof id === 'string' ? id : undefined;
};

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

function inside(inner: Bounds, outer: Bounds, tol = 1): boolean {
  return (
    inner.x >= outer.x - tol &&
    inner.y >= outer.y - tol &&
    inner.x + inner.width <= outer.x + outer.width + tol &&
    inner.y + inner.height <= outer.y + outer.height + tol
  );
}

function contains(outer: Bounds, inner: Bounds): boolean {
  return (
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height
  );
}

// Containment is skipped: expanded subprocesses legitimately enclose children.
function overlaps(a: Bounds, b: Bounds): boolean {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  return !contains(a, b) && !contains(b, a);
}

// Liang-Barsky clip; inclusive so a segment grazing a bbox counts.
export function segmentHitsRect(a: Pt, b: Pt, r: Bounds): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, a.x - r.x) &&
    clip(dx, r.x + r.width - a.x) &&
    clip(-dy, a.y - r.y) &&
    clip(dy, r.y + r.height - a.y)
  );
}

function collectSemantics(defs: Loose): Semantics {
  const nodes = new Map<string, string>();
  const subprocessParent = new Map<string, string>();
  const laneProcess = new Map<string, string>();
  const laneNodes: { laneId: string; nodeId: string }[] = [];
  const participantProcess = new Map<string, string>();
  const participantOrder: string[] = [];
  const flows = new Map<string, { source?: string; target?: string }[]>();

  const visitElements = (els: Loose[] | undefined) => {
    for (const el of els ?? []) {
      const type = el?.$type;
      if (!type) continue;
      if (type === 'bpmn:SequenceFlow' || type === 'bpmn:Association' || type === 'bpmn:MessageFlow') {
        const source = refId(el.sourceRef);
        const list = source ? (flows.get(source) ?? []) : [];
        if (source) {
          list.push({ target: refId(el.targetRef) });
          flows.set(source, list);
        }
        continue;
      }
      if (type.startsWith('bpmn:Data') || type === 'bpmn:TextAnnotation' || type === 'bpmn:Group') continue;
      if (el.id) nodes.set(el.id, type);
      if (Array.isArray(el.flowElements)) {
        if (isSubprocessType(type) && el.id) {
          for (const child of el.flowElements as Loose[]) {
            if (child?.id) subprocessParent.set(child.id, el.id);
          }
        }
        visitElements(el.flowElements);
      }
    }
  };

  for (const root of (defs.rootElements ?? []) as Loose[]) {
    if (root.$type === 'bpmn:Collaboration') {
      for (const p of (root.participants ?? []) as Loose[]) {
        const processId = refId(p.processRef);
        if (p.id && processId) {
          participantProcess.set(p.id, processId);
          participantOrder.push(p.id);
        }
      }
      visitElements(root.messageFlows);
      visitElements(root.artifacts);
    } else if (root.$type === 'bpmn:Process') {
      for (const laneSet of (root.laneSets ?? []) as Loose[]) {
        for (const lane of (laneSet.lanes ?? []) as Loose[]) {
          if (!lane.id) continue;
          laneProcess.set(lane.id, root.id);
          for (const ref of (lane.flowNodeRef ?? []) as unknown[]) {
            const nodeId = refId(ref);
            if (nodeId) laneNodes.push({ laneId: lane.id, nodeId });
          }
        }
      }
      visitElements(root.flowElements);
      visitElements(root.artifacts);
    }
  }

  return { nodes, subprocessParent, laneProcess, laneNodes, participantProcess, participantOrder, flows };
}

// An edge may cross the boundary of a subprocess that contains either endpoint:
// that is how expanded scopes connect internally and to the outside.
function crossesOwnContainer(
  parents: Map<string, string>,
  nodeId: string | undefined,
  containerId: string,
): boolean {
  let current = nodeId ? parents.get(nodeId) : undefined;
  while (current) {
    if (current === containerId) return true;
    current = parents.get(current);
  }
  return false;
}

function collectDi(defs: Loose) {
  const shapes: ShapeRec[] = [];
  const edges: EdgeRec[] = [];

  (defs.diagrams ?? []).forEach((diagram: Loose, plane: number) => {
    for (const pe of (diagram?.plane?.planeElement ?? []) as Loose[]) {
      const elId = refId(pe.bpmnElement);
      if (!elId) continue;
      if (pe.$type === 'bpmndi:BPMNShape' && pe.bounds) {
        shapes.push({
          elId,
          bounds: {
            x: num(pe.bounds.x),
            y: num(pe.bounds.y),
            width: num(pe.bounds.width),
            height: num(pe.bounds.height),
          },
          plane,
        });
      } else if (pe.$type === 'bpmndi:BPMNEdge' && Array.isArray(pe.waypoint)) {
        edges.push({
          elId,
          waypoints: (pe.waypoint as Loose[]).map((w) => ({ x: num(w.x), y: num(w.y) })),
          plane,
        });
      }
    }
  });

  return { shapes, edges };
}

export async function validateLayoutXml(xml: string, options: LayoutOptions = {}): Promise<LayoutValidation> {
  let defs: Loose;
  try {
    const moddle = new BpmnModdle();
    const parsed = (await moddle.fromXML(xml)) as { rootElement: Loose };
    defs = parsed.rootElement;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, issues: [{ code: 'parse-error', message }] };
  }

  const issues: LayoutIssue[] = [];
  const add = (code: string, message: string, subject?: string) => issues.push({ code, message, subject });

  const sem = collectSemantics(defs);
  const { shapes, edges } = collectDi(defs);

  // Resolve semantic source/target for edges (sequence flows, message flows, associations).
  const edgeEnds = new Map<string, { source?: string; target?: string }>();
  for (const root of (defs.rootElements ?? []) as Loose[]) {
    const walk = (els: Loose[] | undefined) => {
      for (const el of els ?? []) {
        if (el.id && (el.sourceRef || el.targetRef)) {
          edgeEnds.set(el.id, { source: refId(el.sourceRef), target: refId(el.targetRef) });
        }
        if (Array.isArray(el.flowElements)) walk(el.flowElements);
      }
    };
    walk(root.flowElements);
    walk(root.messageFlows);
    walk(root.artifacts);
  }
  for (const edge of edges) {
    const ends = edgeEnds.get(edge.elId);
    edge.source = ends?.source;
    edge.target = ends?.target;
  }

  const nodeShapes = shapes.filter((s) => sem.nodes.has(s.elId));
  const byPlane = <T extends { plane: number }>(items: T[]) => {
    const map = new Map<number, T[]>();
    for (const item of items) map.set(item.plane, [...(map.get(item.plane) ?? []), item]);
    return map;
  };

  // pool-gap
  for (const [, planeShapes] of byPlane(shapes.filter((s) => sem.participantProcess.has(s.elId)))) {
    const sorted = [...planeShapes].sort((a, b) => a.bounds.y - b.bounds.y);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1].bounds;
      const cur = sorted[i].bounds;
      const gap = cur.y - (prev.y + prev.height);
      if (gap < 80 - 1) {
        add('pool-gap', `pool gap ${Math.round(gap)}px is below 80px`, sorted[i].elId);
      }
    }
  }

  // participant-order: DI top-to-bottom order must follow collaboration declaration order.
  for (const [, planeShapes] of byPlane(shapes.filter((s) => sem.participantProcess.has(s.elId)))) {
    const actual = [...planeShapes]
      .sort((a, b) => a.bounds.y - b.bounds.y || (a.elId < b.elId ? -1 : a.elId > b.elId ? 1 : 0))
      .map((s) => s.elId);
    const expected = sem.participantOrder.filter((id) => actual.includes(id));
    if (actual.join(',') !== expected.join(',')) {
      add(
        'participant-order',
        `participant DI order ${actual.join(',')} differs from collaboration order ${expected.join(',')}`,
        actual[0],
      );
    }
  }

  // edge-diagonal
  for (const edge of edges) {
    for (let i = 1; i < edge.waypoints.length; i++) {
      const a = edge.waypoints[i - 1];
      const b = edge.waypoints[i];
      if (Math.abs(b.x - a.x) > 0.5 && Math.abs(b.y - a.y) > 0.5) {
        add('edge-diagonal', `edge segment from (${a.x},${a.y}) to (${b.x},${b.y}) is diagonal`, edge.elId);
        break;
      }
    }
  }

  // edge-through-shape
  for (const edge of edges) {
    const excluded = new Set([edge.source, edge.target].filter((v): v is string => !!v));
    const ownContainer = (shape: ShapeRec): boolean => {
      if (!isSubprocessType(sem.nodes.get(shape.elId) ?? '')) return false;
      return [edge.source, edge.target].some(
        (id) => id !== undefined && (id === shape.elId || crossesOwnContainer(sem.subprocessParent, id, shape.elId)),
      );
    };
    const obstacles = nodeShapes.filter(
      (s) =>
        s.plane === edge.plane &&
        !excluded.has(s.elId) &&
        !isBoundary(sem.nodes.get(s.elId)) &&
        !ownContainer(s),
    );
    // One issue per crossed node, so a second crossing is not hidden behind the first.
    for (const shape of obstacles) {
      const crossed = edge.waypoints.some(
        (b, i) => i > 0 && segmentHitsRect(edge.waypoints[i - 1], b, shape.bounds),
      );
      if (crossed) add('edge-through-shape', `edge crosses node ${shape.elId}`, edge.elId);
    }
  }

  // Subprocess children: same-plane children must stay inside the parent shape;
  // nested DI planes have no parent bounds to compare, but children must not overlap
  // each other within their own plane.
  for (const subShape of shapes) {
    const subType = sem.nodes.get(subShape.elId);
    if (subType !== 'bpmn:SubProcess' && subType !== 'bpmn:AdHocSubProcess') continue;
    const allChildren = shapes.filter(
      (shape) =>
        sem.subprocessParent.get(shape.elId) === subShape.elId &&
        !isBoundary(sem.nodes.get(shape.elId)),
    );
    for (const child of allChildren) {
      if (child.plane !== subShape.plane) continue;
      if (!inside(child.bounds, subShape.bounds)) {
        add(
          'subprocess-child-outside',
          `subprocess child ${child.elId} is outside ${subShape.elId}`,
          child.elId,
        );
      }
    }
    for (const plane of new Set(allChildren.map((child) => child.plane))) {
      const children = allChildren.filter((child) => child.plane === plane);
      for (let i = 0; i < children.length; i++) {
        for (let j = i + 1; j < children.length; j++) {
          if (overlaps(children[i].bounds, children[j].bounds)) {
            add(
              'subprocess-child-overlap',
              `subprocess children ${children[i].elId} and ${children[j].elId} overlap`,
              children[i].elId,
            );
          }
        }
      }
    }
  }

  // node-outside-lane
  for (const { laneId, nodeId } of sem.laneNodes) {
    const laneShape = shapes.find((s) => s.elId === laneId);
    if (!laneShape) continue;
    const nodeType = sem.nodes.get(nodeId);
    // Artifacts are decorations; the library may place them inside or outside a lane. A boundary
    // event straddles its host's border, so a host at a lane edge puts it partly outside.
    if (
      !nodeType ||
      nodeType.startsWith('bpmn:Data') ||
      nodeType === 'bpmn:TextAnnotation' ||
      nodeType === 'bpmn:Group' ||
      nodeType === 'bpmn:BoundaryEvent'
    ) {
      continue;
    }
    const nodeShape = shapes.find((s) => s.elId === nodeId && s.plane === laneShape.plane);
    if (!nodeShape) continue;
    if (!inside(nodeShape.bounds, laneShape.bounds)) {
      add('node-outside-lane', `node ${nodeId} is outside lane ${laneId}`, nodeId);
    }
  }

  // lane-outside-participant
  for (const laneShape of shapes.filter((s) => sem.laneProcess.has(s.elId))) {
    const processId = sem.laneProcess.get(laneShape.elId);
    const participantId = [...sem.participantProcess].find(
      ([, proc]) => proc === processId,
    )?.[0];
    if (!participantId) continue;
    const participantShape = shapes.find(
      (s) => s.elId === participantId && s.plane === laneShape.plane,
    );
    if (!participantShape) continue;
    if (!inside(laneShape.bounds, participantShape.bounds)) {
      add('lane-outside-participant', `lane ${laneShape.elId} is outside participant ${participantId}`, laneShape.elId);
    }
  }

  // node-overlap
  for (const [, planeShapes] of byPlane(nodeShapes)) {
    const considered = planeShapes.filter((s) => !isBoundary(sem.nodes.get(s.elId)));
    for (let i = 0; i < considered.length; i++) {
      for (let j = i + 1; j < considered.length; j++) {
        if (overlaps(considered[i].bounds, considered[j].bounds)) {
          add(
            'node-overlap',
            `nodes ${considered[i].elId} and ${considered[j].elId} overlap`,
            considered[i].elId,
          );
        }
      }
    }
  }

  // gateway-same-row: forward branches only. A loop back to an earlier step (left of the gateway)
  // may well sit on the row of a forward branch.
  for (const gateway of nodeShapes.filter((s) => sem.nodes.get(s.elId)?.endsWith('Gateway'))) {
    const targets = sem.flows.get(gateway.elId) ?? [];
    const gatewayX = gateway.bounds.x + gateway.bounds.width / 2;
    const centers = targets
      .map((flow) => shapes.find((s) => s.elId === flow.target && s.plane === gateway.plane))
      .filter((s): s is ShapeRec => !!s && s.bounds.x + s.bounds.width / 2 > gatewayX)
      .map((s) => s.bounds.y + s.bounds.height / 2);
    if (centers.length < 2) continue;
    const min = Math.min(...centers);
    const max = Math.max(...centers);
    if (max - min <= 1) {
      add('gateway-same-row', `gateway ${gateway.elId} has ${centers.length} outgoing targets on one row`, gateway.elId);
    }
  }

  if (options.edgeOverlap) {
    const gateways = new Set([...sem.nodes].filter(([, type]) => type.endsWith('Gateway')).map(([id]) => id));
    for (const [first, second] of overlappingEdges(edges, gateways)) {
      add('edge-overlap', `edges ${first} and ${second} share a segment`, first);
    }
  }

  return { ok: issues.length === 0, issues };
}
