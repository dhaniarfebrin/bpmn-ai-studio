import { useCallback, useRef, useState } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import {
  fitCanvas,
  readXml,
  renderToModeler,
  type ModelerLike,
} from '@/features/bpmn/canvasSync';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { clearCanvasDraft, markProgrammaticCanvasXml } from '@/lib/canvasDraftStorage';
import {
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from '@/lib/graphSnapshotStorage';
import type { ChatMessage, CompletionNotice } from '../types';
import type { RequestConfirmation } from './useConfirmation';
import { t } from '@/i18n';

type SnapshotDeps = {
  getModeler: () => BpmnModeler | null;
  appliedGraphRef: { current: RichGraph | null };
  appliedXmlRef: { current: string | null };
  setRichGraph: (graph: RichGraph) => void;
  requestConfirmation: RequestConfirmation;
  updateMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  notifyCompletion: (notice: Omit<CompletionNotice, 'id'>) => void;
  setRenderError: (error: string | null) => void;
};

// Restore points before each applied edit, plus one redo slot to undo a restore.
export function useSnapshots({
  getModeler,
  appliedGraphRef,
  appliedXmlRef,
  setRichGraph,
  requestConfirmation,
  updateMessages,
  notifyCompletion,
  setRenderError,
}: SnapshotDeps) {
  const [snapshotCount, setSnapshotCount] = useState(() => countGraphSnapshots());
  const [canRedo, setCanRedo] = useState(false);
  // One restored-from state is enough to undo a restore.
  const redoRef = useRef<{ graph: RichGraph; xml: string | null; label: string } | null>(null);

  const saveSnapshot = useCallback((xml: string | null, graph: RichGraph | null, label: string) => {
    if (!xml || !graph) return;
    setSnapshotCount(pushGraphSnapshot({ graph, xml, label }));
  }, []);

  const clearRedo = useCallback(() => {
    redoRef.current = null;
    setCanRedo(false);
  }, []);

  const applyRestoredState = useCallback(
    async (modeler: unknown, state: { graph: RichGraph; xml: string | null }) => {
      const m = modeler as ModelerLike;
      if (state.xml) {
        try {
          await m.importXML(state.xml);
        } catch {
          await renderToModeler(modeler, state.graph);
        }
      } else {
        await renderToModeler(modeler, state.graph);
      }
      fitCanvas(m);
      const xml = await readXml(modeler);
      markProgrammaticCanvasXml(xml);
      clearCanvasDraft();
      appliedGraphRef.current = state.graph;
      appliedXmlRef.current = xml;
      setRichGraph(state.graph);
    },
    [appliedGraphRef, appliedXmlRef, setRichGraph],
  );

  const restorePrevious = useCallback(async () => {
    const snapshot = getLatestGraphSnapshot();
    if (!snapshot) {
      setRenderError(t('errors.noPrevious'));
      return;
    }
    const modeler = getModeler();
    if (!modeler) {
      setRenderError(t('errors.canvasNotReadyDot'));
      return;
    }

    const ok = await requestConfirmation({
      title: t('dialog.restore.title'),
      description: t('dialog.restore.body'),
      details: [
        snapshot.label
          ? t('dialog.restore.previousEdit', { label: snapshot.label })
          : t('dialog.restore.previousSnapshot'),
        t('dialog.restore.saved', { date: new Date(snapshot.savedAt).toLocaleString() }),
        t('dialog.restore.replaced'),
      ],
      confirmLabel: t('dialog.restore.confirm'),
      cancelLabel: t('common.keepCurrentDiagram'),
      destructive: true,
    });
    if (!ok) return;

    const previous = appliedGraphRef.current
      ? { graph: appliedGraphRef.current, xml: appliedXmlRef.current, label: snapshot.label }
      : null;

    try {
      await applyRestoredState(modeler, snapshot);
      redoRef.current = previous;
      setCanRedo(previous !== null);
      removeLatestGraphSnapshot();
      setSnapshotCount(countGraphSnapshots());
      updateMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          display: snapshot.label
            ? t('chat.restoredFrom', { label: snapshot.label })
            : t('chat.restoredPrevious'),
          payload: t('chat.restoredPrevious'),
        },
      ]);
      notifyCompletion({
        kind: 'restore',
        title: t('chat.restoredTitle'),
        detail: snapshot.label ? t('chat.restoredDetail', { label: snapshot.label }) : undefined,
      });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Restore failed', message);
      setRenderError(t('errors.restoreFailed', { message }));
    }
  }, [
    appliedGraphRef,
    appliedXmlRef,
    applyRestoredState,
    getModeler,
    notifyCompletion,
    requestConfirmation,
    setRenderError,
    updateMessages,
  ]);

  // Undo the restore itself. The two states swap, so repeated clicks toggle.
  const redoPrevious = useCallback(async () => {
    const redo = redoRef.current;
    if (!redo) return;
    const modeler = getModeler();
    if (!modeler) {
      setRenderError(t('errors.canvasNotReadyDot'));
      return;
    }
    const current = appliedGraphRef.current
      ? { graph: appliedGraphRef.current, xml: appliedXmlRef.current, label: '' }
      : null;

    try {
      await applyRestoredState(modeler, redo);
      redoRef.current = current;
      setCanRedo(current !== null);
      updateMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          display: t('chat.reapplied'),
          payload: t('chat.reapplied'),
        },
      ]);
      notifyCompletion({ kind: 'restore', title: t('chat.restoreUndoneTitle') });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Redo failed', message);
      setRenderError(t('errors.redoFailed', { message }));
    }
  }, [
    appliedGraphRef,
    appliedXmlRef,
    applyRestoredState,
    getModeler,
    notifyCompletion,
    setRenderError,
    updateMessages,
  ]);

  return { snapshotCount, canRedo, saveSnapshot, clearRedo, restorePrevious, redoPrevious };
}
