import { describe, expect, it } from 'vitest';
import { stickyApplies, strongDiagramEdit } from './stickyRoute';

describe('stickyApplies', () => {
  it.each([
    '"Collect Documents" and "Extend Probation"',
    'Collect Documents, Extend Probation',
    'yes',
    'both',
    'lanjut',
    'the first one',
    'high',
    'ya, dua-duanya',
    'Step 1 and Step 2',
  ])('a short answer continues the turn: %s', (prompt) => {
    expect(stickyApplies(prompt)).toBe(true);
  });

  it.each([
    'add a task called Notify customer',
    'tambahkan task Kirim email',
    'delete the gateway after Review',
    'rename the lane to Facilities',
    'connect the task Review to Archive',
  ])('a clear diagram edit does not: %s', (prompt) => {
    expect(strongDiagramEdit(prompt)).toBe(true);
    expect(stickyApplies(prompt)).toBe(false);
  });

  it('a long message does not', () => {
    expect(stickyApplies('please make sure that the whole process now also covers the cases we discussed on Monday with the team')).toBe(false);
    expect(stickyApplies('x'.repeat(121))).toBe(false);
  });

  it('an empty message does not', () => {
    expect(stickyApplies('   ')).toBe(false);
  });
});
