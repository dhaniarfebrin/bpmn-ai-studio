// @vitest-environment node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutQuality, type LayoutQuality } from './layoutQuality';
import { polishLayout } from './polishLayout';
import { corpusCases, renderCase } from './testing/layoutCorpusCases';

// The auto-layout pipeline over the whole corpus. Hard defects must stay at zero; soft metrics
// must not get worse than the recorded baseline. To record a new baseline after an improvement:
// LAYOUT_BASELINE=update bunx vitest run src/lib/layoutQuality.corpus.test.ts
// LAYOUT_REPORT=<file> writes every case's numbers and defects to that file.

const BASELINE = join(process.cwd(), 'src/lib/__snapshots__/layoutQuality.baseline.json');
type Soft = LayoutQuality['soft'];

describe('layout quality corpus', () => {
  it('has no hard defect, no grid fallback, no soft regression, and is deterministic and stable', async () => {
    const cases = await corpusCases(process.cwd());
    const failures: string[] = [];
    const soft: Soft = { labelOverLabel: 0, labelOverEdge: 0, gatewaySharedLines: 0, crossings: 0, bends: 0 };
    const report: unknown[] = [];
    const times: number[] = [];
    for (const c of cases) {
      const started = performance.now();
      const rendered = await renderCase(c.graph);
      times.push(performance.now() - started);
      if (!rendered.laidOut) failures.push(`${c.name}: layout fell back to the grid`);
      const q = await layoutQuality(rendered.xml);
      failures.push(...q.defects.map((d) => `${c.name}: ${d}`));
      for (const key of Object.keys(soft) as (keyof Soft)[]) soft[key] += q.soft[key];
      if ((await renderCase(c.graph)).xml !== rendered.xml) failures.push(`${c.name}: not deterministic`);
      if (rendered.laidOut && (await polishLayout(rendered.xml)) !== rendered.xml) failures.push(`${c.name}: polish not stable`);
      report.push({ name: c.name, ms: Math.round(times[times.length - 1]), laidOut: rendered.laidOut, ...q });
    }
    if (process.env.LAYOUT_REPORT) writeFileSync(process.env.LAYOUT_REPORT, JSON.stringify({ soft, report }, null, 1));
    if (process.env.LAYOUT_BASELINE === 'update') writeFileSync(BASELINE, `${JSON.stringify(soft, null, 2)}\n`);

    expect(cases.length).toBeGreaterThan(230);
    expect(failures).toEqual([]);
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Soft;
    for (const key of Object.keys(soft) as (keyof Soft)[]) expect(soft[key], key).toBeLessThanOrEqual(baseline[key]);
  }, 600_000);
});
