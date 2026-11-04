import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { openForm } from '@/features/forms/useFormsActions';
import { useReqdocStore } from '@/features/reqdoc/reqdocStore';
import { buildFormContext } from '@/lib/forms/formContext';
import { resetPageState } from '@/lib/workspace';
import { loadLocation, saveLocation } from '@/lib/workspaceLocation';
import { useAppStore } from '@/store/useAppStore';
import { useRememberWorkspace } from './useRememberWorkspace';

const graph = getTemplate('leave-request', 'en');
const taskId = buildFormContext(graph).tasks[0].id;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ richGraph: graph, activeFormTaskId: null });
  useFormsStore.setState({ workspaceOpen: false, view: 'edit' });
  useDmnStore.setState({ workspaceOpen: false, count: 0 });
  useReqdocStore.setState({ open: false });
});
afterEach(cleanup);

describe('useRememberWorkspace', () => {
  it('writes the record when forms open on a task, and canvas when they close', () => {
    renderHook(() => useRememberWorkspace());
    expect(loadLocation()).toEqual({ workspace: 'canvas' });
    act(() => openForm(taskId));
    expect(loadLocation()).toEqual({ workspace: 'forms', taskId, view: 'edit' });
    act(() => useFormsStore.getState().closeWorkspace());
    expect(loadLocation()).toEqual({ workspace: 'canvas' });
  });

  it('restores a saved forms record on mount and does not wipe it', () => {
    saveLocation({ workspace: 'forms', taskId, view: 'preview' });
    renderHook(() => useRememberWorkspace());
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
    expect(useFormsStore.getState().view).toBe('preview');
    expect(useAppStore.getState().activeFormTaskId).toBe(taskId);
    expect(loadLocation()).toEqual({ workspace: 'forms', taskId, view: 'preview' });
  });

  it('restores the requirements document', () => {
    saveLocation({ workspace: 'doc' });
    renderHook(() => useRememberWorkspace());
    expect(useReqdocStore.getState().open).toBe(true);
  });

  it('stays on the canvas for an unknown task, no graph or no decisions', () => {
    saveLocation({ workspace: 'forms', taskId: 'gone' });
    renderHook(() => useRememberWorkspace()).unmount();
    expect(useFormsStore.getState().workspaceOpen).toBe(false);

    useAppStore.setState({ richGraph: null });
    saveLocation({ workspace: 'forms', taskId });
    renderHook(() => useRememberWorkspace()).unmount();
    expect(useFormsStore.getState().workspaceOpen).toBe(false);

    saveLocation({ workspace: 'decisions' });
    renderHook(() => useRememberWorkspace()).unmount();
    expect(useDmnStore.getState().workspaceOpen).toBe(false);
    expect(loadLocation()).toEqual({ workspace: 'canvas' });
  });
});
