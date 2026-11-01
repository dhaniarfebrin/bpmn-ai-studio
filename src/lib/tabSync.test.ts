import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchOtherTabs } from './tabSync';
import {
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  deleteDiagram,
  renameDiagram,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
  touchDiagram,
} from './workspace';

const fire = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

let stop: () => void = () => {};
afterEach(() => stop());
beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

describe('watchOtherTabs', () => {
  it('fires for the active diagram keys and for a cleared storage', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    fire('bpmn-studio.richGraph.v1');
    fire('bpmn-studio.canvasDraft.v1');
    fire(null);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('ignores unrelated keys and other diagrams', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    fire('bpmn-studio.diagnostics.v1');
    fire(scopedKey('bpmn-studio.richGraph.v1', 'other'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('fires for the DMN keys of this diagram, not of another', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    fire(scopedKey('bpmn-studio.dmn.v1', 'other'));
    fire(scopedKey('bpmn-studio.dmnSnapshots.v1', 'other'));
    expect(onChange).not.toHaveBeenCalled();
    fire('bpmn-studio.dmn.v1');
    fire('bpmn-studio.dmnSnapshots.v1');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('marks the tab stale and stops DMN writes when another tab changes the DMN record', async () => {
    const { isTabStale } = await import('./workspace');
    const { loadDmn, saveDmn } = await import('./dmn/dmnStorage');
    expect(saveDmn('<definitions/>', 'c7')).toBe(true);
    stop = watchOtherTabs(() => {});
    fire('bpmn-studio.dmn.v1');
    expect(isTabStale()).toBe(true);
    expect(saveDmn('<definitions id="b"/>', 'c8')).toBe(false);
    expect(loadDmn()?.target).toBe('c7');
  });

  it('unsubscribes', () => {
    const onChange = vi.fn();
    watchOtherTabs(onChange)();
    fire('bpmn-studio.richGraph.v1');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses the diagram active when the watcher started', () => {
    const entry = createDiagram('Two');
    setActiveDiagramId(entry.id);
    resetPageState(); // a reload
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    fire('bpmn-studio.richGraph.v1');
    expect(onChange).not.toHaveBeenCalled();
    fire(scopedKey('bpmn-studio.richGraph.v1', entry.id));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('workspace key fires only on delete or active switch', () => {
    const other = createDiagram('Other');
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);

    touchDiagram(other.id);
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).not.toHaveBeenCalled();

    renameDiagram(other.id, 'Other 2');
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).not.toHaveBeenCalled();

    setActiveDiagramId(other.id);
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).toHaveBeenCalledTimes(1);

  });

  it('workspace key stays quiet after this tab renames its own diagram and another entry changes', () => {
    const other = createDiagram('Other');
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    renameDiagram('default', 'Mine, renamed');
    touchDiagram(other.id);
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('malformed workspace JSON does not throw; it reads as the default diagram, so only a non-default tab fires', () => {
    const entry = createDiagram('Two');
    setActiveDiagramId(entry.id);
    resetPageState(); // a reload
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    localStorage.setItem(WORKSPACE_STORAGE_KEY, '{not json');
    expect(() => fire(WORKSPACE_STORAGE_KEY)).not.toThrow();
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
    resetPageState(); // a reload now reads the corrupt index as the default diagram
    const onDefault = vi.fn();
    stop = watchOtherTabs(onDefault);
    expect(() => fire(WORKSPACE_STORAGE_KEY)).not.toThrow();
    expect(onDefault).not.toHaveBeenCalled();
  });

  it('workspace key fires when this diagram was deleted', () => {
    const entry = createDiagram('Two');
    setActiveDiagramId(entry.id);
    resetPageState(); // a reload
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    deleteDiagram(entry.id);
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
