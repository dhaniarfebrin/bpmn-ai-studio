import { describe, expect, it } from 'vitest';
import routing from '../../../eval/routing.json';
import { decisionSignals } from './decisionSignals';

// Key-free dry run of the routing pre-check on the shipped prompts (eval/routing.json): recall of the prompts that
// need the router, and no router call for plain diagram prompts. The router's own answer is judged live, not here.

type Case = { id: string; prompt: string; gate: boolean; kind: string };
const cases = routing.cases as Case[];
const wanted = cases.filter((item) => item.gate);
const plain = cases.filter((item) => !item.gate);
// Plain gateway prompts with if/then clauses or numeric limits: the gate may open on them (the router then says bpmn).
const gatewayCases = plain.filter((item) => /^(en|id)-gateway-/.test(item.id));
const plainOthers = plain.filter((item) => !gatewayCases.includes(item));

describe('routing pre-check on eval/routing.json', () => {
  it('has both kinds of case', () => {
    expect(wanted.length).toBeGreaterThanOrEqual(15);
    expect(plain.length).toBeGreaterThanOrEqual(15);
  });

  it('passes every prompt that needs the router (recall 100% on the shipped set, never below 90%)', () => {
    const missed = wanted.filter((item) => !decisionSignals(item.prompt).hit).map((item) => item.id);
    expect(1 - missed.length / wanted.length, `missed: ${missed.join(', ')}`).toBeGreaterThanOrEqual(0.9);
    expect(missed).toEqual([]);
  });

  it('makes no router call for a plain diagram prompt', () => {
    const called = plainOthers.filter((item) => decisionSignals(item.prompt).hit).map((item) => item.id);
    expect(called).toEqual([]);
  });

  // Measured on the live run (eval/results, w6-r1): with two if/then clauses as a hit, 5 of 7 plain gateway prompts
  // cost a router call for nothing. Three clauses, or numeric limits with a condition, still open the gate: 2 of 7.
  it('opens the gate for at most 2 of the 7 plain gateway prompts, and gate precision stays at 85% or more', () => {
    expect(gatewayCases).toHaveLength(7);
    const opened = gatewayCases.filter((item) => decisionSignals(item.prompt).hit).map((item) => item.id);
    expect(opened.length, opened.join(', ')).toBeLessThanOrEqual(2);
    const hits = cases.filter((item) => decisionSignals(item.prompt).hit);
    const precision = hits.filter((item) => item.gate).length / hits.length;
    expect(precision).toBeGreaterThanOrEqual(0.85);
  });
});
