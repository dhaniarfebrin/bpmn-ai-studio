// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { layoutQuality } from '../layoutQuality';
import { polishLayout } from '../polishLayout';
import { RichGraph } from '../richGraphSchema';
import { corpusGraph } from '../testing/layoutCorpus';
import { renderCase } from '../testing/layoutCorpusCases';
import { HEADER, MIN_LANE } from './containers';
import { list, type El } from './model';

const hand = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/fixtures/layout-corpus.json'), 'utf8')) as Record<string, unknown>;

async function boxes(xml: string): Promise<Map<string, { x: number; y: number; width: number; height: number }>> {
  const { rootElement: defs } = await new BpmnModdle().fromXML(xml);
  const out = new Map();
  for (const d of list(defs, 'diagrams')) {
    for (const pe of list(d.plane as El, 'planeElement')) if (pe.bounds) out.set((pe.bpmnElement as El).id, pe.bounds);
  }
  return out;
}

const containerDefects = async (xml: string) =>
  (await layoutQuality(xml)).defects.filter((d) => /^(headerOverlap|poolMisaligned|thinLane)/.test(d));

describe('fitContainers (through the auto-layout pipeline)', () => {
  it('puts each child lane one header strip inside its parent', async () => {
    const { xml, laidOut } = await renderCase(RichGraph.parse(hand['nested-lanes']));
    expect(laidOut).toBe(true);
    const b = await boxes(xml);
    for (const [child, parent] of [['l_rec', 'l_hr'], ['l_pay', 'l_hr'], ['l_mgr', 'l_dept'], ['l_team', 'l_dept']]) {
      expect(b.get(child)!.x).toBe(b.get(parent)!.x + HEADER);
      expect(b.get(child)!.x + b.get(child)!.width).toBe(b.get(parent)!.x + b.get(parent)!.width);
    }
    expect(await containerDefects(xml)).toEqual([]);
  });

  it('gives all pools one left edge and one width, and keeps start labels off the lane header', async () => {
    const { xml } = await renderCase(RichGraph.parse(hand['mp1-shop-courier']));
    const b = await boxes(xml);
    const pools = ['Participant_1', 'Participant_2', 'Participant_3'].map((id) => b.get(id)!);
    expect(new Set(pools.map((p) => `${p.x}/${p.width}`)).size).toBe(1);
    expect(await containerDefects(xml)).toEqual([]);
  });

  it('keeps message flows out of pools that it widens, and is stable', async () => {
    for (const graph of [RichGraph.parse(hand['mp1-shop-courier']), corpusGraph(44), corpusGraph(109)]) {
      const { xml } = await renderCase(graph);
      const defects = (await layoutQuality(xml)).defects.filter((d) => /^(headerOverlap|messageThroughPool)/.test(d));
      expect(defects).toEqual([]);
      expect(await polishLayout(xml)).toBe(xml);
    }
  });

  it('gives an empty lane room instead of a 60 px sliver', async () => {
    const { xml } = await renderCase(corpusGraph(77));
    const b = await boxes(xml);
    expect(b.get('Lane_11')!.height).toBeGreaterThanOrEqual(MIN_LANE);
    expect(await containerDefects(xml)).toEqual([]);
  });
});
