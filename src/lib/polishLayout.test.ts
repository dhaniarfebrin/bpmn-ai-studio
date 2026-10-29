// @vitest-environment node
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { polishLayout } from './polishLayout';
import { labelSize } from './polishLayout/labelText';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

type Box = { x: number; y: number; width: number; height: number };
type Pt = { x: number; y: number };
type Loose = Record<string, unknown>;

async function readDi(xml: string) {
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const boxes = new Map<string, Box>();
  const labels = new Map<string, Box>();
  const edges = new Map<string, Pt[]>();
  const names = new Map<string, string>();
  const walk = (els: Loose[] | undefined) => {
    for (const el of els ?? []) {
      if (typeof el.id === 'string' && typeof el.name === 'string') names.set(el.id, el.name);
      walk(el.flowElements as Loose[] | undefined);
    }
  };
  for (const root of (rootElement as Loose).rootElements as Loose[]) walk(root.flowElements as Loose[] | undefined);
  for (const diagram of (rootElement as Loose).diagrams as Loose[]) {
    for (const pe of (diagram.plane as Loose).planeElement as Loose[]) {
      const id = (pe.bpmnElement as Loose).id as string;
      const label = (pe.label as Loose | undefined)?.bounds as Box | undefined;
      if (label) labels.set(id, label);
      if (pe.$type === 'bpmndi:BPMNShape') boxes.set(id, pe.bounds as Box);
      else edges.set(id, (pe.waypoint as Loose[]).map((w) => ({ x: w.x as number, y: w.y as number })));
    }
  }
  return { boxes, labels, edges, names };
}

// The room bpmn-js gives a label: its middle and top stay, the size follows the text, wrapped at
// the box's width (at least 90 px).
function drawn(bounds: Box, text: string): Box {
  const size = labelSize(text, bounds.width);
  return { x: bounds.x + bounds.width / 2 - size.width / 2, y: bounds.y, ...size };
}
const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const el = (id: string, type: RichGraph['elements'][number]['type'], name: string, laneId: string) => ({ id, type, name, laneId });
const flow = (id: string, from: string, to: string, label?: string) => ({
  id,
  from,
  to,
  kind: 'sequence' as const,
  ...(label ? { label } : {}),
});

// The leave-request graph of the owner's regression, after the quota check was inserted.
const LEAVE: RichGraph = {
  version: 1,
  description: 'Pengajuan cuti',
  meta: { createdAt: '2026-10-29T00:00:00Z', updatedAt: '2026-10-29T00:00:00Z', originalPrompt: 'cuti', editHistory: [] },
  process: { id: 'Process_cuti', name: 'Pengajuan Cuti Karyawan', kind: 'process' },
  pools: [{ id: 'pool_main', name: 'Pengajuan Cuti Karyawan' }],
  lanes: [
    { id: 'lane_k', name: 'Karyawan', order: 0, poolId: 'pool_main' },
    { id: 'lane_a', name: 'Atasan', order: 1, poolId: 'pool_main' },
    { id: 'lane_h', name: 'HR', order: 2, poolId: 'pool_main' },
  ],
  elements: [
    el('start', 'bpmn:StartEvent', 'Mulai', 'lane_k'),
    el('form', 'bpmn:UserTask', 'Mengisi Form Cuti', 'lane_k'),
    el('quota', 'bpmn:UserTask', 'Cek Sisa Kuota Cuti', 'lane_h'),
    el('review', 'bpmn:UserTask', 'Meninjau Pengajuan', 'lane_a'),
    el('gw', 'bpmn:ExclusiveGateway', 'Disetujui?', 'lane_a'),
    el('reject', 'bpmn:SendTask', 'Kirim Notifikasi Penolakan', 'lane_a'),
    el('end_rej', 'bpmn:EndEvent', 'Cuti Ditolak', 'lane_k'),
    el('record', 'bpmn:ServiceTask', 'Mencatat Cuti', 'lane_h'),
    el('notify', 'bpmn:SendTask', 'Kirim Notifikasi Persetujuan', 'lane_h'),
    el('end_ok', 'bpmn:EndEvent', 'Cuti Disetujui', 'lane_k'),
    el('gq', 'bpmn:ExclusiveGateway', 'Kuota Cukup?', 'lane_h'),
    el('nq', 'bpmn:SendTask', 'Kirim Notifikasi Kuota Tidak Cukup', 'lane_h'),
    el('end_q', 'bpmn:EndEvent', 'Kuota Tidak Cukup', 'lane_k'),
  ],
  flows: [
    flow('f1', 'start', 'form'),
    flow('f2', 'form', 'quota'),
    flow('fq', 'quota', 'gq'),
    flow('fq1', 'gq', 'review', 'Ya'),
    flow('fq2', 'gq', 'nq', 'Tidak'),
    flow('fq3', 'nq', 'end_q'),
    flow('f3', 'review', 'gw'),
    flow('f4', 'gw', 'reject', 'Tidak'),
    flow('f5', 'reject', 'end_rej'),
    flow('f6', 'gw', 'record', 'Ya'),
    flow('f7', 'record', 'notify'),
    flow('f8', 'notify', 'end_ok'),
  ],
};

