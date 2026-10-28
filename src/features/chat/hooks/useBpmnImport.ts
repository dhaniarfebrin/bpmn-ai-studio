import { useCallback, useEffect } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type { BpmnImporter } from '@/features/bpmn/BpmnModelerContext';
import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import { BpmnImportError, importBpmnXml, type BpmnImportResult } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { withElementNames } from '@/lib/friendlyMessages';
import { clearCanvasDraft } from '@/lib/canvasDraftStorage';
import type { CompletionNotice, RequestConfirmation } from '../types';
import { healIfDiverged } from '../submit/healIfDiverged';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas, CanvasSync, SubmitContext } from '../submit/types';
import { t } from '@/i18n';

type BpmnImportDeps = {
  getModeler: () => BpmnModeler | null;
  setBpmnImporter: (importer: BpmnImporter | null) => void;
  applied: AppliedCanvas;
  saveSnapshot: CanvasSync['saveSnapshot'];
  clearRedo: CanvasSync['clearRedo'];
  setRichGraph: CanvasSync['setRichGraph'];
  requestConfirmation: RequestConfirmation;
  updateMessages: SubmitContext['updateMessages'];
  notifyCompletion: SubmitContext['notify'];
  setError: (error: Error | null) => void;
  setRenderError: (error: string | null) => void;
  setLastFailedInput: (input: string | null) => void;
  setCompletion: (notice: CompletionNotice | null) => void;
};

// File import (registered with the modeler context) and whole-diagram replacement.
export function useBpmnImport({
  getModeler,
  setBpmnImporter,
  applied,
  saveSnapshot,
  clearRedo,
  setRichGraph,
  requestConfirmation,
  updateMessages,
  notifyCompletion,
  setError,
  setRenderError,
  setLastFailedInput,
  setCompletion,
}: BpmnImportDeps) {
  // Replace the whole diagram: render, snapshot the old one, then re-sync the refs and store.
  const replaceDiagram = useCallback(
    async (graph: RichGraph, label: string) => {
      const modeler = getModeler();
      if (!modeler) throw new Error(t('errors.canvasNotReady'));
      const previousXml = await readXml(modeler);
      // Manual canvas edits exist only in previousXml: reconcile them into the
      // snapshot graph so a later undo restores them and the guard keeps them.
      const previousGraph = await reconcileCanvas({ modeler }, applied.graph(), { applied });
      await renderToModeler(modeler, graph);
      // Only a successful render leaves a restore point.
      saveSnapshot(previousXml, previousGraph, label);
      applied.commitGraph(graph);
      applied.commitXml(await readXml(modeler));
      clearRedo();
      setRichGraph(graph);
      clearCanvasDraft();
      await healIfDiverged(modeler, graph, applied, 'replace diagram');
    },
    [applied, clearRedo, getModeler, saveSnapshot, setRichGraph],
  );

  const importBpmn = useCallback(
    async (xml: string, fileName: string) => {
      const modeler = getModeler();
      if (!modeler) throw new Error(t('errors.canvasNotReady'));

      setError(null);
      setRenderError(null);
      setLastFailedInput(null);
      setCompletion(null);
      useAppStore.getState().setBpmnImportWarnings([]);

      let imported: BpmnImportResult;
      try {
        imported = await importBpmnXml(xml, fileName);
      } catch (err) {
        const details =
          err instanceof BpmnImportError
            ? err.issues.join('; ')
            : err instanceof Error
              ? err.message
              : String(err);
        recordDiagnostic('error', `BPMN import failed: ${fileName}`, details);
        setRenderError(t('errors.importFailed', { details }));
        throw err;
      }

      const liveXml = await readXml(modeler);
      const previousXml = applied.xml();
      if (previousXml && liveXml && liveXml !== previousXml) {
        const ok = await requestConfirmation({
          title: t('dialog.discardEdits.title'),
          description: t('dialog.discardEdits.importBody', { file: fileName }),
          details: [t('dialog.discardEdits.importDetail')],
          confirmLabel: t('dialog.discardEdits.importConfirm'),
          cancelLabel: t('common.keepCurrentDiagram'),
          destructive: true,
        });
        if (!ok) throw new Error(t('errors.importCancelled'));
      }

      try {
        await replaceDiagram(imported.graph, t('snapshot.beforeImport', { file: fileName }));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setRenderError(t('errors.importFileFailed', { file: fileName, message }));
        throw err;
      }

      const skippedSummary = imported.skipped.length
        ? t('chat.skippedSummary', {
            n: imported.skipped.length,
            items: `${imported.skipped.slice(0, 3).join('; ')}${imported.skipped.length > 3 ? '; …' : ''}`,
          })
        : '';
      const summary = [
        t('chat.importedSummary', {
          file: fileName,
          elements: imported.graph.elements.length,
          flows: imported.graph.flows.length,
        }),
        ...imported.warnings,
        skippedSummary,
      ]
        .filter(Boolean)
        .join(' ');

      if (imported.skipped.length > 0) {
        const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
        setBpmnImportWarnings([
          ...bpmnImportWarnings,
          ...imported.skipped.map((entry) =>
            t('chat.skippedEntry', { entry: withElementNames(entry, imported.graph) }),
          ),
        ]);
      }

      updateMessages((prev) => [
        ...prev,
        { role: 'assistant', display: summary, payload: summary },
      ]);
      notifyCompletion({
        kind: 'import',
        title:
          imported.skipped.length > 0 ? t('chat.importedSkippedTitle') : t('chat.importedTitle'),
        detail: summary,
      });
    },
    [
      applied,
      getModeler,
      notifyCompletion,
      replaceDiagram,
      requestConfirmation,
      setCompletion,
      setError,
      setLastFailedInput,
      setRenderError,
      updateMessages,
    ],
  );

  useEffect(() => {
    setBpmnImporter(importBpmn);
    return () => setBpmnImporter(null);
  }, [importBpmn, setBpmnImporter]);

  return { importBpmn, replaceDiagram };
}
