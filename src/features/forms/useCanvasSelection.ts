import { useCallback, useSyncExternalStore } from 'react';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';

export interface CanvasSelection {
  id: string;
  type: string;
}

type Bus = {
  on: (event: string, cb: () => void) => void;
  off: (event: string, cb: () => void) => void;
};
type Registry = { get: (id: string) => unknown };
type Selection = { get: () => { id: string; type: string }[]; select: (el: unknown) => void };

/**
 * The element selected on the diagram (the first, when several are). Rebinds when the modeler is replaced: a
 * target change imports the graph again, so the graph in the store is the signal. A minimal stand-in for the shared
 * selection hook of the v2 work; unify the two when that lands.
 */
export function useCanvasSelection(): CanvasSelection | null {
  const { getModeler, canvasReady } = useBpmnModeler();
  const graph = useAppStore((s) => s.richGraph);
  const subscribe = useCallback(
    (notify: () => void) => {
      const modeler = getModeler();
      if (!modeler) return () => {};
      const bus = modeler.get<Bus>('eventBus');
      bus.on('selection.changed', notify);
      bus.on('import.done', notify);
      return () => {
        bus.off('selection.changed', notify);
        bus.off('import.done', notify);
      };
    },
    // `canvasReady` and `graph` mark a possibly new modeler: they are not read, they only force a rebind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getModeler, canvasReady, graph]
  );
  const read = (): string => {
    try {
      const el = getModeler()?.get<Selection>('selection').get()[0];
      return el ? `${el.id}\n${el.type}` : '';
    } catch {
      return '';
    }
  };
  const snapshot = useSyncExternalStore(subscribe, read);
  if (!snapshot) return null;
  const [id, type] = snapshot.split('\n');
  return { id, type };
}

/** Selects a task on the diagram so the Properties card follows it. */
export function useSelectTask(): (taskId: string) => void {
  const { getModeler } = useBpmnModeler();
  return useCallback(
    (taskId: string) => {
      const modeler = getModeler();
      if (!modeler) return;
      const element = modeler.get<Registry>('elementRegistry').get(taskId);
      if (element) modeler.get<Selection>('selection').select(element);
    },
    [getModeler]
  );
}
