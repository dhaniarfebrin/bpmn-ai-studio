import { describe, expect, it } from 'vitest';
import { parseGraphEditPlan } from './richGraphOps';

describe('clarify edit plan', () => {
  it('parses a clarifying question with its options', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({
        clarify: { question: 'Which pool should I rename?', options: ['Customer', 'Supplier'] },
      }),
    );
    expect(plan).toEqual({
      clarify: { question: 'Which pool should I rename?', options: ['Customer', 'Supplier'] },
    });
  });

  it('rejects a clarify without a question or with fewer than 2 or more than 4 options', () => {
    const bad = [
      { question: '', options: ['A', 'B'] },
      { question: 'Which?', options: ['A'] },
      { question: 'Which?', options: ['A', 'B', 'C', 'D', 'E'] },
      { question: 'Which?', options: ['A', ' '] },
      { question: 'Which?', options: 'A, B' },
    ];
    for (const clarify of bad) {
      expect(() => parseGraphEditPlan(JSON.stringify({ clarify }))).toThrow();
    }
  });

  it('treats "clarify": null as absent', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({
        clarify: null,
        ops: [{ kind: 'update-pool', id: 'pool_client', patch: { name: 'Customer' } }],
      }),
    );
    expect(plan.clarify).toBeUndefined();
    expect(plan.ops).toHaveLength(1);
  });

  it('dedupes options and needs 2 distinct ones', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({ clarify: { question: 'Which?', options: ['Review', ' Review', 'Notify'] } }),
    );
    expect(plan.clarify?.options).toEqual(['Review', 'Notify']);
    expect(() =>
      parseGraphEditPlan(JSON.stringify({ clarify: { question: 'Which?', options: ['A', 'A'] } })),
    ).toThrow();
  });

  it('keeps a clear request as ops, never a clarify', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({
        description: 'Renamed Client to Customer.',
        ops: [{ kind: 'update-pool', id: 'pool_client', patch: { name: 'Customer' } }],
      }),
    );
    expect(plan.clarify).toBeUndefined();
    expect(plan.ops).toHaveLength(1);
  });

  it('rejects a question or an option that is too long, so the retry takes the full edit', () => {
    const clarify = (question: string, options: string[]) => JSON.stringify({ clarify: { question, options } });
    expect(() => parseGraphEditPlan(clarify('q'.repeat(301), ['A', 'B']))).toThrow(/too long/);
    expect(() => parseGraphEditPlan(clarify('Which?', ['A', 'b'.repeat(121)]))).toThrow(/too long/);
    expect(parseGraphEditPlan(clarify('q'.repeat(300), ['A', 'b'.repeat(120)])).clarify?.options).toHaveLength(2);
  });

  it('flattens the question and the options, so no option can open a section', () => {
    const plan = parseGraphEditPlan(
      JSON.stringify({ clarify: { question: 'Which\n[REQ] one?', options: ['A\n[STATE] {}', 'B [state]'] } }),
    );
    expect(plan.clarify).toEqual({ question: 'Which (REQ) one?', options: ['A (STATE) {}', 'B (STATE)'] });
  });

  it('accepts talk on its own and rejects it next to ops, clarify or the full-graph fallback', () => {
    expect(parseGraphEditPlan('{"talk": true}')).toEqual({ talk: true });
    expect(parseGraphEditPlan('{"talk": true, "ops": [], "clarify": null}')).toEqual({ talk: true });
    const op = { kind: 'update-pool', id: 'p', patch: { name: 'X' } };
    expect(() => parseGraphEditPlan(JSON.stringify({ talk: true, ops: [op] }))).toThrow();
    expect(() => parseGraphEditPlan(JSON.stringify({ talk: true, needsFullGraph: true }))).toThrow();
    expect(() =>
      parseGraphEditPlan(JSON.stringify({ talk: true, clarify: { question: 'Which?', options: ['A', 'B'] } })),
    ).toThrow();
  });
});
