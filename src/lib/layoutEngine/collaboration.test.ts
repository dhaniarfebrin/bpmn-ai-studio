// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { graphToXml } from '../graphToXml';
import { layoutQuality } from '../layoutQuality';
import { normalizeRichGraph } from '../richGraphNormalize';
import type { RichGraph } from '../richGraphSchema';
import { richGraphToRenderGraph } from '../richGraphToRender';
import { corpusGraph } from '../testing/layoutCorpus';
import { corpusCases, renderCase } from '../testing/layoutCorpusCases';

// The engine (fork F3) gives all pools one left edge and one width, routes message flows clear of
// the pools in between and of other flows, and puts their names in the gaps between pools.

// Null where the engine needs the app's boundary-event retry (autoLayoutXml); the corpus test
// covers those.
async function engineLayout(graph: RichGraph): Promise<string | null> {
  const { layoutProcess } = await import('./index.js');
  try {
    return (await layoutProcess(graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph)))).xml;
  } catch {
    return null;
  }
}

const messageIds = (xml: string) => new Set([...xml.matchAll(/<bpmn:messageFlow id="([^"]+)"/g)].map((m) => m[1]));

describe('pools and message flows from the layout engine', () => {
  it('aligns every pool and keeps message flows out of foreign pools, off other flows and their names off borders', async () => {
    const problems: string[] = [];
    let checked = 0;
    for (const c of await corpusCases(process.cwd())) {
      const pools = c.graph.pools ?? [];
      // Black boxes only: nothing for the engine to lay out (autoLayoutXml skips it).
      if (pools.length < 2 || pools.every((p) => p.blackBox)) continue;
      const xml = await engineLayout(c.graph);
      if (!xml) continue;
      checked += 1;
      const ids = messageIds(xml);
      const q = await layoutQuality(xml);
      const own = (line: string) => line.split(' ').slice(1).some((id) => ids.has(id));
      problems.push(
        ...q.defects.filter((d) => /^(poolMisaligned|messageThroughPool)/.test(d)).map((d) => `${c.name}: ${d}`),
        ...q.notes.filter((n) => /^(sharedSegments|labelOnBorder|labelOver)/.test(n) && own(n)).map((n) => `${c.name}: ${n}`),
      );
    }
    expect(checked).toBeGreaterThan(100);
    expect(problems).toEqual([]);
  }, 600_000);

  it('keeps the message-flow names of seeds 68 and 85 off the pool borders', async () => {
    for (const seed of [68, 85]) {
      const { xml } = await renderCase(corpusGraph(seed));
      expect((await layoutQuality(xml)).notes.filter((n) => n.startsWith('labelOnBorder'))).toEqual([]);
    }
  });
});
