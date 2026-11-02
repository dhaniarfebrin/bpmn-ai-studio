import { describe, expect, it } from 'vitest';
import { routeOfOutcome } from './routeOfOutcome';
import type { ModelOutcome } from './types';

describe('routeOfOutcome', () => {
  it('is "form" for every form outcome and "dmn" for a decisions change', () => {
    expect(routeOfOutcome({ kind: 'forms-blocked', text: 'x' })).toBe('form');
    expect(routeOfOutcome({ kind: 'forms-generate', taskIds: ['a'], request: 'r' })).toBe('form');
    expect(routeOfOutcome({ kind: 'forms-change', targets: [] } as unknown as ModelOutcome)).toBe('form');
    expect(routeOfOutcome({ kind: 'decisions' } as unknown as ModelOutcome)).toBe('dmn');
  });

  it('follows the mark on an answer or a question, and is nothing without one', () => {
    expect(routeOfOutcome({ kind: 'answer', text: 'a', route: 'form' })).toBe('form');
    expect(routeOfOutcome({ kind: 'clarify', question: 'q', options: [], route: 'dmn' })).toBe('dmn');
    expect(routeOfOutcome({ kind: 'answer', text: 'a' })).toBeUndefined();
    expect(routeOfOutcome({ kind: 'cancelled' })).toBeUndefined();
  });
});
