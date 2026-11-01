import { useCallback, useMemo } from 'react';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useCanvasSelectionList } from '@/features/bpmn/useCanvasSelection';

export interface CanvasSelection {
  id: string;
  type: string;
}

type Registry = { get: (id: string) => unknown };
type Selection = { select: (el: unknown) => void };

/** The first item selected on the diagram, from the shared selection hook of the canvas. */
export function useCanvasSelection(): CanvasSelection | null {
  const first = useCanvasSelectionList()[0];
  const id = first?.id;
  const type = first?.type;
  return useMemo(() => (id === undefined || type === undefined ? null : { id, type }), [id, type]);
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
