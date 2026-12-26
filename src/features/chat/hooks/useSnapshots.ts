import { useCallback, useRef, useState } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type { ModelerRetargeter } from '@/features/bpmn/BpmnModelerContext';
import { canvasHasDrawing } from '@/features/bpmn/canvasHasDrawing';
import {
  fitCanvas,
  readXml,
  renderToModeler,
  type ModelerLike,
} from '@/features/bpmn/canvasSync';
import { importBpmnXml } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { emptyBpmnXML } from '@/lib/constants';
import { emptyRichGraph } from '@/lib/emptyRichGraph';
import { graphTarget } from '@/lib/graphTarget';
import { settleGraph } from '@/lib/settleGraph';
import { followTaskMoves } from '@/features/forms/followTaskMoves';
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
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas, CanvasSync, SubmitContext } from '../submit/types';
import { t } from '@/i18n';

type SnapshotDeps = {
  getModeler: () => BpmnModeler | null;
  // Absent in callers that never change the target.
  ensureModelerTarget?: ModelerRetargeter;
  applied: AppliedCanvas;
  setRichGraph: CanvasSync['setRichGraph'];
  requestConfirmation: RequestConfirmation;
  updateMessages: SubmitContext['updateMessages'];
  notifyCompletion: SubmitContext['notify'];
  setRenderError: (error: string | null) => void;
};

type RestorePoint = { graph: RichGraph; xml: string | null; label: string; arranged?: boolean; empty?: boolean };

// Restore points before each applied edit, plus one redo slot to undo a restore.
export function useSnapshots({
  getModeler,
  ensureModelerTarget,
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
    (
      xml: string | null,
      graph: RichGraph | null,
      label: string,
      arranged = isArrangedByHand(),
      empty = false,
    ) => {
      if (empty) {
        setSnapshotCount(pushGraphSnapshot({ graph: emptyRichGraph(), xml: emptyBpmnXML, label, arranged: false, empty: true }));
        return;
      }
      if (!xml || !graph) return;
      setSnapshotCount(pushGraphSnapshot({ graph, xml, label, arranged }));
    },
    [],
  );

  const clearRedo = useCallback(() => {
    redoRef.current = null;
    setCanRedo(false);
  }, []);

  // The state the canvas is in right now, for the redo slot. Edits made by hand or in the panel
  // exist only on the canvas, so they are read into the graph and the live XML is kept: the applied
  // XML is only what the app last wrote, and redo would bring that back instead.
  const captureCurrent = useCallback(
    async (modeler: BpmnModeler, label: string): Promise<RestorePoint | null> => {
      const graph = await reconcileCanvas({ modeler }, applied.graph(), { applied });
      if (!graph) return null;
      return { graph, xml: (await readXml(modeler)) ?? applied.xml(), label, arranged: isArrangedByHand() };
    },
    [applied],
  );

  // The diagram a reset is about to clear, edits made by hand included, so the next Undo brings back that one.
  const saveBeforeReset = useCallback(async () => {
    const modeler = getModeler();
    if (!modeler) return;
    const xml = await readXml(modeler);
    let graph = await reconcileCanvas({ modeler }, useAppStore.getState().richGraph, { applied });
    // A hand-drawn canvas has no stored graph; read it from the canvas, as replaceDiagram does.
    if (!graph && xml && canvasHasDrawing(modeler)) {
      try {
        graph = (await importBpmnXml(xml, 'canvas.bpmn')).graph;
      } catch (err) {
        recordDiagnostic('warn', 'No restore point before reset', err instanceof Error ? err.message : String(err));
      }
    }
    saveSnapshot(xml, graph, t('dialog.reset.title'));
  }, [applied, getModeler, saveSnapshot]);

  // Back to the blank canvas. The graph is dropped, not cleared: a reset would wipe the chat and the redo slot.
  const restoreEmpty = useCallback(
    async (modeler: unknown) => {
      const m = modeler as ModelerLike;
      useAppStore.getState().resetEngineLossy();
      await m.importXML(emptyBpmnXML);
      fitCanvas(m);
      markProgrammaticCanvasXml(await readXml(modeler));
      clearCanvasDraft();
      clearArrangedByHand();
      applied.commitApplied(null, null);
      useAppStore.getState().dropRichGraph();
    },
    [applied],
  );

  const applyRestoredState = useCallback(
    async (modeler: unknown, restored: Omit<RestorePoint, 'label'>, reason: string) => {
      // A restore point saved by an older build may hold a raw graph; its XML was drawn from the repaired one,
      // so the graph put back must be the repaired one too. Only the stored graph is repaired: a render
      // without XML still gets it as it came, and reports what it repairs.
      if (restored.empty) {
        await restoreEmpty(modeler);
        return;
      }
      const settled = settleGraph(restored.graph, false);
      const state = { ...restored, graph: settled.graph };
      const restoreOnto = async (target: unknown) => {
        const m = target as ModelerLike;
        let restoredXml = false;
        if (state.xml) {
          try {
            await m.importXML(state.xml);
            restoredXml = true;
          } catch {
            await renderToModeler(target, restored.graph);
          }
        } else {
          await renderToModeler(target, restored.graph);
        }
        fitCanvas(m);
        const xml = await readXml(target);
        markProgrammaticCanvasXml(xml);
        clearCanvasDraft();
        // The flag travels with the state: a diagram nobody arranged stays that way. A snapshot from
        // before the flag existed has no value; its positions may come from the old patched layouts,
        // so it counts as not arranged and the next structural edit lays it out afresh.
        if (state.arranged && restoredXml) markArrangedByHand();
        else clearArrangedByHand();
        applied.commitApplied(state.graph, xml);
        followTaskMoves(settled.taskMoves);
        setRichGraph(state.graph);
        await healIfDiverged(target, state.graph, applied, reason);
      };

      // The canvas moddle knows only its own target's extension package: a state of another target
      // gets a new modeler first, as in replaceDiagram.
      const before = await readXml(modeler);
      const previousTarget = ensureModelerTarget?.(graphTarget(state.graph)) ?? null;
      const live = previousTarget === null ? modeler : getModeler();
      if (!live) throw new Error(t('errors.canvasNotReady'));
      // What the old state could not keep says nothing about the restored one.
      useAppStore.getState().resetEngineLossy();
      try {
        await restoreOnto(live);
      } catch (err) {
        if (previousTarget !== null) {
          // The new modeler is empty: put the diagram that was there back on a modeler of its own target.
          ensureModelerTarget?.(previousTarget);
          try {
            await getModeler()?.importXML(before ?? emptyBpmnXML);
          } catch {
            /* the caller reports the restore failure */
          }
        }
        throw err;
      }
    },
    [applied, ensureModelerTarget, getModeler, restoreEmpty, setRichGraph],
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
        t(snapshot.empty ? 'dialog.restore.emptied' : 'dialog.restore.replaced'),
      ],
      confirmLabel: t('dialog.restore.confirm'),
      cancelLabel: t('common.keepCurrentDiagram'),
      // Not marked destructive: redo gives the replaced diagram back.
    });
    if (!ok) return;

    try {
      // Read before anything is replaced; redo gives this state back, edits not yet synced included.
      const previous = await captureCurrent(modeler, snapshot.label);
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
    applyRestoredState,
    captureCurrent,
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
    try {
      const current = await captureCurrent(modeler, '');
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
    applyRestoredState,
    captureCurrent,
    getModeler,
    notifyCompletion,
    setRenderError,
    updateMessages,
  ]);

  return { snapshotCount, canRedo, saveSnapshot, saveBeforeReset, clearRedo, restorePrevious, redoPrevious };
}
