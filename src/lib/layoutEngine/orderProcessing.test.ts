// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { RichGraph } from '../richGraphSchema';
import { renderCase } from '../testing/layoutCorpusCases';

// The order-processing diagram from the readability report: three lanes, an in-stock split whose
// negative row (notify, cancel) sits between the columns of the happy path (pack, invoice).
const hand = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/fixtures/layout-corpus.json'), 'utf8')) as Record<string, unknown>;

const waypoints = (xml: string, flow: string): [number, number][] => {
  const edge = new RegExp(`<bpmndi:BPMNEdge id="[^"]*" bpmnElement="${flow}"[^>]*>([\\s\\S]*?)</bpmndi:BPMNEdge>`).exec(xml);
  return [...(edge?.[1] ?? '').matchAll(/<di:waypoint x="([\d.-]+)" y="([\d.-]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
};

describe('order processing layout', () => {
  it('draws notify -> cancel straight across the happy path instead of looping over it, and keeps every label in the pool', async () => {
    const { xml, laidOut } = await renderCase(RichGraph.parse(hand['order-processing-lanes']));
    expect(laidOut).toBe(true);
    const f7 = waypoints(xml, 'f7');
    expect(f7).toHaveLength(2);
    expect(f7[0][1]).toBe(f7[1][1]);
    const q = await layoutQuality(xml);
    expect(q.defects).toEqual([]);
    expect(q.soft.excursions).toBe(0);
    expect(q.soft.detours).toBe(0);
    expect(q.soft.labelOutsideContainer).toBe(0);
    expect(q.soft.labelOnBorder).toBe(0);
    expect(q.soft.crossings).toBeLessThanOrEqual(2);
    expect(q.soft.bends).toBeLessThanOrEqual(6);
  });
});

// y of the middle of an element's shape.
const centerY = (xml: string, id: string): number => {
  const m = new RegExp(`bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x="[\\d.-]+" y="([\\d.-]+)" width="[\\d.]+" height="([\\d.]+)"`).exec(xml);
  return Number(m?.[1]) + Number(m?.[2]) / 2;
};

describe('main branch of a split', () => {
  const graph = (flipFlows: boolean, rename?: (label: string) => string) => {
    const g = RichGraph.parse(structuredClone(hand['order-processing-labelled']));
    if (flipFlows) g.flows.splice(2, 2, g.flows[3], g.flows[2]);
    if (rename) for (const f of g.flows) if (f.label) f.label = rename(f.label);
    return g;
  };

  it.each([
    ['Yes first', false],
    ['No first', true],
  ])('draws the positive branch straight and the negative one below, whichever is declared first (%s)', async (_, flip) => {
    const { xml } = await renderCase(graph(flip));
    // The default flag is on "No", as the app's templates do, yet "Yes" stays on the gateway row.
    expect(centerY(xml, 'pack')).toBe(centerY(xml, 'gw'));
    expect(centerY(xml, 'notify')).toBeGreaterThan(centerY(xml, 'gw'));
    const q = await layoutQuality(xml);
    expect(q.soft.mainBranchBent).toBe(0);
    expect(q.soft.negativeUp).toBe(0);
    expect(q.soft.crossings).toBeLessThanOrEqual(1);
    expect(q.soft.excursions).toBe(0);
    expect(q.soft.detours).toBe(0);
  });

  it('reads Indonesian labels', async () => {
    const { xml } = await renderCase(graph(true, (label) => (label === 'Yes' ? 'Ya' : 'Tidak')));
    expect(centerY(xml, 'pack')).toBe(centerY(xml, 'gw'));
    expect(centerY(xml, 'notify')).toBeGreaterThan(centerY(xml, 'gw'));
  });

  it('reads the end events when the flows carry no label', async () => {
    const g = graph(true);
    for (const f of g.flows) {
      delete f.label;
      delete f.condition;
    }
    const { xml } = await renderCase(g);
    // "Order cancelled" is negative; "Order completed" is not.
    expect(centerY(xml, 'pack')).toBe(centerY(xml, 'gw'));
    expect(centerY(xml, 'notify')).toBeGreaterThan(centerY(xml, 'gw'));
  });

  it('puts the rejection of the templates below the split', async () => {
    const { getTemplate } = await import('../../features/chat/templates');
    for (const [id, gateway, reject] of [
      ['purchase-order', 'g_budget', 't_reject'],
      ['leave-request', 'g_ok', 't_reject_mgr'],
    ] as const) {
      const { xml } = await renderCase(getTemplate(id, 'en'));
      expect(centerY(xml, reject), `${id} ${reject}`).toBeGreaterThan(centerY(xml, gateway));
    }
  });
});
