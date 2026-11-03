import type { ProjectedDecision } from '../dmn/dmnProject';
import { splitValues } from '../dmn/dmnProject';
import type { Chip, Cue, El, RuleView, Tr } from './types';

/**
 * The "rule" scene of a Business Rule Task linked to a decision table: sample inputs are made from the table
 * itself, the first row that matches them is shown with what it gives. Pure; the table comes in as plain data
 * (`DecisionView`), so this file never reads the DMN store. The sample inputs are synthetic: the scene says so.
 */

export interface DecisionView {
  id: string;
  name: string;
  hitPolicy: string;
  inputs: string[];
  outputs: string[];
  rules: { when: string[]; then: string[] }[];
}

/** The decision as the video needs it; null for a literal expression or a table without rules. */
export function decisionViewOf(d: ProjectedDecision): DecisionView | null {
  const table = d.table;
  if (!table || table.rules.length === 0) return null;
  return {
    id: d.id,
    name: d.name?.trim() || d.id,
    hitPolicy: table.hitPolicy,
    inputs: table.inputs.map((i) => i.label?.trim() || i.expr),
    outputs: table.outputs.map((o) => o.label?.trim() || o.name?.trim() || o.id),
    rules: table.rules.map((r) => ({ when: r.when, then: r.then })),
  };
}

type Val = string | number | boolean;
const NUM = '-?\\d+(?:\\.\\d+)?';
const isAny = (entry: string) => entry.trim() === '' || entry.trim() === '-';
const unquote = (s: string) =>
  s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : undefined;

/** A value the first alternative of a unary test accepts (a literal, the edge of a range, one past a bound). */
function sampleOf(entry: string): Val | undefined {
  if (isAny(entry)) return undefined;
  const first = splitValues(entry.trim())[0]?.trim() ?? '';
  if (!first || /^not\s*\(/i.test(first)) return undefined;
  const text = unquote(first);
  if (text !== undefined) return text;
  if (first === 'true' || first === 'false') return first === 'true';
  if (new RegExp(`^${NUM}$`).test(first)) return Number(first);
  const cmp = new RegExp(`^(>=|<=|>|<)\\s*(${NUM})$`).exec(first);
  if (cmp)
    return cmp[1] === '>'
      ? Number(cmp[2]) + 1
      : cmp[1] === '<'
        ? Number(cmp[2]) - 1
        : Number(cmp[2]);
  const range = new RegExp(`^([\\[(])\\s*(${NUM})\\s*\\.\\.\\s*(${NUM})\\s*([\\])])$`).exec(first);
  if (range) return range[1] === '(' ? Number(range[2]) + 1 : Number(range[2]);
  // an unquoted word is a literal; anything with symbols is an expression the video cannot evaluate
  return /^[\p{L}\p{N}_ .-]+$/u.test(first) ? first : undefined;
}

function oneHolds(alt: string, v: Val): boolean {
  const text = unquote(alt);
  if (text !== undefined) return v === text;
  if (alt === 'true' || alt === 'false') return v === (alt === 'true');
  if (new RegExp(`^${NUM}$`).test(alt)) return v === Number(alt);
  if (typeof v !== 'number') return v === alt;
  const cmp = new RegExp(`^(>=|<=|>|<)\\s*(${NUM})$`).exec(alt);
  if (cmp) {
    const n = Number(cmp[2]);
    return cmp[1] === '>' ? v > n : cmp[1] === '<' ? v < n : cmp[1] === '>=' ? v >= n : v <= n;
  }
  const range = new RegExp(`^([\\[(])\\s*(${NUM})\\s*\\.\\.\\s*(${NUM})\\s*([\\])])$`).exec(alt);
  if (range) {
    const lo = Number(range[2]);
    const hi = Number(range[3]);
    return (range[1] === '(' ? v > lo : v >= lo) && (range[4] === ')' ? v < hi : v <= hi);
  }
  return false;
}

/** A small subset of unary tests (literals, comparisons, ranges, lists, `not(...)`); anything else does not match. */
function holds(entry: string, v: Val | undefined): boolean {
  if (isAny(entry)) return true;
  if (v === undefined) return false;
  const not = /^not\s*\(([\s\S]*)\)$/i.exec(entry.trim());
  if (not) return !holds(not[1], v);
  return splitValues(entry.trim()).some((alt) => oneHolds(alt.trim(), v));
}

export interface RuleScene {
  title: string;
  subtitle: string;
  kindLabel: string;
  chips: Chip[];
  rule: RuleView;
  caption: string;
  dur: number;
  cues: Cue[];
}

/**
 * Sample inputs come from the second row (the first when there is one), a column that row leaves open takes its
 * first value anywhere in the table. The first row that holds for all of them is shown, else the first row.
 */
export function ruleScene(el: El, view: DecisionView, tr: Tr, lane = ''): RuleScene | null {
  if (view.rules.length === 0) return null;
  const pivot = view.rules[Math.min(1, view.rules.length - 1)];
  const sample = view.inputs.map((_, c) => {
    const own = sampleOf(pivot.when[c] ?? '');
    if (own !== undefined) return own;
    for (const r of view.rules) {
      const v = sampleOf(r.when[c] ?? '');
      if (v !== undefined) return v;
    }
    return undefined;
  });
  const found = view.rules.findIndex((r) => sample.every((v, c) => holds(r.when[c] ?? '', v)));
  const matched = found >= 0;
  const index = matched ? found : 0;
  const row = view.rules[index];
  const rule: RuleView = {
    decisionName: view.name,
    hitPolicy: view.hitPolicy,
    index: index + 1,
    total: view.rules.length,
    matched,
    inputs: view.inputs.map((label, c) => ({
      label,
      entry: (row.when[c] ?? '').trim() || '-',
      sample: sample[c] === undefined ? '-' : String(sample[c]),
    })),
    outputs: view.outputs.map((label, c) => ({ label, value: (row.then[c] ?? '').trim() })),
  };
  const result = rule.outputs.map((o) => `${o.label} = ${o.value}`).join(', ');
  const body = tr(matched ? 'video.cap.rule' : 'video.cap.ruleNone', {
    decision: view.name,
    n: rule.index,
    total: rule.total,
    result,
  });
  const dur = Math.min(7.5, 3.2 + 0.55 * (rule.inputs.length + rule.outputs.length));
  return {
    title: el.name.trim() || view.name,
    subtitle: tr('video.rule.body', { name: view.name }),
    kindLabel: tr('video.kind.rule'),
    chips: [
      { k: tr('video.chip.rule'), v: view.name },
      { k: tr('video.chip.hit'), v: view.hitPolicy },
    ],
    rule,
    caption: lane ? tr('video.cap.lane', { lane, text: body }) : body,
    dur,
    cues: [
      { t: 0.1, kind: 'whoosh' },
      { t: 1.0, kind: 'tick' },
      { t: 1.7, kind: 'pop' },
      { t: dur - 1.4, kind: 'ding' },
    ],
  };
}
