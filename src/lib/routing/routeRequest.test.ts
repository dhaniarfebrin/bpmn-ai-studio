import { describe, expect, it } from 'vitest';
import { parseRoute, ROUTE_FALLBACK, shouldRoute, type RouteGateInput } from './routeRequest';

const base: RouteGateInput = {
  prompt: 'add a task called Notify customer',
  workspaceOpen: false,
  selectionHasBrt: false,
  hasDecisions: false,
  questionShaped: false,
};

describe('shouldRoute (the gate)', () => {
  it('makes no router call for a plain diagram prompt', () => {
    expect(shouldRoute(base)).toBe(false);
    expect(shouldRoute({ ...base, questionShaped: true })).toBe(false);
    expect(shouldRoute({ ...base, hasDecisions: true })).toBe(false);
  });

  it.each<[string, Partial<RouteGateInput>]>([
    ['a signal in the prompt', { prompt: 'buat tabel keputusan diskon' }],
    ['the Decisions workspace open', { workspaceOpen: true }],
    ['a Business Rule Task selected', { selectionHasBrt: true }],
    ['a question when the diagram has decisions', { hasDecisions: true, questionShaped: true }],
  ])('routes on %s', (_name, over) => {
    expect(shouldRoute({ ...base, ...over })).toBe(true);
  });
});

describe('parseRoute', () => {
  it('reads intent, kind and the decisions', () => {
    expect(
      parseRoute({ intent: 'modify', kind: 'both', decisions: [{ name: ' Discount ', brtId: 'task_1' }, { name: 'Limit' }] }),
    ).toEqual({
      intent: 'modify',
      kind: 'both',
      decisions: [{ name: 'Discount', brtId: 'task_1' }, { name: 'Limit' }],
    });
  });

  it('defaults to a diagram edit when a field is missing or unknown', () => {
    expect(parseRoute({})).toEqual({ intent: 'modify', kind: 'bpmn', decisions: [] });
    expect(parseRoute({ intent: 'weird', kind: 'weird' })).toEqual({ intent: 'modify', kind: 'bpmn', decisions: [] });
    expect(parseRoute({ intent: 'talk' })).toEqual({ intent: 'talk', kind: 'bpmn', decisions: [] });
  });

  it('is the fallback for anything that is not an object', () => {
    for (const value of [null, undefined, 'text', 4, ['talk']]) expect(parseRoute(value)).toBe(ROUTE_FALLBACK);
  });

  it('keeps at most 3 named decisions and drops entries without a name', () => {
    const route = parseRoute({
      kind: 'dmn',
      decisions: [{ name: 'A' }, { name: '' }, { brtId: 'x' }, 'B', { name: 'C' }, { name: 'D' }, { name: 'E' }],
    });
    expect(route.decisions.map((item) => item.name)).toEqual(['A', 'C', 'D']);
  });
});
