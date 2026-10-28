import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { RichGraph } from '@/lib/richGraphSchema';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { validateLayoutXml } from '@/lib/layoutValidate';
import type { Locale } from '@/i18n';
import { getTemplate, listTemplates } from './index';

const LOCALES: Locale[] = ['en', 'id'];
const IDS = [
  'leave-request',
  'purchase-order',
  'customer-complaint',
  'employee-onboarding',
  'invoice-approval',
  'it-incident',
];
const DECISION = new Set(['bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway']);

// Everything except the words: ids, types, lanes and flow wiring.
function structure(graph: RichGraph) {
  return {
    process: [graph.process.id, graph.process.kind],
    pools: (graph.pools ?? []).map((pool) => pool.id),
    lanes: (graph.lanes ?? []).map((lane) => [lane.id, lane.order, lane.poolId]),
    elements: graph.elements.map((el) => [el.id, el.type, el.laneId, el.attachedTo, el.eventDefinition]),
    flows: graph.flows.map((f) => [f.id, f.from, f.to, f.kind, f.default, Boolean(f.label)]),
  };
}

describe('process templates', () => {
  it.each(LOCALES)('lists the six templates in %s with a title and summary', (locale) => {
    const list = listTemplates(locale);
    expect(list.map((item) => item.id)).toEqual(IDS);
    for (const item of list) {
      expect(item.title.trim()).not.toBe('');
      expect(item.summary.trim()).not.toBe('');
    }
  });

  it('shows Indonesian titles in id and keeps the same ids', () => {
    const en = listTemplates('en');
    const id = listTemplates('id');
    expect(id.map((item) => item.id)).toEqual(en.map((item) => item.id));
    expect(id[0].title).toBe('Pengajuan cuti');
    expect(en[0].title).toBe('Leave request');
  });

  it('throws for an unknown template', () => {
    expect(() => getTemplate('nope', 'en')).toThrow(/nope/);
  });

  it.each(IDS)('%s has the same structure in English and Indonesian', (id) => {
    expect(structure(getTemplate(id, 'id'))).toEqual(structure(getTemplate(id, 'en')));
  });

  describe.each(IDS.flatMap((id) => LOCALES.map((locale) => [id, locale] as const)))(
    '%s (%s)',
    (id, locale) => {
      const graph = getTemplate(id, locale);

      it('is schema-valid with no normalize repairs and no semantic issues', () => {
        expect(RichGraph.safeParse(graph).success).toBe(true);
        const normalized = normalizeRichGraph(graph);
        expect(normalized.warnings).toEqual([]);
        expect(validateGraphSemantics(normalized.graph)).toEqual([]);
      });

      it('has one start and an end in every pool, and named lanes with work in them', () => {
        const lanes = graph.lanes ?? [];
        const pools = graph.pools ?? [];
        expect(pools.length).toBeGreaterThanOrEqual(1);
        expect(lanes.length).toBeGreaterThanOrEqual(2);
        for (const pool of pools) {
          const poolLaneIds = new Set(lanes.filter((l) => l.poolId === pool.id).map((l) => l.id));
          const inPool = graph.elements.filter((el) => el.laneId && poolLaneIds.has(el.laneId));
          expect(inPool.filter((el) => el.type === 'bpmn:StartEvent'), pool.id).toHaveLength(1);
          expect(inPool.some((el) => el.type === 'bpmn:EndEvent'), pool.id).toBe(true);
        }
        for (const lane of lanes) {
          expect(lane.name.trim(), lane.id).not.toBe('');
          expect(graph.elements.some((el) => el.laneId === lane.id), lane.id).toBe(true);
        }
      });

      it('labels every outgoing flow of a decision gateway', () => {
        const decisions = graph.elements.filter((el) => DECISION.has(el.type));
        for (const gateway of decisions) {
          const outgoing = graph.flows.filter((f) => f.from === gateway.id);
          expect(outgoing.length, gateway.id).toBeGreaterThanOrEqual(2);
          for (const flow of outgoing) expect(flow.label?.trim(), flow.id).toBeTruthy();
        }
      });

      it('gives every step a name, except plain parallel gateways', () => {
        for (const el of graph.elements) {
          if (el.type === 'bpmn:ParallelGateway') continue;
          expect(el.name.trim(), el.id).not.toBe('');
        }
      });

      it('renders, lays out and passes the layout validator without warnings', async () => {
        const target = await buildDiagramXml(graph);
        expect(target.laidOut).toBe(true);
        expect(target.warnings).toEqual([]);
        expect(await validateLayoutXml(target.xml)).toEqual({ ok: true, issues: [] });
      });
    },
  );

  describe('everyday office wording and realism', () => {
    it('uses the everyday Indonesian words, not the stilted ones', () => {
      for (const id of IDS) {
        const text = JSON.stringify(getTemplate(id, 'id'));
        expect(text, id).not.toMatch(/peminta|faktur/i);
      }
      expect(JSON.stringify(getTemplate('purchase-order', 'id'))).toMatch(/Pemohon/);
      expect(listTemplates('id').find((item) => item.id === 'invoice-approval')?.title).toBe(
        'Persetujuan tagihan',
      );
    });

    it('leave request: each rejection notice sits in the lane of the gateway that rejects', () => {
      const graph = getTemplate('leave-request', 'en');
      const byId = new Map(graph.elements.map((el) => [el.id, el]));
      const rejections = graph.flows.filter(
        (f) => f.label === 'No' && byId.get(f.to)?.type === 'bpmn:SendTask',
      );
      expect(rejections).toHaveLength(2);
      for (const flow of rejections) {
        expect(byId.get(flow.to)?.laneId, flow.id).toBe(byId.get(flow.from)?.laneId);
      }
      // Two different senders, so two notices, both ending the same rejected path.
      expect(new Set(rejections.map((f) => f.to)).size).toBe(2);
    });

    it('invoice approval: the finance manager can reject, and a rejection goes back to the supplier', () => {
      const graph = getTemplate('invoice-approval', 'en');
      const managerLane = graph.lanes?.find((lane) => lane.name === 'Finance manager')?.id;
      const gateways = graph.elements.filter(
        (el) => el.laneId === managerLane && el.type === 'bpmn:ExclusiveGateway',
      );
      expect(gateways).toHaveLength(1);
      const noBranch = graph.flows.find((f) => f.from === gateways[0].id && f.label === 'No');
      expect(noBranch?.default).toBe(true);
      expect(graph.elements.find((el) => el.id === noBranch?.to)?.name).toBe(
        'Return invoice to supplier',
      );
    });
  });
});
