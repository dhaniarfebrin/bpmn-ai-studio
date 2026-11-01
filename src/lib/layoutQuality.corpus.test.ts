// @vitest-environment node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutQuality, type LayoutQuality } from './layoutQuality';
import { polishLayout } from './polishLayout';
import { corpusCases, renderCase } from './testing/layoutCorpusCases';

// The auto-layout pipeline over the whole corpus. Hard defects must stay at zero; soft metrics
// must not get worse than the recorded baseline, per case, so a gain in one diagram cannot hide
// a regression in another. To record a new baseline after an improvement:
// LAYOUT_BASELINE=update bunx vitest run src/lib/layoutQuality.corpus.test.ts
// LAYOUT_REPORT=<file> writes every case's numbers and defects to that file.

const BASELINE = join(process.cwd(), 'src/lib/__snapshots__/layoutQuality.baseline.json');
type Soft = LayoutQuality['soft'];

describe('layout quality corpus', () => {
  it('has no hard defect, no grid fallback, no soft regression, and is deterministic and stable', async () => {
    const cases = await corpusCases(process.cwd());
    const failures: string[] = [];
    const soft: Soft = {
      labelOverLabel: 0,
      labelOverEdge: 0,
      gatewaySharedLines: 0,
      crossings: 0,
      bends: 0,
      branchLabelFar: 0,
      labelOnBorder: 0,
      labelTall: 0,
      sharedSegments: 0,
      doubleTracks: 0,
      arrowCrossings: 0,
      shapeHugs: 0,
      sameSideFlows: 0,
      detours: 0,
      excursions: 0,
      mainBranchBent: 0,
      negativeUp: 0,
      labelOutsideContainer: 0,
    };
    const perCase: Record<string, Soft> = {};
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
      perCase[c.name] = q.soft;
      if ((await renderCase(c.graph)).xml !== rendered.xml) failures.push(`${c.name}: not deterministic`);
      if (rendered.laidOut && (await polishLayout(rendered.xml)) !== rendered.xml) failures.push(`${c.name}: polish not stable`);
      report.push({ name: c.name, ms: Math.round(times[times.length - 1]), laidOut: rendered.laidOut, ...q });
    }
    if (process.env.LAYOUT_REPORT) writeFileSync(process.env.LAYOUT_REPORT, JSON.stringify({ soft, report }, null, 1));
    if (process.env.LAYOUT_BASELINE === 'update') writeFileSync(BASELINE, `${JSON.stringify({ total: soft, cases: perCase }, null, 1)}\n`);

    expect(cases.length).toBeGreaterThan(230);
    expect(failures).toEqual([]);
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as { total: Soft; cases: Record<string, Soft> };
    const regressions: string[] = [];
    for (const [name, now] of Object.entries(perCase)) {
      const before = baseline.cases[name];
      if (!before) continue; // a new case: recorded on the next baseline update
      for (const key of Object.keys(now) as (keyof Soft)[]) {
        if (now[key] > before[key]) regressions.push(`${name}: ${key} ${before[key]} -> ${now[key]}`);
      }
    }
    expect(regressions).toEqual([]);
  }, 600_000);
});
