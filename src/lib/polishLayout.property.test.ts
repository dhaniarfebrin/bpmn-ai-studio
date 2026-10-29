// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { polishLayout } from './polishLayout';
import { labelSize } from './polishLayout/labelText';
import { restoreParticipantOrder } from './restoreParticipantOrder';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { randomRichGraph } from './testing/randomGraph';

type Box = { x: number; y: number; width: number; height: number };
type Pt = { x: number; y: number };
type Loose = Record<string, unknown>;

// Reads the diagram independently of polishLayout's own model.
async function inspect(xml: string) {
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const names = new Map<string, { name: string; type: string; source?: string; target?: string }>();
  const walk = (els: Loose[] | undefined) => {
    for (const el of els ?? []) {
      names.set(el.id as string, {
        name: (el.name as string | undefined) ?? '',
        type: el.$type as string,
        source: (el.sourceRef as Loose | undefined)?.id as string | undefined,
        target: (el.targetRef as Loose | undefined)?.id as string | undefined,
      });
      walk(el.flowElements as Loose[] | undefined);
    }
  };
  for (const root of (rootElement as Loose).rootElements as Loose[]) walk(root.flowElements as Loose[] | undefined);

  const nodes: Box[] = [];
  const edges: Pt[][] = [];
  const labels: { id: string; room: Box }[] = [];
  const gateways = new Map<string, Box>();
  const flows: { source?: string; target?: string; pts: Pt[] }[] = [];
  for (const diagram of (rootElement as Loose).diagrams as Loose[]) {
    for (const pe of (diagram.plane as Loose).planeElement as Loose[]) {
      const id = (pe.bpmnElement as Loose).id as string;
      const info = names.get(id);
      const label = (pe.label as Loose | undefined)?.bounds as Box | undefined;
      if (label && info?.name) {
        const size = labelSize(info.name, label.width);
        labels.push({ id, room: { x: label.x + label.width / 2 - size.width / 2, y: label.y, ...size } });
      }
      if (pe.$type === 'bpmndi:BPMNShape' && info && !/Participant|Lane|SubProcess/.test(info.type)) {
        nodes.push(pe.bounds as Box);
        if (info.type.endsWith('Gateway')) gateways.set(id, pe.bounds as Box);
      } else if (pe.$type === 'bpmndi:BPMNEdge') {
        const pts = (pe.waypoint as Loose[]).map((w) => ({ x: w.x as number, y: w.y as number }));
        edges.push(pts);
        if (info?.type === 'bpmn:SequenceFlow') flows.push({ source: info.source, target: info.target, pts });
      }
    }
  }
  return { nodes, edges, labels, gateways, flows };
}

const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const onSegment = (a: Pt, b: Pt, r: Box) =>
  touches(r, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 0.01, height: Math.abs(a.y - b.y) + 0.01 });

// Labels that sit on a shape, an edge or another label.
function clashes(d: Awaited<ReturnType<typeof inspect>>): Set<string> {
  const bad = new Set<string>();
  for (const { id, room } of d.labels) {
    const onShape = d.nodes.some((n) => touches(room, n));
    const onEdge = d.edges.some((pts) => pts.some((p, i) => i > 0 && onSegment(pts[i - 1], p, room)));
    const onLabel = d.labels.some((o) => o.id !== id && touches(room, o.room));
    if (onShape || onEdge || onLabel) bad.add(id);
  }
  return bad;
}

// A point on the outline of a diamond gateway.
const onDiamond = (p: Pt, g: Box) =>
  Math.abs(Math.abs(p.x - (g.x + g.width / 2)) / (g.width / 2) + Math.abs(p.y - (g.y + g.height / 2)) / (g.height / 2) - 1) < 0.02;

// Gateways with two flows that leave (or arrive) by the same point in the same direction.
function sharedLines(d: Awaited<ReturnType<typeof inspect>>): number {
  let shared = 0;
  for (const id of d.gateways.keys()) {
    for (const leaving of [true, false]) {
      const keys = new Map<string, number>();
      for (const f of d.flows.filter((f) => (leaving ? f.source : f.target) === id)) {
        const pts = leaving ? f.pts : [...f.pts].reverse();
        const key = `${pts[0].x},${pts[0].y},${Math.sign(pts[1].x - pts[0].x)},${Math.sign(pts[1].y - pts[0].y)}`;
        keys.set(key, (keys.get(key) ?? 0) + 1);
      }
      shared += [...keys.values()].filter((n) => n > 1).length;
    }
  }
  return shared;
}

describe('polishLayout over seeded random graphs', () => {
  it('adds no issue and no label clash, and leaves almost no gateway with a shared line', async () => {
    // @ts-expect-error - bpmn-auto-layout 2.0 ships no type declarations
    const { layoutProcess } = await import('bpmn-auto-layout');
    let changed = 0;
    let sharedBefore = 0;
    let sharedAfter = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const input = randomRichGraph(seed, { pools: (seed & 1) === 0, nestedLanes: (seed & 2) !== 0, maxElements: 6 + (seed % 13) });
      const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(input).graph));
      const raw = await restoreParticipantOrder((await layoutProcess(xml)).xml);
      const polished = await polishLayout(raw);
      if (polished !== raw) changed += 1;

      const issuesBefore = (await validateLayoutXml(raw)).issues.map((i) => `${i.code}|${i.subject}|${i.message}`);
      for (const issue of await validateLayoutXml(polished).then((v) => v.issues)) {
        expect(issuesBefore, `seed ${seed}`).toContain(`${issue.code}|${issue.subject}|${issue.message}`);
      }
      const [before, after] = [await inspect(raw), await inspect(polished)];
      const wasClashing = clashes(before);
      for (const id of clashes(after)) expect(wasClashing.has(id), `seed ${seed}: label of ${id} clashes`).toBe(true);
      expect(sharedLines(after), `seed ${seed}`).toBeLessThanOrEqual(sharedLines(before));
      for (const f of after.flows) {
        for (const [id, end] of [[f.source, f.pts[0]], [f.target, f.pts[f.pts.length - 1]]] as const) {
          const gateway = id ? after.gateways.get(id) : undefined;
          if (gateway) expect(onDiamond(end, gateway), `seed ${seed}: flow end off the gateway outline`).toBe(true);
        }
      }
      sharedBefore += sharedLines(before);
      sharedAfter += sharedLines(after);
      expect(await polishLayout(polished), `seed ${seed} is stable`).toBe(polished);
    }
    expect(changed).toBeGreaterThan(100);
    // The library leaves 59 shared lines over these seeds; two remain (seeds 11 and 93), where every
    // dock beside the vertex is taken or would cross another flow.
    expect(sharedBefore).toBeGreaterThan(50);
    expect(sharedAfter).toBeLessThanOrEqual(3);
  }, 180_000);
});
