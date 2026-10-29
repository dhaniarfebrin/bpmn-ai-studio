import { useCallback, useEffect } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type { LayoutTidier } from '@/features/bpmn/BpmnModelerContext';
import { buildDiagramXml, readXml, type DiagramTarget } from '@/features/bpmn/canvasSync';
import { recordDiagnostic } from '@/lib/diagnostics';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t } from '@/i18n';
import type { RequestConfirmation } from '../types';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas, SubmitContext } from '../submit/types';

type TidyDeps = {
  getModeler: () => BpmnModeler | null;
  setLayoutTidier: (tidier: LayoutTidier | null) => void;
  applied: AppliedCanvas;
  requestConfirmation: RequestConfirmation;
  replaceDiagram: (graph: RichGraph, label: string, target?: DiagramTarget) => Promise<void>;
  updateMessages: SubmitContext['updateMessages'];
  notifyCompletion: SubmitContext['notify'];
  setRenderError: (error: string | null) => void;
};

// The canvas toolbar's Tidy layout: the same graph, a fresh auto-layout. It goes through the
// replace path, so the old arrangement is snapshotted (Undo AI change brings it back), the
// render is not a manual draft, and the "arranged by hand" flag is cleared.
export function useTidyLayout({
  getModeler,
  setLayoutTidier,
  applied,
  requestConfirmation,
  replaceDiagram,
  updateMessages,
  notifyCompletion,
  setRenderError,
}: TidyDeps) {
  const tidyLayout = useCallback(async () => {
    const modeler = getModeler();
    const { richGraph, assistantBusy } = useAppStore.getState();
    if (!modeler || !richGraph || assistantBusy) return;
    // Tidy re-renders the canvas like an assistant action: chat, undo, import and reset wait for it.
    useAppStore.getState().setAssistantBusy(true);
    try {
      // Manual canvas edits exist only as XML: fold them in, so tidying keeps them.
      const appliedXml = applied.xml();
      const differs = appliedXml !== null && (await readXml(modeler)) !== appliedXml;
      const graph = await reconcileCanvas({ modeler }, richGraph, { applied });
      if (!graph) return;
      // reconcileCanvas returns the stored graph itself when it could not read the canvas. Tidying
      // would then replace edits that never reached the graph, so the user decides, as on apply.
      if (differs && graph === richGraph) {
        const ok = await requestConfirmation({
          title: t('dialog.discardEdits.title'),
          description: t('dialog.tidyDiscard.body'),
          details: [t('dialog.discard.detail')],
          confirmLabel: t('dialog.tidyDiscard.confirm'),
          cancelLabel: t('dialog.keepManual'),
          destructive: true,
        });
        if (!ok) return;
      }
      // The fallback grid is no tidy layout: keep the arrangement and say so.
      const target = await buildDiagramXml(graph);
      if (!target.laidOut) {
        setRenderError(t('errors.tidyFailed'));
        return;
      }
      await replaceDiagram(graph, t('snapshot.beforeTidy'), target);
      const text = t('chat.tidied');
      updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text }]);
      notifyCompletion({ kind: 'diagram-updated', title: t('chat.tidiedTitle') });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Tidy layout failed', message);
      setRenderError(t('errors.renderFailed', { message }));
    } finally {
      useAppStore.getState().setAssistantBusy(false);
    }
  }, [
    applied,
    getModeler,
    notifyCompletion,
    replaceDiagram,
    requestConfirmation,
    setRenderError,
    updateMessages,
  ]);

  useEffect(() => {
    setLayoutTidier(tidyLayout);
    return () => setLayoutTidier(null);
  }, [setLayoutTidier, tidyLayout]);
}
