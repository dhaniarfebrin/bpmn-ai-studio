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
    expect(shouldRoute({ ...base, formWorkspaceOpen: false, formFieldsSelected: false, formSignal: false })).toBe(false);
  });

  it.each<[string, Partial<RouteGateInput>]>([
    ['a signal in the prompt', { prompt: 'buat tabel keputusan diskon' }],
    ['the Decisions workspace open', { workspaceOpen: true }],
    ['a Business Rule Task selected', { selectionHasBrt: true }],
    ['a question when the diagram has decisions', { hasDecisions: true, questionShaped: true }],
    ['the form workspace open', { formWorkspaceOpen: true }],
    ['fields selected in the form workspace', { formFieldsSelected: true }],
    ['a form signal in the prompt', { formSignal: true }],
    ['a short follow-up after a form turn', { prompt: '"Collect Documents" and "Extend Probation"', sticky: 'form' }],
    ['a short follow-up after a decisions turn', { prompt: 'high', sticky: 'dmn' }],
  ])('routes on %s', (_name, over) => {
    expect(shouldRoute({ ...base, ...over })).toBe(true);
  });
});

describe('shouldRoute with a sticky route', () => {
  it('stays shut without the previous turn', () => {
    expect(shouldRoute({ ...base, prompt: 'yes' })).toBe(false);
  });

  it('stays shut when the follow-up is a clear diagram edit or a long message', () => {
    expect(shouldRoute({ ...base, prompt: 'add a task called Notify customer', sticky: 'form' })).toBe(false);
    expect(shouldRoute({ ...base, prompt: 'word '.repeat(20), sticky: 'dmn' })).toBe(false);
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

  it('reads kind form with its action, tasks and all', () => {
    expect(
      parseRoute({
        intent: 'modify',
        kind: 'form',
        form: { action: 'create', tasks: [' Submit leave ', '', 4, 'Review'], all: true },
      }),
    ).toEqual({
      intent: 'modify',
      kind: 'form',
      decisions: [],
      form: { action: 'create', tasks: ['Submit leave', 'Review'], all: true },
    });
  });

  it('defaults a form request to change, no tasks, not all', () => {
    expect(parseRoute({ kind: 'form' })).toEqual({
      intent: 'modify',
      kind: 'form',
      decisions: [],
      form: { action: 'change', tasks: [], all: false },
    });
    expect(parseRoute({ kind: 'form', form: { action: 'weird', tasks: 'x', all: 'yes' } }).form).toEqual({
      action: 'change',
      tasks: [],
      all: false,
    });
    expect(parseRoute({ kind: 'form', form: ['create'] }).form?.action).toBe('change');
  });

  it('keeps at most 5 task names of 120 characters', () => {
    const form = parseRoute({
      kind: 'form',
      form: { tasks: ['a', 'b', 'c', 'd', 'e', 'f', 'g'.repeat(200)] },
    }).form;
    expect(form?.tasks).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(parseRoute({ kind: 'form', form: { tasks: ['g'.repeat(200)] } }).form?.tasks[0]).toHaveLength(120);
  });

  it('ignores a form object unless the kind is form', () => {
    expect(parseRoute({ kind: 'dmn', form: { action: 'create', tasks: ['A'] } })).toEqual({
      intent: 'modify',
      kind: 'dmn',
      decisions: [],
    });
    expect(parseRoute({ form: { action: 'create' } }).form).toBeUndefined();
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
