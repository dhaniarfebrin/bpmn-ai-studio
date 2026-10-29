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
import { clearArrangedByHand, isArrangedByHand, markArrangedByHand } from '@/lib/arrangedByHand';
import {
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from '@/lib/graphSnapshotStorage';
import type { RequestConfirmation } from '../types';
import { healIfDiverged } from '../submit/healIfDiverged';
import type { AppliedCanvas, CanvasSync, SubmitContext } from '../submit/types';
import { t } from '@/i18n';

type SnapshotDeps = {
  getModeler: () => BpmnModeler | null;
  applied: AppliedCanvas;
  setRichGraph: CanvasSync['setRichGraph'];
  requestConfirmation: RequestConfirmation;
  updateMessages: SubmitContext['updateMessages'];
  notifyCompletion: SubmitContext['notify'];
  setRenderError: (error: string | null) => void;
};

type RestorePoint = { graph: RichGraph; xml: string | null; label: string; arranged?: boolean };

// Restore points before each applied edit, plus one redo slot to undo a restore.
export function useSnapshots({
  getModeler,
  applied,
  setRichGraph,
  requestConfirmation,
  updateMessages,
  notifyCompletion,
  setRenderError,
}: SnapshotDeps) {
  const [snapshotCount, setSnapshotCount] = useState(() => countGraphSnapshots());
  const [canRedo, setCanRedo] = useState(false);
  // One restored-from state is enough to undo a restore.
  const redoRef = useRef<RestorePoint | null>(null);

  // `arranged` is the flag of the canvas being saved; callers that already changed it pass the old value.
  const saveSnapshot = useCallback(
    (xml: string | null, graph: RichGraph | null, label: string, arranged = isArrangedByHand()) => {
      if (!xml || !graph) return;
      setSnapshotCount(pushGraphSnapshot({ graph, xml, label, arranged }));
    },
    [],
  );

  const clearRedo = useCallback(() => {
    redoRef.current = null;
    setCanRedo(false);
  }, []);

  const applyRestoredState = useCallback(
    async (modeler: unknown, state: Omit<RestorePoint, 'label'>, reason: string) => {
      const m = modeler as ModelerLike;
      let restoredXml = false;
      if (state.xml) {
        try {
          await m.importXML(state.xml);
          restoredXml = true;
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
      // The flag travels with the state: a diagram nobody arranged stays that way. A snapshot from
      // before the flag existed has no value; its positions may come from the old patched layouts,
      // so it counts as not arranged and the next structural edit lays it out afresh.
      if (state.arranged && restoredXml) markArrangedByHand();
      else clearArrangedByHand();
      applied.commitApplied(state.graph, xml);
      setRichGraph(state.graph);
      await healIfDiverged(modeler, state.graph, applied, reason);
    },
    [applied, setRichGraph],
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

    const appliedGraph = applied.graph();
    const previous = appliedGraph
      ? { graph: appliedGraph, xml: applied.xml(), label: snapshot.label, arranged: isArrangedByHand() }
      : null;

    try {
      await applyRestoredState(modeler, snapshot, 'restore');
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
    applied,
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
    const appliedGraph = applied.graph();
    const current = appliedGraph
      ? { graph: appliedGraph, xml: applied.xml(), label: '', arranged: isArrangedByHand() }
      : null;

    try {
      await applyRestoredState(modeler, redo, 'redo');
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
    applied,
    applyRestoredState,
    getModeler,
    notifyCompletion,
    setRenderError,
    updateMessages,
  ]);

  return { snapshotCount, canRedo, saveSnapshot, clearRedo, restorePrevious, redoPrevious };
}
