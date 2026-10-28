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
});
