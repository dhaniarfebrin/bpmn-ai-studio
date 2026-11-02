import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { useBpmnModeler } from './BpmnModelerContext';
import { engineIssueText } from './engineIssueText';
import { t, useT } from '@/i18n';

type Shape = { id: string; labelTarget?: Shape };
type Bus = {
  on: (event: string, cb: () => void) => void;
  off: (event: string, cb: () => void) => void;
  fire: (event: string, payload: object) => void;
};

/** Panel entry id -> text for the errors of one step. Only errors mark a field red; warnings stay in the list. */
export function errorsFor(issues: EngineIssue[], elementId: string): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    if (issue.severity !== 'error' || issue.elementId !== elementId) continue;
    const text = engineIssueText(issue, t);
    for (const entryId of issue.entryIds) {
      if (!(entryId in errors)) errors[entryId] = text;
    }
  }
  return errors;
}

/**
 * Marks the fields of the properties panel that the engine checks flag, for the step the panel shows (the selected
 * one, else the process). The panel keeps one error list, so it is sent again on every selection and every new result.
 */
export function usePanelErrors() {
  useT();
  const { getModeler, canvasReady } = useBpmnModeler();
  const graph = useAppStore((state) => state.richGraph);
  const issues = useAppStore((state) => state.engineReadiness.issues);
  const locale = useAppStore((state) => state.locale);

  useEffect(() => {
    const modeler = getModeler();
    if (!modeler) return;
    let bus: Bus;
    let selection: { get: () => Shape[] };
    let canvas: { getRootElement: () => Shape };
    try {
      bus = modeler.get<Bus>('eventBus');
      selection = modeler.get<typeof selection>('selection');
      canvas = modeler.get<typeof canvas>('canvas');
    } catch {
      return;
    }
    const apply = () => {
      let shown: Shape | undefined;
      try {
        shown = selection.get()[0] ?? canvas.getRootElement();
      } catch {
        return;
      }
      const id = (shown?.labelTarget ?? shown)?.id;
      bus.fire('propertiesPanel.setErrors', { errors: id ? errorsFor(issues, id) : {} });
    };
    apply();
    bus.on('selection.changed', apply);
    bus.on('import.done', apply);
    return () => {
      bus.off('selection.changed', apply);
      bus.off('import.done', apply);
    };
    // `canvasReady` and `graph` mark a possibly new modeler: they only force a rebind.
  }, [getModeler, canvasReady, graph, issues, locale]);
}
