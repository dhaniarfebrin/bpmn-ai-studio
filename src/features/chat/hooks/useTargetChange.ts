import { useCallback, useEffect } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type {
  ModelerRetargeter,
  PlaceholderSyncer,
  TargetChanger,
  TargetChangeResult,
} from '@/features/bpmn/BpmnModelerContext';
import { readXml, type DiagramTarget } from '@/features/bpmn/canvasSync';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { fillPlaceholders, stripPlaceholders } from '@/lib/enginePlaceholders';
import { targetSwitchBlock, withTarget } from '@/lib/engineTarget';
import { graphTarget } from '@/lib/graphTarget';
import type { RichGraph } from '@/lib/richGraphSchema';
import { t } from '@/i18n';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas, SubmitContext } from '../submit/types';

type ReplaceDiagram = (
  graph: RichGraph,
  label: string,
  target?: DiagramTarget,
  options?: { keepPositions?: boolean; snapshot?: boolean },
) => Promise<void>;

type TargetDeps = {
  getModeler: () => BpmnModeler | null;
  ensureModelerTarget: ModelerRetargeter;
  setTargetChanger: (changer: TargetChanger | null) => void;
  setPlaceholderSyncer: (syncer: PlaceholderSyncer | null) => void;
  applied: AppliedCanvas;
  replaceDiagram: ReplaceDiagram;
  updateMessages: SubmitContext['updateMessages'];
  notifyCompletion: SubmitContext['notify'];
  setRenderError: (error: string | null) => void;
};

const ENGINE_NAME = { none: 'target.none', c7: 'target.c7', c8: 'target.c8' } as const;

/**
 * The engine selector of the canvas (see EngineTarget) and the placeholder sync, both registered with
 * the modeler context. Choosing an engine writes `target` and the `modeler:executionPlatform`
 * attributes into the graph, then renders the diagram again on a modeler of that engine (its
 * properties panel and behaviors). Rules: plain -> Camunda 7 or 8 is free; Camunda 7 <-> 8 never; a
 * Camunda diagram goes back to plain only without engine settings (placeholders the app filled in do
 * not count, they leave with the engine).
 */
export function useTargetChange({
  getModeler,
  ensureModelerTarget,
  setTargetChanger,
  setPlaceholderSyncer,
  applied,
  replaceDiagram,
  updateMessages,
  notifyCompletion,
  setRenderError,
}: TargetDeps) {
  // No diagram yet: only the choice is kept, and the first diagram takes it. What is on the canvas
  // (a hand drawing) moves to a modeler of the new engine as it is.
  const pickBeforeDiagram = useCallback(
    async (target: ExecutionTarget): Promise<TargetChangeResult> => {
      const modeler = getModeler();
      if (!modeler) return { ok: false, reason: 'failed' };
      const xml = await readXml(modeler);
      const previous = ensureModelerTarget(target);
      if (previous !== null) {
        const live = getModeler();
        if (live && xml) {
          try {
            await runProgrammaticRender(async () => {
              await live.importXML(xml);
              markProgrammaticCanvasXml(await readXml(live));
            });
          } catch (err) {
            // Put the drawing back on a modeler of its own engine.
            ensureModelerTarget(previous);
            await getModeler()?.importXML(xml);
            recordDiagnostic('error', 'Engine change failed', err instanceof Error ? err.message : String(err));
            return { ok: false, reason: 'failed' };
          }
        }
      }
      useAppStore.getState().setPendingTarget(target);
      return { ok: true };
    },
    [ensureModelerTarget, getModeler],
  );

  const changeTarget = useCallback<TargetChanger>(
    async (target) => {
      const { richGraph, assistantBusy, pendingTarget } = useAppStore.getState();
      if (assistantBusy) return { ok: false, reason: 'busy' };
      const current = richGraph ? graphTarget(richGraph) : pendingTarget;
      if (current === target) return { ok: true };
      if (!richGraph) return pickBeforeDiagram(target);

      const modeler = getModeler();
      if (!modeler) return { ok: false, reason: 'failed' };
      useAppStore.getState().setAssistantBusy(true);
      try {
        // Edits made on the canvas or in the panel exist only as XML: read them in first, so the
        // rule below sees the engine settings the user just typed.
        const base = (await reconcileCanvas({ modeler }, richGraph, { applied })) ?? richGraph;
        const withoutPlaceholders = stripPlaceholders(base);
        const block = targetSwitchBlock(withoutPlaceholders, target);
        if (block) return { ok: false, reason: block };
        const next = withTarget(target === 'none' ? withoutPlaceholders : base, target);
        // The shapes stay where the user put them: only the engine changes.
        await replaceDiagram(next, t('snapshot.beforeTarget', { engine: t(ENGINE_NAME[target]) }), undefined, {
          keepPositions: true,
        });
        const text = t('chat.targetChanged', { engine: t(ENGINE_NAME[target]) });
        updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text }]);
        notifyCompletion({ kind: 'diagram-updated', title: text });
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        recordDiagnostic('error', 'Engine change failed', message);
        setRenderError(t('errors.renderFailed', { message }));
        return { ok: false, reason: 'failed' };
      } finally {
        useAppStore.getState().setAssistantBusy(false);
      }
    },
    [applied, getModeler, notifyCompletion, pickBeforeDiagram, replaceDiagram, setRenderError, updateMessages],
  );

  // Steps added by hand have no placeholders yet: read the canvas in and fill them, quietly (no
  // restore point, no chat message), so an export right after a manual edit is already deployable.
  const syncPlaceholders = useCallback<PlaceholderSyncer>(async () => {
    const modeler = getModeler();
    const { richGraph, assistantBusy } = useAppStore.getState();
    if (!modeler || !richGraph || assistantBusy || graphTarget(richGraph) === 'none') return;
    useAppStore.getState().setAssistantBusy(true);
    try {
      const base = await reconcileCanvas({ modeler }, richGraph, { applied });
      if (!base || !fillPlaceholders(base).changed) return;
      await replaceDiagram(base, '', undefined, { keepPositions: true, snapshot: false });
    } catch (err) {
      recordDiagnostic('warn', 'Placeholder sync failed', err instanceof Error ? err.message : String(err));
    } finally {
      useAppStore.getState().setAssistantBusy(false);
    }
  }, [applied, getModeler, replaceDiagram]);

  useEffect(() => {
    setTargetChanger(changeTarget);
    setPlaceholderSyncer(syncPlaceholders);
    return () => {
      setTargetChanger(null);
      setPlaceholderSyncer(null);
    };
  }, [changeTarget, setPlaceholderSyncer, setTargetChanger, syncPlaceholders]);
}
