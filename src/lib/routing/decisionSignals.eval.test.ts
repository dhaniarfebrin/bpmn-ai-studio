import { describe, expect, it } from 'vitest';
import routing from '../../../eval/routing.json';
import { decisionSignals } from './decisionSignals';

// Key-free dry run of the routing pre-check on the shipped prompts (eval/routing.json): recall of the prompts that
// need the router, and no router call for plain diagram prompts. The router's own answer is judged live, not here.

type Case = { id: string; prompt: string; gate: boolean; kind: string };
const cases = routing.cases as Case[];
const wanted = cases.filter((item) => item.gate);
const plain = cases.filter((item) => !item.gate);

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
    const called = plain.filter((item) => decisionSignals(item.prompt).hit).map((item) => item.id);
    expect(called).toEqual([]);
  });
});
