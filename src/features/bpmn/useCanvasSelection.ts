import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useBpmnModeler } from './BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';

/** One selected canvas item. `name` is what the user sees on it ('' when it has none). */
export type CanvasSelected = { id: string; type: string; name: string };

type Bus = {
  on: (event: string, cb: () => void) => void;
  off: (event: string, cb: () => void) => void;
};
type Shape = {
  id: string;
  type: string;
  parent?: unknown;
  labelTarget?: Shape;
  businessObject?: { name?: unknown; text?: unknown };
};
type Registry = { get: (id: string) => Shape | undefined };
type Selection = {
  get: () => Shape[];
  select: (elements: Shape | Shape[] | null) => void;
  deselect: (element: Shape) => void;
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A label is part of the item it names; the diagram's root is not an item. Order is the order of selection. */
function toSelected(shapes: Shape[]): CanvasSelected[] {
  const seen = new Set<string>();
  const items: CanvasSelected[] = [];
  for (const shape of shapes) {
    const target = shape.labelTarget ?? shape;
    if (!target.parent || seen.has(target.id)) continue;
    seen.add(target.id);
    const bo = target.businessObject;
    items.push({ id: target.id, type: target.type, name: textOf(bo?.name) || textOf(bo?.text) });
  }
  return items;
}

/**
 * The items selected on the canvas, in selection order. Rebinds when the modeler is replaced: a target change
 * imports the graph again, so the graph in the store is the signal. The array keeps its identity while the
 * selection (ids, types, names) stays the same.
 */
export function useCanvasSelectionList(): CanvasSelected[] {
  const { getModeler, canvasReady } = useBpmnModeler();
  const graph = useAppStore((s) => s.richGraph);
  const subscribe = useCallback(
    (notify: () => void) => {
      const modeler = getModeler();
      if (!modeler) return () => {};
      let bus: Bus;
      try {
        bus = modeler.get<Bus>('eventBus');
      } catch {
        return () => {};
      }
      // `elements.changed` follows a rename on the canvas, so a chip never shows a stale name.
      const events = ['selection.changed', 'import.done', 'elements.changed'];
      for (const event of events) bus.on(event, notify);
      return () => {
        for (const event of events) bus.off(event, notify);
      };
    },
    // `canvasReady` and `graph` mark a possibly new modeler: they are not read, they only force a rebind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getModeler, canvasReady, graph]
  );
  const read = (): string => {
    try {
      const modeler = getModeler();
      return modeler ? JSON.stringify(toSelected(modeler.get<Selection>('selection').get())) : '[]';
    } catch {
      return '[]';
    }
  };
  const snapshot = useSyncExternalStore(subscribe, read);
  return useMemo(() => JSON.parse(snapshot) as CanvasSelected[], [snapshot]);
}

export type SelectionActions = {
  deselect: (id: string) => void;
  clear: () => void;
  select: (ids: string[]) => void;
};

/** Changes the canvas selection; each does nothing when there is no canvas or the id is not on it. */
export function useSelectionActions(): SelectionActions {
  const { getModeler } = useBpmnModeler();
  return useMemo(() => {
    const parts = () => {
      const modeler = getModeler();
      return modeler
        ? { registry: modeler.get<Registry>('elementRegistry'), selection: modeler.get<Selection>('selection') }
        : null;
    };
    return {
      deselect: (id: string) => {
        const p = parts();
        const shape = p?.registry.get(id);
        if (p && shape) p.selection.deselect(shape);
      },
      clear: () => parts()?.selection.select(null),
      select: (ids: string[]) => {
        const p = parts();
        if (!p) return;
        const shapes = ids.map((id) => p.registry.get(id)).filter((shape): shape is Shape => !!shape);
        p.selection.select(shapes.length > 0 ? shapes : null);
      },
    };
  }, [getModeler]);
}
