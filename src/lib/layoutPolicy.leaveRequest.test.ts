import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { diffGraphs, sameContainerStructure } from './graphDiff';
import { graphToXml } from './graphToXml';
import { isStructuralEdit, layoutRegressions, needsFreshLayout } from './layoutPolicy';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

const NOW = '2026-10-29T00:00:00.000Z';

// The owner's live run: a leave request over three lanes; then a step is inserted in HR's lane
// between "Mengisi Form Cuti" and "Meninjau Pengajuan" by retargeting flow f2.
const lane = (id: string, name: string, order: number) => ({ id, name, order, poolId: 'pool' });
const before = RichGraph.parse({
  version: 1,
  description: 'Pengajuan cuti karyawan',
  meta: { createdAt: NOW, updatedAt: NOW, originalPrompt: '', editHistory: [] },
  process: { id: 'proc', name: 'Pengajuan Cuti Karyawan', kind: 'collaboration' },
  pools: [{ id: 'pool', name: 'Pengajuan Cuti Karyawan' }],
  lanes: [lane('lane_karyawan', 'Karyawan', 0), lane('lane_atasan', 'Atasan', 1), lane('lane_hr', 'HR', 2)],
  elements: [
    { id: 'mulai', type: 'bpmn:StartEvent', name: 'Mulai', laneId: 'lane_karyawan' },
    { id: 'form', type: 'bpmn:UserTask', name: 'Mengisi Form Cuti', laneId: 'lane_karyawan' },
    { id: 'tinjau', type: 'bpmn:UserTask', name: 'Meninjau Pengajuan', laneId: 'lane_atasan' },
    { id: 'gw', type: 'bpmn:ExclusiveGateway', name: 'Disetujui?', laneId: 'lane_atasan' },
    { id: 'tolak', type: 'bpmn:SendTask', name: 'Kirim Notifikasi Penolakan', laneId: 'lane_atasan' },
    { id: 'catat', type: 'bpmn:ServiceTask', name: 'Mencatat Cuti', laneId: 'lane_hr' },
    { id: 'setuju', type: 'bpmn:SendTask', name: 'Kirim Notifikasi Persetujuan', laneId: 'lane_hr' },
    { id: 'ditolak', type: 'bpmn:EndEvent', name: 'Cuti Ditolak', laneId: 'lane_karyawan' },
    { id: 'disetujui', type: 'bpmn:EndEvent', name: 'Cuti Disetujui', laneId: 'lane_karyawan' },
  ],
  flows: [
    { id: 'f1', from: 'mulai', to: 'form', kind: 'sequence' },
    { id: 'f2', from: 'form', to: 'tinjau', kind: 'sequence' },
    { id: 'f3', from: 'tinjau', to: 'gw', kind: 'sequence' },
    { id: 'f4', from: 'gw', to: 'tolak', kind: 'sequence', label: 'Tidak' },
    { id: 'f5', from: 'gw', to: 'catat', kind: 'sequence', label: 'Ya' },
    { id: 'f6', from: 'tolak', to: 'ditolak', kind: 'sequence' },
    { id: 'f7', from: 'catat', to: 'setuju', kind: 'sequence' },
    { id: 'f8', from: 'setuju', to: 'disetujui', kind: 'sequence' },
  ],
});

const after = RichGraph.parse({
  ...before,
  elements: [
    ...before.elements,
    { id: 'kuota', type: 'bpmn:UserTask', name: 'Cek Sisa Kuota Cuti', laneId: 'lane_hr' },
  ],
  flows: [
    ...before.flows.map((flow) => (flow.id === 'f2' ? { ...flow, to: 'kuota' } : flow)),
    { id: 'f9', from: 'kuota', to: 'tinjau', kind: 'sequence' },
  ],
});

async function layOut(graph: RichGraph): Promise<string> {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
  const result = await autoLayoutXml(xml);
  if (!result.ok) throw new Error(result.error);
  return result.xml;
}

const watched = (issues: { code: string }[]) =>
  issues.filter((issue) => issue.code === 'node-overlap' || issue.code === 'edge-through-shape');

describe('leave-request insertion (owner regression, step 2)', () => {
  it('is a structural edit that retargets a flow, so a diagram never arranged gets a fresh layout', () => {
    const { ops } = diffGraphs(before, after);
    expect(ops.map((op) => op.kind).sort()).toEqual(['create-element', 'create-flow', 'update-flow']);
    expect(ops).toContainEqual({ kind: 'update-flow', id: 'f2', patch: { to: 'kuota' } });
    const structural = isStructuralEdit(ops, !sameContainerStructure(before, after));
    expect(structural).toBe(true);
    expect(needsFreshLayout(false, structural)).toBe(true);
    expect(needsFreshLayout(true, structural)).toBe(false);
  });

  it('lays out with no overlap and no edge through a shape', async () => {
    const xml = await layOut(after);

    const { issues } = await validateLayoutXml(xml);

    expect(watched(issues)).toEqual([]);
    // The new step is where the layout put it, in the HR lane, not under another task.
    expect(xml).toContain('Cek Sisa Kuota Cuti');
    expect(await layoutRegressions(await layOut(before), xml)).toEqual([]);
  });
});

type DiShape = { $type: string; bpmnElement?: { id?: string; $type?: string }; bounds?: { x: number; y: number } };
type Parsed = { rootElement: { diagrams: { plane: { planeElement: DiShape[] } }[] } };

async function diShapes(xml: string) {
  const moddle = new BpmnModdle();
  const parsed = (await moddle.fromXML(xml)) as unknown as Parsed;
  const shapes = parsed.rootElement.diagrams[0].plane.planeElement.filter(
    (el) => el.$type === 'bpmndi:BPMNShape' && /Task$|Event$|Gateway$/.test(el.bpmnElement?.$type ?? ''),
  );
  return { moddle, parsed, shapes };
}

// What the old position restore did: every shape that was on the canvas goes back to its old spot.
async function withOldPositions(newXml: string, oldXml: string): Promise<string> {
  const old = new Map((await diShapes(oldXml)).shapes.map((s) => [s.bpmnElement?.id, s.bounds]));
  const { moddle, parsed, shapes } = await diShapes(newXml);
  for (const shape of shapes) {
    const at = old.get(shape.bpmnElement?.id);
    if (at && shape.bounds) Object.assign(shape.bounds, { x: at.x, y: at.y });
  }
  const serializer = moddle as unknown as {
    toXML(element: unknown, options: { format: boolean }): Promise<{ xml: string }>;
  };
  return (await serializer.toXML(parsed.rootElement, { format: true })).xml;
}

describe('what keeping the old positions did to that edit', () => {
  it('is what the arranged-diagram check exists to catch', async () => {
    const oldXml = await layOut(before);
    const restored = await withOldPositions(await layOut(after), oldXml);

    const found = await layoutRegressions(oldXml, restored);

    // The new step's route runs through shapes that went back to their old places.
    expect(found.map((issue) => issue.code)).toContain('edge-through-shape');
  });
});
