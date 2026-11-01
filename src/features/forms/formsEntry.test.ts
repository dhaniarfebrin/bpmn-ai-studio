import { afterEach, describe, expect, it } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import { openFormsWorkspace, pickFormTask } from './formsEntry';
import { useFormsStore } from './formsStore';
import type { TaskRow } from './taskRows';

const row = (id: string, status: TaskRow['status'] = 'none'): TaskRow => ({
  id,
  name: id,
  index: 1,
  status,
  fieldCount: status === 'none' ? 0 : 3,
});

const rows = [row('a'), row('b', 'ai'), row('c', 'edited')];

afterEach(() => {
  useAppStore.setState({ activeFormTaskId: null });
  useFormsStore.setState({ workspaceOpen: false, review: null });
});

describe('pickFormTask', () => {
  it('takes the first selected User Task', () => {
    expect(pickFormTask(rows, ['gateway', 'c', 'a'], 'b', ['a'])).toBe('c');
  });

  it('skips a selection that holds no User Task', () => {
    expect(pickFormTask(rows, ['gateway'], null, null)).toBe('b');
  });

  it('takes the task under review when nothing is selected', () => {
    expect(pickFormTask(rows, [], 'c', ['a', 'b'])).toBe('a');
  });

  it('takes the last opened task next', () => {
    expect(pickFormTask(rows, [], 'c', null)).toBe('c');
  });

  it('ignores a review or last opened task that is gone', () => {
    expect(pickFormTask(rows, [], 'gone', ['gone'])).toBe('b');
  });

  it('takes the first task with a form, then the first task', () => {
    expect(pickFormTask(rows, [], null, null)).toBe('b');
    expect(pickFormTask([row('a'), row('b')], [], null, null)).toBe('a');
  });

  it('gives null without a User Task', () => {
    expect(pickFormTask([], ['a'], 'a', ['a'])).toBeNull();
  });
});

describe('openFormsWorkspace', () => {
  const modelerOf = (ids: string[]) =>
    ({ get: () => ({ get: () => ids.map((id) => ({ id })) }) }) as unknown as BpmnModeler;

  it('opens the selected task at click time', () => {
    openFormsWorkspace(rows, () => modelerOf(['c']));
    expect(useAppStore.getState().activeFormTaskId).toBe('c');
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
  });

  it('works without a modeler', () => {
    openFormsWorkspace(rows, () => null);
    expect(useAppStore.getState().activeFormTaskId).toBe('b');
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
  });

  it('does nothing without a User Task', () => {
    openFormsWorkspace([], () => null);
    expect(useFormsStore.getState().workspaceOpen).toBe(false);
  });
});