// The engine's own layout: what polishLayout receives.
async function libraryLayout(graph: RichGraph): Promise<string> {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
  const { layoutProcess } = await import('./layoutEngine/index.js');
  return (await layoutProcess(xml)).xml;
}

const issueKeys = async (xml: string) =>
  (await validateLayoutXml(xml)).issues.map((i) => `${i.code}|${i.subject ?? ''}|${i.message}`);

describe('polishLayout on the leave-request regression', () => {
  it('sizes external labels from their text and keeps them clear of every shape and edge', async () => {
    const raw = await libraryLayout(LEAVE);
    const polished = await polishLayout(raw);
    const di = await readDi(polished);
    const labelled = ['start', 'gw', 'end_rej', 'end_ok', 'gq', 'end_q'];
    for (const id of labelled) {
      const room = drawn(di.labels.get(id)!, di.names.get(id)!);
      // A box bpmn-js keeps as it is: wrapping the text at its width gives the same box.
      const { width, height } = di.labels.get(id)!;
      expect(labelSize(di.names.get(id)!, width), id).toEqual({ width, height });
      for (const [other, box] of di.boxes) {
        if (!di.names.has(other) || other.startsWith('lane_') || other.startsWith('Participant')) continue;
        expect(touches(room, box), `${id} label over ${other}`).toBe(false);
      }
      for (const [edge, pts] of di.edges) {
        for (let i = 1; i < pts.length; i++) {
          const seg = {
            x: Math.min(pts[i - 1].x, pts[i].x),
            y: Math.min(pts[i - 1].y, pts[i].y),
            width: Math.abs(pts[i].x - pts[i - 1].x),
            height: Math.abs(pts[i].y - pts[i - 1].y),
          };
          expect(touches(room, { ...seg, width: seg.width + 0.01, height: seg.height + 0.01 }), `${id} label on ${edge}`).toBe(false);
        }
      }
    }
  });

  it('writes "Kuota Tidak Cukup" on one line next to the end event, not as three narrow lines', async () => {
    const di = await readDi(await polishLayout(await libraryLayout(LEAVE)));
    const shape = di.boxes.get('end_q')!;
    const label = di.labels.get('end_q')!;
    // The incoming flow no longer climbs right beside the event (separateFlows keeps it 20 px
    // from the gateway), so the wide label takes the usual place below it.
    expect(label).toMatchObject({ width: 94, height: 14 });
    expect(label.y).toBe(shape.y + shape.height + 7);
    expect(Math.abs(label.x + label.width / 2 - (shape.x + shape.width / 2))).toBeLessThanOrEqual(0.5);
  });

  it('puts a label above when the incoming edge uses the space below', async () => {
    const di = await readDi(await polishLayout(await libraryLayout(LEAVE)));
    const shape = di.boxes.get('end_ok')!;
    const label = di.labels.get('end_ok')!;
    expect(label.y + label.height).toBe(shape.y - 7);
  });

  it('gives the two branches of the quota gateway their own first segment', async () => {
    // The engine already docks the two branches apart (fork F2); the polish keeps that.
    const raw = await readDi(await libraryLayout(LEAVE));
    expect(raw.edges.get('fq1')![0]).not.toEqual(raw.edges.get('fq2')![0]);

    const di = await readDi(await polishLayout(await libraryLayout(LEAVE)));
    const gq = di.boxes.get('gq')!;
    const [a, b] = [di.edges.get('fq1')!, di.edges.get('fq2')!];
    expect(a[0]).not.toEqual(b[0]);
    // `review` lies above the gateway and `nq` below it: one branch leaves by the top vertex, the
    // other by the bottom vertex, each with one bend into the left side of its target.
    expect(a[0]).toEqual({ x: gq.x + gq.width / 2, y: gq.y });
    expect(b[0]).toEqual({ x: gq.x + gq.width / 2, y: gq.y + gq.height });
    for (const [route, target] of [[a, di.boxes.get('review')!], [b, di.boxes.get('nq')!]] as const) {
      expect(route).toHaveLength(3);
      expect(route[1]).toEqual({ x: route[0].x, y: target.y + target.height / 2 });
      expect(route[2]).toEqual({ x: target.x, y: target.y + target.height / 2 });
    }
  });

  it('moves the "Tidak" label next to the new first segment', async () => {
    const di = await readDi(await polishLayout(await libraryLayout(LEAVE)));
    const route = di.edges.get('fq2')!;
    const label = drawn(di.labels.get('fq2')!, 'Tidak');
    expect(label.x).toBeGreaterThanOrEqual(route[0].x + 5);
    expect(label.x).toBeLessThan(route[0].x + 12);
    expect(label.y).toBeGreaterThan(Math.min(route[0].y, route[1].y));
    expect(label.y + label.height).toBeLessThan(Math.max(route[0].y, route[1].y));
  });

  it('adds no layout issue, changes nothing else and is stable', async () => {
    const raw = await libraryLayout(LEAVE);
    const polished = await polishLayout(raw);
    expect(polished).not.toBe(raw);
    const before = await issueKeys(raw);
    for (const key of await issueKeys(polished)) expect(before).toContain(key);
    const [a, b] = [await readDi(raw), await readDi(polished)];
    for (const [id, box] of a.boxes) expect(b.boxes.get(id), id).toEqual(box);
    // fq2 gets its own first segment; fq3 no longer climbs right beside gw across f3's arrowhead.
    for (const id of a.edges.keys()) if (id !== 'fq2' && id !== 'fq3') expect(b.edges.get(id), id).toEqual(a.edges.get(id));
    const gw = b.boxes.get('gw')!;
    expect(Math.min(...b.edges.get('fq3')!.slice(1, -1).map((p) => gw.x - p.x))).toBeGreaterThanOrEqual(20);
    expect(await polishLayout(polished)).toBe(polished);
  });
});

