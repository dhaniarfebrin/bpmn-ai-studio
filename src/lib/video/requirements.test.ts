import { describe, expect, it } from 'vitest';
import { build } from '../reqdoc/build';
import { REQ_KINDS } from '../reqdoc/model';
import { buildScenarios } from './scenarios';
import { buildRequirementScenario, requirementCounts } from './requirements';
import { onboarding, TODAY, trEn } from './testkit';

const doc = build(onboarding, {}, null, {}, 'en', 'prd', undefined, { date: '2026-11-03' }).doc;

describe('buildRequirementScenario', () => {
  const scenario = buildRequirementScenario(doc, trEn, 'Onboarding')!;

  it('counts the requirements of each kind exactly as the document has them', () => {
    const items = doc.sections.filter((s) => s.enabled).flatMap((s) => s.items);
    const counts = requirementCounts(doc);
    for (const kind of REQ_KINDS) {
      const expected = items.filter((i) => i.reqId?.startsWith(`${kind}-`)).length;
      expect(counts.counts.find((c) => c.kind === kind)?.n ?? 0, kind).toBe(expected);
    }
    expect(counts.total).toBe(items.filter((i) => i.reqId).length);
    expect(counts.confirm).toBe(items.filter((i) => i.status === 'confirm').length);
    const overview = scenario.scenes.find((s) => s.id === 'requirements:counts');
    expect(overview?.req?.total).toBe(counts.total);
  });

  it('flags the items nobody has decided yet', () => {
    const shown = scenario.scenes.flatMap((s) => s.req?.section?.items ?? []);
    expect(shown.length).toBeGreaterThan(0);
    const confirmInDoc = doc.sections
      .flatMap((s) => s.items)
      .filter((i) => i.status === 'confirm' && i.reqId);
    expect(confirmInDoc.length).toBeGreaterThan(0);
    expect(shown.some((i) => i.confirm)).toBe(true);
  });

  it('is a sane scenario: intro first, durations, captions and a numbered step per scene', () => {
    expect(scenario.group).toBe('requirements');
    expect(scenario.scenes[0].kind).toBe('intro');
    for (const s of scenario.scenes) {
      expect(s.dur, s.id).toBeGreaterThan(0);
      expect(s.caption.trim(), s.id).not.toBe('');
    }
    expect(scenario.scenes.at(-1)?.pos.n).toBe(scenario.scenes.length - 1);
    expect(scenario.estSeconds).toBeGreaterThan(0);
  });

  it('is offered next to the others only when asked for, and is not one of the eight', () => {
    const opts = { detail: 'summary', today: TODAY, locale: 'en' } as const;
    const plain = buildScenarios(onboarding, {}, {}, trEn, opts);
    expect(plain.scenarios.some((s) => s.group === 'requirements')).toBe(false);
    const withDoc = buildScenarios(onboarding, {}, {}, trEn, { ...opts, requirements: doc });
    expect(withDoc.scenarios.at(-1)?.id).toBe('requirements');
    expect(withDoc.scenarios).toHaveLength(plain.scenarios.length + 1);
    expect(withDoc.omitted).toBe(plain.omitted);
  });
});

describe('buildRequirementScenario with nothing but items to confirm', () => {
  const confirmOnly = {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      items: s.items.map((i) => ({ ...i, reqId: undefined, status: 'confirm' as const })),
    })),
  };

  it('lists the items to confirm and draws no empty counts card', () => {
    const scenario = buildRequirementScenario(confirmOnly, trEn, 'Onboarding')!;
    expect(scenario).not.toBeNull();
    expect(scenario.scenes.some((s) => s.id === 'requirements:counts')).toBe(false);
    const rows = scenario.scenes.flatMap((s) => s.req?.section?.items ?? []);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.confirm)).toBe(true);
  });

  it('is null when there is nothing at all', () => {
    const empty = {
      ...doc,
      sections: doc.sections.map((s) => ({ ...s, items: [] })),
    };
    expect(buildRequirementScenario(empty, trEn, 'Onboarding')).toBeNull();
  });
});
