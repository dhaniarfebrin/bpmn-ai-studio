import { describe, expect, it } from 'vitest';
import {
  loadBases,
  renderResults,
  runScenario,
  scoreStep,
  validateScenarios,
  type ScenarioResult,
} from '../../eval/precision';
import basesJson from '../../eval/bases.json';
import scenariosJson from '../../eval/scenarios.json';
import type { RichGraph, RichGraphElement } from './richGraphSchema';

// Key-free unit tests for the live-eval metrics (eval/precision.ts).

function graph(over: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'collaboration' },
    pools: [{ id: 'pool_1', name: 'Company' }],
    lanes: [
      { id: 'lane_a', name: 'Alpha Lane', order: 0, poolId: 'pool_1' },
      { id: 'lane_b', name: 'Beta Lane', order: 1, poolId: 'pool_1' },
    ],
    elements: [
      { id: 'a', type: 'bpmn:UserTask', name: 'Alpha Task', laneId: 'lane_a' },
      { id: 'b', type: 'bpmn:UserTask', name: 'Bravo Task', laneId: 'lane_a' },
    ],
    flows: [{ id: 'f1', from: 'a', to: 'b', kind: 'sequence' }],
    ...over,
  };
}

const task = (id: string, name: string, laneId = 'lane_a'): RichGraphElement => ({
  id,
  type: 'bpmn:UserTask',
  name,
  laneId,
});

describe('scoreStep', () => {
  it('counts an expected add as compliant and precise', () => {
    const before = graph();
    const after = graph({ elements: [...before.elements, task('c', 'Charlie Task')] });
    const m = scoreStep(before, after, { changed: ['Charlie Task'] });
    expect(m.compliance).toEqual({ met: 1, expected: 1 });
    expect(m.precision).toEqual({ clean: 1, touched: 1 });
    expect(m.ok).toBe(true);
  });

  it('counts both names of a rename and flags a stray rename', () => {
    const before = graph();
    const after = graph({
      elements: [task('a', 'Alpha Renamed'), task('b', 'Bravo Renamed')],
    });
    const m = scoreStep(before, after, { changed: ['Alpha Task', 'Alpha Renamed'] });
    expect(m.compliance).toEqual({ met: 2, expected: 2 });
    expect(m.precision).toEqual({ clean: 2, touched: 4 });
    expect(m.unexpected).toEqual(['Bravo Task', 'Bravo Renamed']);
    expect(m.ok).toBe(false);
  });

  it('reports a missing change and an untouched graph as 0 of 1', () => {
    const before = graph();
    const m = scoreStep(before, structuredClone(before), { changed: ['Charlie Task'] });
    expect(m.compliance).toEqual({ met: 0, expected: 1 });
    expect(m.precision).toEqual({ clean: 0, touched: 0 });
    expect(m.missing).toEqual(['Charlie Task']);
    expect(m.ok).toBe(false);
  });

  it('passes a question when nothing changed and fails when something did', () => {
    const before = graph();
    expect(scoreStep(before, structuredClone(before), {}).ok).toBe(true);
    const after = graph({ elements: [task('a', 'Alpha Task'), task('b', 'Bravo Task', 'lane_b')] });
    const m = scoreStep(before, after, {});
    expect(m.precision).toEqual({ clean: 0, touched: 1 });
    expect(m.unexpected).toEqual(['Bravo Task']);
  });

  it('counts a lane move as a change to the element only', () => {
    const before = graph();
    const after = graph({ elements: [task('a', 'Alpha Task'), task('b', 'Bravo Task', 'lane_b')] });
    const m = scoreStep(before, after, { changed: ['Bravo Task'] });
    expect(m.touched).toEqual(['Bravo Task']);
    expect(m.ok).toBe(true);
  });

  it('does not count the elements of a renamed lane as changed', () => {
    const before = graph();
    const after = graph({
      lanes: [
        { id: 'lane_a', name: 'Gamma Lane', order: 0, poolId: 'pool_1' },
        { id: 'lane_b', name: 'Beta Lane', order: 1, poolId: 'pool_1' },
      ],
    });
    const m = scoreStep(before, after, { changed: ['Alpha Lane'], lanes: ['Gamma Lane'] });
    expect(m.touched).toEqual(['Alpha Lane', 'Gamma Lane']);
    expect(m.compliance).toEqual({ met: 2, expected: 2 });
    expect(m.ok).toBe(true);
  });

  it('counts a removed element', () => {
    const before = graph();
    const after = graph({ elements: [task('a', 'Alpha Task')], flows: [] });
    const m = scoreStep(before, after, { changed: ['Bravo Task'] });
    expect(m.touched).toEqual(['Bravo Task']);
    expect(m.ok).toBe(true);
  });

  it('ignores id churn when names and lanes stay the same', () => {
    const before = graph();
    const after = graph({ elements: [task('x1', 'Alpha Task'), task('x2', 'Bravo Task')] });
    expect(scoreStep(before, after, {}).touched).toEqual([]);
  });

  it('checks expected pools and lanes are present after the step', () => {
    const before = graph();
    const after = graph({ pools: [...(before.pools ?? []), { id: 'pool_2', name: 'Vendor Pool' }] });
    expect(scoreStep(before, after, { pools: ['Vendor Pool'] }).ok).toBe(true);
    const miss = scoreStep(before, after, { pools: ['Other Pool'], lanes: ['Beta Lane'] });
    expect(miss.compliance).toEqual({ met: 1, expected: 2 });
    expect(miss.missing).toEqual(['Other Pool']);
    expect(miss.unexpected).toEqual(['Vendor Pool']);
  });

  it('matches unchanged names exactly and lets them win over a loose changed match', () => {
    const before = graph({ elements: [task('a', 'Review'), task('b', 'Review Request')] });
    const after = graph({ elements: [task('a', 'Review Edited'), task('b', 'Review Request')] });
    expect(scoreStep(before, after, { changed: ['Review'] }).ok).toBe(true);
    // 'Review Request' contains 'Review' but is exact-matched, so a touched 'Review' is not a clash.
    expect(scoreStep(before, after, { changed: ['Review'], unchanged: ['Review Request'] }).ok).toBe(true);
    const clash = scoreStep(before, after, { changed: ['Review'], unchanged: ['Review'] });
    expect(clash.unexpected).toEqual(['Review']);
  });

  it('matches names loosely only for four characters or more', () => {
    const before = graph();
    const after = graph({ elements: [...before.elements, task('c', 'Notify HR team')] });
    expect(scoreStep(before, after, { changed: ['Notify HR'] }).ok).toBe(true);
    const short = graph({ elements: [...before.elements, task('c', 'HRD check')] });
    expect(scoreStep(before, short, { changed: ['HR'] }).ok).toBe(false);
  });
});

