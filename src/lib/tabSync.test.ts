import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emitStorageChange } from './storage/storageEvents';
import { setStoragePort } from './storagePort';
import { memoryStoragePort } from './testing/memoryStoragePort';
import { watchOtherTabs } from './tabSync';
import {
  WORKSPACE_ACTIVE_KEY,
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  isTabStale,
  deleteDiagram,
  renameDiagram,
  resetPageState,
  scopedKey,
  setActiveDiagramId,
  touchDiagram,
  workspaceEntryKey,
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

describe('watchOtherTabs with the IndexedDB port', () => {
  it('a changed diagram key calls onChange and marks the tab stale', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    emitStorageChange(['bpmn-studio.richGraph.v1']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(isTabStale()).toBe(true);
  });

  it('a batch with two of this diagram\'s keys calls onChange once', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    emitStorageChange(['bpmn-studio.richGraph.v1', 'bpmn-studio.canvasDraft.v1']);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('another diagram\'s key and the sync state do not', () => {
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    emitStorageChange([scopedKey('bpmn-studio.richGraph.v1', 'other'), 'bpmn-studio.sync.v1']);
    expect(onChange).not.toHaveBeenCalled();
    expect(isTabStale()).toBe(false);
  });

  it('the workspace key counts when another diagram became active, not after a touch', () => {
    const other = createDiagram('Other');
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    touchDiagram(other.id);
    emitStorageChange([WORKSPACE_STORAGE_KEY]);
    expect(onChange).not.toHaveBeenCalled();
    setActiveDiagramId(other.id);
    emitStorageChange([WORKSPACE_STORAGE_KEY]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('after unsubscribe nothing fires', () => {
    const onChange = vi.fn();
    watchOtherTabs(onChange)();
    emitStorageChange(['bpmn-studio.richGraph.v1']);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('entry layout', () => {
  let port: ReturnType<typeof memoryStoragePort>;
  beforeEach(() => {
    port = memoryStoragePort();
    setStoragePort(port);
  });
  afterEach(() => setStoragePort(null));

  const watchOn = (id: string) => {
    setActiveDiagramId(id);
    resetPageState(); // a reload
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    return onChange;
  };

  it('X6 fires when the entry of this diagram is removed', () => {
    const x = createDiagram('X');
    const onChange = watchOn(x.id);
    port.remove(workspaceEntryKey(x.id));
    emitStorageChange([workspaceEntryKey(x.id)]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('X7 fires when the active record points to another diagram', () => {
    const x = createDiagram('X');
    const onChange = watchOn(x.id);
    port.set(WORKSPACE_ACTIVE_KEY, JSON.stringify({ version: 1, id: 'default' }));
    emitStorageChange([WORKSPACE_ACTIVE_KEY]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('X8 stays quiet for another diagram entry and for a rewrite of its own entry', () => {
    const x = createDiagram('X');
    const onChange = watchOn(x.id);
    renameDiagram('default', 'D2');
    emitStorageChange([workspaceEntryKey('default')]);
    expect(onChange).not.toHaveBeenCalled();
    touchDiagram(x.id);
    emitStorageChange([workspaceEntryKey(x.id)]);
    expect(onChange).not.toHaveBeenCalled();
  });
});
