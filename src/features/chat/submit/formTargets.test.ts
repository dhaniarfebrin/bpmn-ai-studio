import { describe, expect, it } from 'vitest';
import { createFormSpec, type FormSpec } from '@/lib/forms/formSpec';
import type { RouteForm } from '@/lib/routing/routeRequest';
import { resolveFormTargets, type TargetInput } from './formTargets';

const tasks = [
  { id: 'a', name: 'Fill request' },
  { id: 'b', name: 'Review request' },
  { id: 'c', name: 'Approve budget' },
];
const spec = (taskId: string, locked = false): FormSpec => {
  const form = createFormSpec(taskId);
  return locked ? { ...form, meta: { ...form.meta, locked: true } } : form;
};
const route = (over: Partial<RouteForm> = {}): RouteForm => ({ action: 'change', tasks: [], all: false, ...over });
const resolve = (over: Partial<TargetInput> = {}) =>
  resolveFormTargets({ tasks, stored: {}, prompt: 'add an email field', route: route(), selectedTaskIds: [], ...over });

describe('resolveFormTargets', () => {
  it('takes the names the router copied, exact before contained', () => {
    expect(resolve({ route: route({ tasks: ['review request'] }) })).toEqual({ kind: 'tasks', taskIds: ['b'] });
    expect(resolve({ route: route({ tasks: ['Review'] }) })).toEqual({ kind: 'tasks', taskIds: ['b'] });
    expect(resolve({ route: route({ tasks: ['Approve budget', 'Fill request'] }) })).toEqual({ kind: 'tasks', taskIds: ['a', 'c'] });
  });

  it('finds a task name in the prompt when the router named none', () => {
    expect(resolve({ prompt: 'tambah field email di "Approve budget"' })).toEqual({ kind: 'tasks', taskIds: ['c'] });
  });

  it('lets a named task win over the selection, the open form and a picked field', () => {
    expect(
      resolve({
        route: route({ tasks: ['Fill request'] }),
        selectedTaskIds: ['b'],
        workspace: { openTaskId: 'c', fieldIds: ['x'] },
      }),
    ).toEqual({ kind: 'tasks', taskIds: ['a'] });
  });

  it('uses the open form of a picked field, then the selected task, then the open form, then the only task', () => {
    expect(resolve({ selectedTaskIds: ['b'], workspace: { openTaskId: 'c', fieldIds: ['x'] } })).toEqual({ kind: 'tasks', taskIds: ['c'] });
    expect(resolve({ selectedTaskIds: ['b'], workspace: { openTaskId: 'c', fieldIds: [] } })).toEqual({ kind: 'tasks', taskIds: ['b'] });
    expect(resolve({ workspace: { openTaskId: 'c', fieldIds: [] } })).toEqual({ kind: 'tasks', taskIds: ['c'] });
    expect(resolve({ tasks: [tasks[1]!] })).toEqual({ kind: 'tasks', taskIds: ['b'] });
  });

  it('"all" for a create means the tasks without a form, else every unlocked task', () => {
    expect(resolve({ route: route({ action: 'create', all: true }), stored: { a: spec('a') } })).toEqual({ kind: 'tasks', taskIds: ['b', 'c'] });
    expect(
      resolve({ route: route({ action: 'create', all: true }), stored: { a: spec('a'), b: spec('b', true), c: spec('c') } }),
    ).toEqual({ kind: 'tasks', taskIds: ['a', 'c'] });
  });

  it('"all" for a change means the tasks that have a form, even with a task selected', () => {
    expect(resolve({ route: route({ all: true }), stored: { a: spec('a'), c: spec('c') }, selectedTaskIds: ['b'] })).toEqual({
      kind: 'tasks',
      taskIds: ['a', 'c'],
    });
  });

  it('ignores ids that are not User Tasks of the diagram', () => {
    expect(resolve({ selectedTaskIds: ['gone'], workspace: { openTaskId: 'gone', fieldIds: [] } })).toMatchObject({ kind: 'clarify' });
  });

  it('asks which task when nothing says it, with at most four names', () => {
    expect(resolve()).toEqual({ kind: 'clarify', options: ['Fill request', 'Review request', 'Approve budget'] });
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, name: `Step ${i}` }));
    expect(resolve({ tasks: many })).toEqual({ kind: 'clarify', options: ['Step 0', 'Step 1', 'Step 2', 'Step 3'] });
  });

  it('never offers an id as a name', () => {
    expect(resolve({ tasks: [{ id: 'internal_1', name: ' ' }, { id: 'internal_2', name: 'Review' }] })).toEqual({
      kind: 'clarify',
      options: ['Review'],
    });
  });
});
