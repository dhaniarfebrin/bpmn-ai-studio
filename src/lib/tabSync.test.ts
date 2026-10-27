import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchOtherTabs } from './tabSync';
import {
  WORKSPACE_STORAGE_KEY,
  createDiagram,
  deleteDiagram,
  renameDiagram,
  scopedKey,
  setActiveDiagramId,
  touchDiagram,
} from './workspace';

const fire = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

let stop: () => void = () => {};
afterEach(() => stop());
beforeEach(() => localStorage.clear());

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

  it('unsubscribes', () => {
    const onChange = vi.fn();
    watchOtherTabs(onChange)();
    fire('bpmn-studio.richGraph.v1');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses the diagram active when the watcher started', () => {
    const entry = createDiagram('Two');
    setActiveDiagramId(entry.id);
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    fire('bpmn-studio.richGraph.v1');
    expect(onChange).not.toHaveBeenCalled();
    fire(scopedKey('bpmn-studio.richGraph.v1', entry.id));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('workspace key fires only on delete, rename or active switch', () => {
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

    setActiveDiagramId('default');
    renameDiagram('default', 'Renamed');
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('workspace key fires when this diagram was deleted', () => {
    const entry = createDiagram('Two');
    setActiveDiagramId(entry.id);
    const onChange = vi.fn();
    stop = watchOtherTabs(onChange);
    deleteDiagram(entry.id);
    fire(WORKSPACE_STORAGE_KEY);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
