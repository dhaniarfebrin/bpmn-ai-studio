import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { useCanvasSelectionList, useSelectionActions } from './useCanvasSelection';

type Shape = { id: string; type: string; parent?: unknown; labelTarget?: Shape; businessObject?: Record<string, unknown> };

const root: Shape = { id: 'Process_1', type: 'bpmn:Process' };
const shape = (id: string, type: string, bo: Record<string, unknown> = {}): Shape => ({ id, type, parent: root, businessObject: bo });

function fakeModeler() {
  const handlers = new Map<string, Set<() => void>>();
  const shapes = new Map<string, Shape>();
  let selected: Shape[] = [];
  const bus = {
    on: (event: string, cb: () => void) => handlers.set(event, (handlers.get(event) ?? new Set()).add(cb)),
    off: (event: string, cb: () => void) => handlers.get(event)?.delete(cb),
  };
  const fire = (event: string) => handlers.get(event)?.forEach((cb) => cb());
  const selection = {
    get: () => selected,
    select: vi.fn((els: Shape | Shape[] | null) => {
      selected = els === null ? [] : Array.isArray(els) ? els : [els];
      fire('selection.changed');
    }),
    deselect: vi.fn((el: Shape) => {
      selected = selected.filter((s) => s !== el);
      fire('selection.changed');
    }),
  };
  const registry = { get: (id: string) => shapes.get(id) };
  const modeler = { get: (name: string) => ({ eventBus: bus, selection, elementRegistry: registry })[name as 'selection'] };
  return {
    modeler,
    selection,
    fire,
    add: (s: Shape) => shapes.set(s.id, s),
    set: (next: Shape[]) => {
      selected = next;
    },
    listeners: (event: string) => handlers.get(event)?.size ?? 0,
  };
}

let current: ReturnType<typeof fakeModeler>;
let ready = true;
const getModeler = () => current.modeler;
vi.mock('./BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ getModeler, canvasReady: ready }),
}));

afterEach(cleanup);

beforeEach(() => {
  current = fakeModeler();
  ready = true;
  useAppStore.setState({ richGraph: null });
});

describe('useCanvasSelectionList', () => {
  it('lists the selected items in selection order, with their names', () => {
    const a = shape('b', 'bpmn:Task', { name: 'Second' });
    const b = shape('a', 'bpmn:Task', { name: 'First' });
    current.set([a, b]);
    const { result } = renderHook(() => useCanvasSelectionList());
    expect(result.current).toEqual([
      { id: 'b', type: 'bpmn:Task', name: 'Second' },
      { id: 'a', type: 'bpmn:Task', name: 'First' },
    ]);
  });

  it('maps a label to the item it names, ignores the root and dedupes', () => {
    const task = shape('t', 'bpmn:Task', { name: 'Review' });
    const label: Shape = { id: 't_label', type: 'label', parent: root, labelTarget: task, businessObject: task.businessObject };
    current.set([root, label, task, shape('n', 'bpmn:TextAnnotation', { text: 'Note text' })]);
    const { result } = renderHook(() => useCanvasSelectionList());
    expect(result.current).toEqual([
      { id: 't', type: 'bpmn:Task', name: 'Review' },
      { id: 'n', type: 'bpmn:TextAnnotation', name: 'Note text' },
    ]);
  });

  it('has an empty name for an item without one', () => {
    current.set([shape('g', 'bpmn:ExclusiveGateway')]);
    const { result } = renderHook(() => useCanvasSelectionList());
    expect(result.current).toEqual([{ id: 'g', type: 'bpmn:ExclusiveGateway', name: '' }]);
  });

  it('re-reads on selection.changed and import.done, and keeps the array while nothing changed', () => {
    const task = shape('t', 'bpmn:Task', { name: 'A' });
    const { result } = renderHook(() => useCanvasSelectionList());
    expect(result.current).toEqual([]);
    const empty = result.current;
    act(() => current.fire('selection.changed'));
    expect(result.current).toBe(empty);
    current.set([task]);
    act(() => current.fire('selection.changed'));
    expect(result.current).toHaveLength(1);
    const one = result.current;
    act(() => current.fire('elements.changed'));
    expect(result.current).toBe(one);
    current.set([]);
    act(() => current.fire('import.done'));
    expect(result.current).toEqual([]);
  });

  it('follows a rename on the canvas', () => {
    const task = shape('t', 'bpmn:Task', { name: 'Old' });
    current.set([task]);
    const { result } = renderHook(() => useCanvasSelectionList());
    task.businessObject!.name = 'New';
    act(() => current.fire('elements.changed'));
    expect(result.current[0].name).toBe('New');
  });

  it('rebinds when the modeler is replaced', () => {
    const first = current;
    const { result, rerender } = renderHook(() => useCanvasSelectionList());
    expect(first.listeners('selection.changed')).toBe(1);
    current = fakeModeler();
    current.set([shape('x', 'bpmn:Task', { name: 'X' })]);
    act(() => useAppStore.setState({ richGraph: { version: 1 } as never }));
    rerender();
    expect(first.listeners('selection.changed')).toBe(0);
    expect(current.listeners('selection.changed')).toBe(1);
    expect(result.current).toEqual([{ id: 'x', type: 'bpmn:Task', name: 'X' }]);
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useCanvasSelectionList());
    unmount();
    expect(current.listeners('selection.changed')).toBe(0);
    expect(current.listeners('import.done')).toBe(0);
  });
});

describe('useSelectionActions', () => {
  it('deselects one item on the canvas, and the list follows', () => {
    const a = shape('a', 'bpmn:Task', { name: 'A' });
    const b = shape('b', 'bpmn:Task', { name: 'B' });
    current.add(a);
    current.add(b);
    current.set([a, b]);
    const { result } = renderHook(() => ({ list: useCanvasSelectionList(), actions: useSelectionActions() }));
    act(() => result.current.actions.deselect('a'));
    expect(current.selection.deselect).toHaveBeenCalledWith(a);
    expect(result.current.list.map((i) => i.id)).toEqual(['b']);
  });

  it('clears, and selects the ids it finds', () => {
    const a = shape('a', 'bpmn:Task');
    current.add(a);
    const { result } = renderHook(() => ({ list: useCanvasSelectionList(), actions: useSelectionActions() }));
    act(() => result.current.actions.select(['a', 'missing']));
    expect(result.current.list.map((i) => i.id)).toEqual(['a']);
    act(() => result.current.actions.clear());
    expect(result.current.list).toEqual([]);
    act(() => result.current.actions.deselect('missing'));
    expect(current.selection.deselect).not.toHaveBeenCalled();
  });
});