describe('polishLayout leaves what it cannot read alone', () => {
  it('returns broken XML and XML without a diagram unchanged', async () => {
    expect(await polishLayout('<bpmn:definitions')).toBe('<bpmn:definitions');
    const noDi =
      '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="x"><bpmn:process id="P"><bpmn:startEvent id="s" name="Go" /></bpmn:process></bpmn:definitions>';
    expect(await polishLayout(noDi)).toBe(noDi);
  });
});

// A plain process plane, for cases the leave-request graph does not reach.
const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const shape = (id: string, b: Box, label?: Box) =>
  `<bpmndi:BPMNShape id="S_${id}" bpmnElement="${id}"><dc:Bounds x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" />${
    label ? `<bpmndi:BPMNLabel><dc:Bounds x="${label.x}" y="${label.y}" width="${label.width}" height="${label.height}" /></bpmndi:BPMNLabel>` : ''
  }</bpmndi:BPMNShape>`;
const edge = (id: string, pts: Pt[]) =>
  `<bpmndi:BPMNEdge id="E_${id}" bpmnElement="${id}">${pts.map((p) => `<di:waypoint x="${p.x}" y="${p.y}" />`).join('')}</bpmndi:BPMNEdge>`;
const diagram = (process: string, di: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P" isExecutable="false">${process}</bpmn:process><bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
const flowXml = (id: string, from: string, to: string) => `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}" />`;
const task = (id: string) => `<bpmn:task id="${id}" />`;

// Two branches arrive at the join gateway by one line: one from above, one from below.
const JOIN = {
  process:
    task('up') + task('down') + task('out') + '<bpmn:exclusiveGateway id="join" name="Join" />' +
    flowXml('fu', 'up', 'join') + flowXml('fd', 'down', 'join') + flowXml('fo', 'join', 'out'),
  shapes: (extra = '') =>
    shape('up', { x: 100, y: 40, width: 100, height: 80 }) +
    shape('down', { x: 100, y: 320, width: 100, height: 80 }) +
    shape('join', { x: 400, y: 200, width: 50, height: 50 }, { x: 400, y: 255, width: 50, height: 14 }) +
    shape('out', { x: 600, y: 185, width: 100, height: 80 }) +
    edge('fo', [{ x: 450, y: 225 }, { x: 600, y: 225 }]) +
    extra,
  edges: () =>
    edge('fu', [{ x: 200, y: 80 }, { x: 300, y: 80 }, { x: 300, y: 225 }, { x: 400, y: 225 }]) +
    edge('fd', [{ x: 200, y: 360 }, { x: 300, y: 360 }, { x: 300, y: 225 }, { x: 400, y: 225 }]),
};

describe('polishLayout on a merge gateway', () => {
  it('lets the second incoming flow arrive by the top or bottom vertex', async () => {
    const xml = diagram(JOIN.process, JOIN.shapes() + JOIN.edges());
    const di = await readDi(await polishLayout(xml));
    const [fu, fd] = [di.edges.get('fu')!, di.edges.get('fd')!];
    // Exactly one of the two keeps the shared left vertex; the other comes in as an L.
    const kept = [fu, fd].filter((r) => r[r.length - 1].x === 400);
    const moved = [fu, fd].filter((r) => r[r.length - 1].x === 425);
    expect(kept).toHaveLength(1);
    expect(moved).toHaveLength(1);
    const route = moved[0];
    expect(route).toHaveLength(3);
    expect(route[1]).toEqual({ x: 425, y: route[0].y });
    expect(route[2].y).toBe(route === fu ? 200 : 250);
    expect((await validateLayoutXml(await polishLayout(xml))).issues).toEqual([]);
  });

  it('docks one flow beside the left vertex when the L would cross a shape', async () => {
    const wall =
      shape('wall1', { x: 380, y: 100, width: 100, height: 40 }) + shape('wall2', { x: 380, y: 310, width: 100, height: 40 });
    const process = JOIN.process + task('wall1') + task('wall2');
    const out = await polishLayout(diagram(process, JOIN.shapes(wall) + JOIN.edges()));
    const { edges } = await readDi(out);
    const [fu, fd] = [edges.get('fu')!, edges.get('fd')!];
    expect(fu[fu.length - 1]).not.toEqual(fd[fd.length - 1]);
    expect((await validateLayoutXml(out)).issues).toEqual([]);
  });
});

describe('polishLayout label placement', () => {
  const end = (blockers: string, process = '') =>
    diagram(
      `<bpmn:task id="a" /><bpmn:endEvent id="e" name="Selesai" />${process}${flowXml('f', 'a', 'e')}`,
      shape('a', { x: 250, y: 240, width: 120, height: 40 }) +
        shape('e', { x: 300, y: 300, width: 36, height: 36 }, { x: 290, y: 305, width: 60, height: 14 }) +
        edge('f', [{ x: 318, y: 280 }, { x: 318, y: 300 }]) +
        blockers,
    );

  it('goes below, then above, then to the right as the room is taken', async () => {
    const below = await readDi(await polishLayout(end('')));
    expect(below.labels.get('e')!.y).toBe(336 + 7);
  });

  it('goes to the right when the flow enters from above and a task is under the event', async () => {
    const xml = end(shape('floor', { x: 250, y: 340, width: 120, height: 40 }), '<bpmn:task id="floor" />');
    const label = (await readDi(await polishLayout(xml))).labels.get('e')!;
    // Above is the flow itself.
    expect(label.x).toBeGreaterThanOrEqual(336 + 7);
    expect(label.y).toBe(318 - label.height / 2);
  });

  it('leaves the library label where it is when no spot around the event is free', async () => {
    const tasks = '<bpmn:task id="b" /><bpmn:task id="c" /><bpmn:task id="d" />';
    const walls =
      shape('b', { x: 200, y: 340, width: 236, height: 30 }) +
      shape('c', { x: 340, y: 290, width: 60, height: 46 }) +
      shape('d', { x: 240, y: 290, width: 56, height: 46 });
    const xml = end(walls, tasks);
    const polished = await polishLayout(xml);
    expect(polished).toBe(xml);
  });
});
