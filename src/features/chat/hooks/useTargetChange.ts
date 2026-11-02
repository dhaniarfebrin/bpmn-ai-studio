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
import { convertLinksForTarget } from '@/lib/dmn/decisionLink';
import { fillPlaceholders, stripPlaceholders } from '@/lib/enginePlaceholders';
import { targetSwitchBlock, withTarget, type TargetSwitchBlock } from '@/lib/engineTarget';
import { graphTarget } from '@/lib/graphTarget';
import type { RichGraph } from '@/lib/richGraphSchema';
import { commitDmnTarget, planDmnForTarget } from '@/features/dmn/dmnTargetFollow';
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
 * not count, they leave with the engine). The decisions of the diagram follow: its Business Rule Task
 * links change shape with the engine, and the stored DMN is written for it.
 */

// The same rules for decisions without a process: nothing in a graph says which engine they have, so the
// caller does.
function decisionsOnlyBlock(from: ExecutionTarget, to: ExecutionTarget, hasEngineData: boolean): TargetSwitchBlock | null {
  if (from === to || from === 'none') return null;
  if (to !== 'none') return 'engine-to-engine';
  return hasEngineData ? 'has-engine-data' : null;
}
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
      // Decisions stored without a process move with the choice (and can refuse it, like a diagram).
      let dmnXml: string | null = null;
      try {
        const plan = await planDmnForTarget(target);
        if (plan) {
          const block = decisionsOnlyBlock(useAppStore.getState().pendingTarget, target, plan.hasEngineData);
          if (block) return { ok: false, reason: block };
          dmnXml = await plan.convert();
        }
      } catch (err) {
        recordDiagnostic('error', 'Engine change failed', err instanceof Error ? err.message : String(err));
        return { ok: false, reason: 'failed' };
      }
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
      if (dmnXml !== null) commitDmnTarget(dmnXml, target);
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
        const plan = await planDmnForTarget(target);
        const block = targetSwitchBlock(withoutPlaceholders, target, plan?.hasEngineData ?? false);
        if (block) return { ok: false, reason: block };
        const dmnXml = plan ? await plan.convert() : null;
        // Links change shape before the engine does (`studio:decisionRef` <-> the engine's own attributes).
        const source = target === 'none' ? withoutPlaceholders : base;
        const linked = convertLinksForTarget(source, graphTarget(source), target, plan?.decisions);
        const next = withTarget(linked, target);
        // The shapes stay where the user put them: only the engine changes.
        await replaceDiagram(next, t('snapshot.beforeTarget', { engine: t(ENGINE_NAME[target]) }), undefined, {
          keepPositions: true,
        });
        if (dmnXml !== null) commitDmnTarget(dmnXml, target);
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
  // With `adopt`, edits that need no placeholder are stored as well (no render: the canvas already shows them).
  const syncPlaceholders = useCallback<PlaceholderSyncer>(
    async ({ adopt = false } = {}) => {
      const modeler = getModeler();
      const { richGraph, assistantBusy } = useAppStore.getState();
      if (!modeler || !richGraph || assistantBusy) return;
      const plain = graphTarget(richGraph) === 'none';
      if (plain && !adopt) return;
      useAppStore.getState().setAssistantBusy(true);
      try {
        const base = await reconcileCanvas({ modeler }, richGraph, { applied });
        if (!base) return;
        if (!plain && fillPlaceholders(base).changed) {
          await replaceDiagram(base, '', undefined, { keepPositions: true, snapshot: false });
        } else if (adopt && base !== richGraph && JSON.stringify(base) !== JSON.stringify(richGraph)) {
          useAppStore.getState().setRichGraph(base);
        }
      } catch (err) {
        recordDiagnostic('warn', 'Placeholder sync failed', err instanceof Error ? err.message : String(err));
      } finally {
        useAppStore.getState().setAssistantBusy(false);
      }
    },
    [applied, getModeler, replaceDiagram],
  );

  useEffect(() => {
    setTargetChanger(changeTarget);
    setPlaceholderSyncer(syncPlaceholders);
    return () => {
      setTargetChanger(null);
      setPlaceholderSyncer(null);
    };
  }, [changeTarget, setPlaceholderSyncer, setTargetChanger, syncPlaceholders]);
}
