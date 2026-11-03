import { describe, expect, it } from 'vitest';
import type { ProjectedDecision } from '../dmn/dmnProject';
import { linkDecision } from '../dmn/decisionLink';
import { decisionViewOf, ruleScene, type DecisionView } from './decisionScene';
import { buildScenarios } from './scenarios';
import { onboarding, TODAY, trEn } from './testkit';
import type { El } from './types';

const el = { id: 't', type: 'bpmn:BusinessRuleTask', name: 'Check eligibility' } as El;
const view: DecisionView = {
  id: 'eligibility',
  name: 'Eligibility',
  hitPolicy: 'FIRST',
  inputs: ['Age', 'Plan'],
  outputs: ['Discount'],
  rules: [
    { when: ['< 18', '"Basic"'], then: ['0'] },
    { when: ['[18..64]', '"Gold", "Plus"'], then: ['15'] },
    { when: ['>= 65', '-'], then: ['25'] },
  ],
};

describe('ruleScene', () => {
  it('shows the first row the sample inputs match, with the inputs and what it gives', () => {
    const scene = ruleScene(el, view, trEn)!;
    expect(scene.rule).toMatchObject({ index: 2, total: 3, matched: true, hitPolicy: 'FIRST' });
    expect(scene.rule.inputs).toEqual([
      { label: 'Age', entry: '[18..64]', sample: '18' },
      { label: 'Plan', entry: '"Gold", "Plus"', sample: 'Gold' },
    ]);
    expect(scene.rule.outputs).toEqual([{ label: 'Discount', value: '15' }]);
    expect(scene.caption).toContain('illustrative');
    expect(scene.dur).toBeGreaterThan(0);
  });

  it('falls back to the first row, and says so, when no row matches', () => {
    const odd: DecisionView = {
      ...view,
      rules: [
        { when: ['f(x)', '"A"'], then: ['1'] },
        { when: ['g(y)', '"B"'], then: ['2'] },
      ],
    };
    const scene = ruleScene(el, odd, trEn)!;
    expect(scene.rule).toMatchObject({ index: 1, matched: false });
    expect(scene.caption).toContain('no row matches');
  });

  it('has nothing to show for a table without rules', () => {
    expect(ruleScene(el, { ...view, rules: [] }, trEn)).toBeNull();
  });
});

describe('decisionViewOf', () => {
  const projected = (table: ProjectedDecision['table']): ProjectedDecision => ({
    id: 'd1',
    name: 'Rule',
    logic: 'table',
    requires: { decisions: [], inputs: [] },
    table,
  });
  it('reads labels, falling back to the expression, name or id', () => {
    const v = decisionViewOf(
      projected({
        hitPolicy: 'UNIQUE',
        inputs: [
          { id: 'i1', expr: 'age' },
          { id: 'i2', label: 'Plan', expr: 'plan' },
        ],
        outputs: [{ id: 'o1', name: 'discount' }],
        rules: [{ id: 'r1', when: ['> 1', '"A"'], then: ['5'] }],
      })
    );
    expect(v).toMatchObject({
      id: 'd1',
      name: 'Rule',
      inputs: ['age', 'Plan'],
      outputs: ['discount'],
    });
  });
  it('is null for a literal expression or an empty table', () => {
    expect(decisionViewOf({ ...projected(undefined), logic: 'literal' })).toBeNull();
    expect(
      decisionViewOf(projected({ hitPolicy: 'UNIQUE', inputs: [], outputs: [], rules: [] }))
    ).toBeNull();
  });
});

describe('rule scenes in a scenario', () => {
  const opts = { detail: 'summary', today: TODAY, locale: 'en' } as const;
  const brt = onboarding.elements.find((e) => e.type === 'bpmn:BusinessRuleTask')!;

  it('replaces the plain step of a linked Business Rule Task, and leaves an unlinked one alone', () => {
    const linked = linkDecision(onboarding, brt.id, { decisionId: view.id });
    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    const main = buildScenarios(linked.graph, {}, {}, trEn, { ...opts, decisions: [view] })
      .scenarios[0];
    expect(main.scenes.find((s) => s.elId === brt.id)?.kind).toBe('rule');
    const without = buildScenarios(linked.graph, {}, {}, trEn, opts).scenarios[0];
    expect(without.scenes.find((s) => s.elId === brt.id)?.kind).toBe('auto');
    const unlinked = buildScenarios(onboarding, {}, {}, trEn, { ...opts, decisions: [view] })
      .scenarios[0];
    expect(unlinked.scenes.find((s) => s.elId === brt.id)?.kind).toBe('auto');
  });
});
