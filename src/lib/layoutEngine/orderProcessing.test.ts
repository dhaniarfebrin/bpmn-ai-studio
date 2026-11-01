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
