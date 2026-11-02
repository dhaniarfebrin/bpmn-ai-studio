import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withMeta, withOverride } from '@/lib/reqdoc/compose';
import { emptyReqdoc } from '@/lib/reqdoc/reqdocRecord';
import { loadReqdoc, saveReqdoc } from '@/lib/reqdoc/reqdocStorage';
import { markTabStale, resetPageState } from '@/lib/workspace';
import { idleAi, useReqdocStore } from './reqdocStore';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useReqdocStore.setState(useReqdocStore.getInitialState());
});
afterEach(() => vi.restoreAllMocks());

describe('reqdocStore', () => {
  it('opens on the stored state of the diagram', () => {
    saveReqdoc(withMeta(emptyReqdoc(), { template: 'srs', lang: 'id' }));
    useReqdocStore.getState().openWorkspace();
    const { open, state } = useReqdocStore.getState();
    expect(open).toBe(true);
    expect(state.meta).toEqual({ template: 'srs', lang: 'id' });
  });

  it('opens on an empty state when nothing is stored, and closes', () => {
    useReqdocStore.getState().openWorkspace();
    expect(useReqdocStore.getState().state).toEqual(emptyReqdoc());
    useReqdocStore.getState().closeWorkspace();
    expect(useReqdocStore.getState().open).toBe(false);
  });

  it('stores a change and keeps it across a reload', () => {
    useReqdocStore.getState().openWorkspace();
    const stored = useReqdocStore.getState().change((s) => withOverride(s, 'rules', 'Mine.', 'h1'));
    expect(stored).toBe(true);
    expect(useReqdocStore.getState().saveFailed).toBe(false);
    expect(loadReqdoc().sections.rules?.override).toEqual({ text: 'Mine.', baseHash: 'h1' });
    useReqdocStore.setState(useReqdocStore.getInitialState());
    useReqdocStore.getState().openWorkspace();
    expect(useReqdocStore.getState().state.sections.rules?.override?.text).toBe('Mine.');
  });

  it('does not write when the change leaves the state as it was', () => {
    useReqdocStore.getState().openWorkspace();
    const set = vi.spyOn(Storage.prototype, 'setItem');
    expect(useReqdocStore.getState().change((s) => s)).toBe(true);
    expect(set).not.toHaveBeenCalled();
  });

  it('reports a refused write and still shows the change', () => {
    useReqdocStore.getState().openWorkspace();
    markTabStale();
    const stored = useReqdocStore.getState().change((s) => withMeta(s, { title: 'Plan' }));
    expect(stored).toBe(false);
    expect(useReqdocStore.getState().saveFailed).toBe(true);
    expect(useReqdocStore.getState().state.meta.title).toBe('Plan');
    expect(loadReqdoc().meta.title).toBeUndefined();
  });

  it('clears the failure flag when the workspace opens again', () => {
    useReqdocStore.setState({ saveFailed: true });
    useReqdocStore.getState().openWorkspace();
    expect(useReqdocStore.getState().saveFailed).toBe(false);
  });

  it('starts every visit with no AI state, and merges patches into it', () => {
    useReqdocStore.getState().setAi({ chars: 5, error: 'x' });
    useReqdocStore.getState().setAi((ai) => ({ chars: ai.chars + 1 }));
    expect(useReqdocStore.getState().ai).toEqual({ ...idleAi(), chars: 6, error: 'x' });
    useReqdocStore.getState().openWorkspace();
    expect(useReqdocStore.getState().ai).toEqual(idleAi());
  });
});