describe('validateScenarios', () => {
  const bases = loadBases(basesJson);
  const ok = {
    id: 's1',
    locale: 'en',
    steps: [{ prompt: 'p', expect: { changed: ['Review Request'] } }],
  };

  it('accepts the shipped scenarios: 8 total, 4 per locale', () => {
    const all = validateScenarios(scenariosJson, bases);
    expect(all).toHaveLength(8);
    expect(all.filter((s) => s.locale === 'en')).toHaveLength(4);
    expect(all.filter((s) => s.locale === 'id')).toHaveLength(4);
    expect(all.some((s) => s.steps.length === 3)).toBe(true);
  });

  it.each([
    ['bad locale', { ...ok, locale: 'fr' }],
    ['no steps', { ...ok, steps: [] }],
    ['empty prompt', { ...ok, steps: [{ prompt: '', expect: {} }] }],
    ['unknown expect key', { ...ok, steps: [{ prompt: 'p', expect: { moved: ['x'] } }] }],
    [
      'changed and unchanged overlap',
      { ...ok, steps: [{ prompt: 'p', expect: { changed: ['Review Request'], unchanged: ['review request'] } }] },
    ],
    ['unchanged name missing from the base', { ...ok, steps: [{ prompt: 'p', expect: { unchanged: ['Nope Nope'] } }] }],
  ])('rejects %s', (_name, bad) => {
    expect(() => validateScenarios([bad], bases)).toThrow();
  });

  it('rejects duplicate ids', () => {
    expect(() => validateScenarios([ok, ok], bases)).toThrow(/duplicate/i);
  });

  it('rejects a base with a semantic error', () => {
    const broken = structuredClone(basesJson) as typeof basesJson;
    broken.en.flows = broken.en.flows.filter((flow) => flow.from !== 'gw_decision');
    expect(() => loadBases(broken)).toThrow();
  });
});

describe('runScenario', () => {
  const scenario = {
    id: 'chain',
    locale: 'en' as const,
    steps: [
      { prompt: 'add c', expect: { changed: ['Charlie Task'] } },
      { prompt: 'add d', expect: { changed: ['Delta Task'], unchanged: ['Charlie Task'] } },
    ],
  };

  it('feeds each step the graph the previous step produced', async () => {
    const seen: string[][] = [];
    const out = await runScenario(scenario, graph(), async (g, prompt) => {
      seen.push(g.elements.map((e) => e.name));
      const name = prompt === 'add c' ? 'Charlie Task' : 'Delta Task';
      return { graph: { ...g, elements: [...g.elements, task(name, name)] }, via: 'graph' };
    });
    expect(seen[1]).toContain('Charlie Task');
    expect(out.steps.map((s) => s.metrics?.ok)).toEqual([true, true]);
    expect(out.error).toBeUndefined();
  });

  it('records a provider error and skips the rest of the chain', async () => {
    const out = await runScenario(scenario, graph(), async () => {
      throw new Error('boom');
    });
    expect(out.error).toBe('boom');
    expect(out.steps).toHaveLength(1);
    expect(out.steps[0].metrics).toBeUndefined();
  });
});

describe('renderResults', () => {
  it('writes a header, one row per step and escapes pipes', async () => {
    const out: ScenarioResult = await runScenario(
      { id: 'q', locale: 'en', steps: [{ prompt: 'a | b', expect: {} }] },
      graph(),
      async (g) => ({ graph: g, via: 'answer' }),
    );
    const md = renderResults({ provider: 'deepseek', model: 'm', date: '2026-10-28' }, [out]);
    expect(md).toContain('# Precision eval: deepseek / m (2026-10-28)');
    expect(md).toContain('a \\| b');
    expect(md).toMatch(/\| q \| en \| 1 \|.*\| answer \| 0\/0 \| 0\/0 \| yes \|/);
    expect(md).toContain('1/1 steps ok');
  });
});
