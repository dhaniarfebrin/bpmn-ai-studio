import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { importBpmnXml } from '@/lib/bpmnImport';
import { placeholderItems } from '@/lib/enginePlaceholders';
import { recordDiagnostic } from '@/lib/diagnostics';
import { NO_READINESS, useAppStore } from '@/store/useAppStore';

// The slice of the bpmn-js modeler the readiness check uses.
export interface ReadinessModeler {
  saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
  getDefinitions(): unknown;
  on(event: string, handler: () => void): void;
  off(event: string, handler: () => void): void;
}

// Readiness callback of the modeler lifecycle: attaches to a fresh modeler, returns its teardown.
export type AttachReadiness = (modeler: ReadinessModeler, target: ExecutionTarget) => () => void;

/** Quiet time after the last change before the canvas is measured. */
export const READINESS_DEBOUNCE_MS = 500;

/**
 * Keeps `engineReadiness` of the store in step with the live canvas of a Camunda 7 or 8 modeler: the steps that
 * still hold a placeholder and the engine checks. The stored graph does not see a panel edit until the next AI edit
 * or patch, so the canvas itself is read, after a pause. Plain BPMN has no engine to be ready for and reports nothing.
 * Returns the teardown. The engine checks load on first use, they carry the rule bundle.
 */
export function attachEngineReadiness(modeler: ReadinessModeler, target: ExecutionTarget): () => void {
  if (target === 'none') return () => {};
  const { setEngineReadiness } = useAppStore.getState();
  let timer: number | undefined;
  let run = 0;
  let disposed = false;

  const measure = async () => {
    timer = undefined;
    // The assistant is writing the canvas: wait, the stored graph answers meanwhile.
    if (useAppStore.getState().assistantBusy) {
      schedule();
      return;
    }
    const mine = ++run;
    try {
      const { xml } = await modeler.saveXML({ format: false });
      if (!xml || disposed || mine !== run) return;
      const { graph } = await importBpmnXml(xml, 'canvas.bpmn');
      const { lintDefinitions } = await import('@/lib/engineLint/engineLint');
      const issues = await lintDefinitions(modeler.getDefinitions(), target);
      if (disposed || mine !== run) return;
      setEngineReadiness({ placeholders: placeholderItems(graph), issues });
    } catch (err) {
      // Best effort: a failed check leaves the stored graph and no issues.
      recordDiagnostic('warn', 'Engine readiness check failed', err instanceof Error ? err.message : String(err));
    }
  };

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void measure(), READINESS_DEBOUNCE_MS);
  };

  // A new diagram invalidates both answers at once; a panel edit keeps them until the new ones arrive.
  const onImportDone = () => {
    run += 1;
    setEngineReadiness(NO_READINESS);
    schedule();
  };
  modeler.on('import.done', onImportDone);
  modeler.on('commandStack.changed', schedule);

  return () => {
    disposed = true;
    window.clearTimeout(timer);
    modeler.off('import.done', onImportDone);
    modeler.off('commandStack.changed', schedule);
    setEngineReadiness(NO_READINESS);
  };
}
