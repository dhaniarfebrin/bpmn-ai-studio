import { useCallback, useEffect, useRef } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { useAppStore } from '@/store/useAppStore';
import type { BpmnImporter, ModelerRetargeter } from '@/features/bpmn/BpmnModelerContext';
import { canvasHasDrawing } from '@/features/bpmn/canvasHasDrawing';
import {
  captureCanvasPositions,
  readXml,
  renderToModeler,
  SemanticValidationError,
  restoreCanvasPositions,
  type DiagramTarget,
} from '@/features/bpmn/canvasSync';
import { BpmnImportError, importBpmnXml, type BpmnImportResult } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { LOSSY_ITEMS_SHOWN, splitSkipped } from '@/lib/engineLossy';
import { reportEngineLossy } from '@/store/engineLossyReport';
import { collapseRepeats, friendlyImportEntry } from '@/lib/friendlyMessages';
import { clearCanvasDraft, markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import { fillPlaceholders } from '@/lib/enginePlaceholders';
import { settleGraph } from '@/lib/settleGraph';
import { followTaskMoves } from '@/features/forms/followTaskMoves';
import { adoptPendingTarget } from '@/lib/engineTarget';
import { clearArrangedByHand, isArrangedByHand } from '@/lib/arrangedByHand';
import { emptyBpmnXML } from '@/lib/constants';
import { graphTarget } from '@/lib/graphTarget';
import type { CompletionNotice, RequestConfirmation } from '../types';
import { healIfDiverged } from '../submit/healIfDiverged';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import type { AppliedCanvas, CanvasSync, SubmitContext } from '../submit/types';
import { followImportedTarget, importedTargetText } from '@/features/dmn/dmnTargetFollow';
import { extractDecisions } from '@/lib/dmn/dmnEmbed';
import { loadDmn } from '@/lib/dmn/dmnStorage';
import { getCurrentLocale, t, withLocale } from '@/i18n';
import { getTemplate } from '../templates';
import { seedTemplateExtras, type SeededExtras } from '../templates/seedTemplateExtras';
import { waitForModelerOrAbort } from '../submit/waitForModeler';

type BpmnImportDeps = {
  getModeler: () => BpmnModeler | null;
  setBpmnImporter: (importer: BpmnImporter | null) => void;
  // Absent in callers that never change the target.
  ensureModelerTarget?: ModelerRetargeter;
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

// The message names only what the template really brought.
function templateLoadedKey({ forms, decision }: SeededExtras) {
  if (!forms) return 'chat.templateLoaded';
  if (decision === 'seeded') return 'chat.templateLoadedWithSamples';
  return decision === 'kept' ? 'chat.templateLoadedDecisionsKept' : 'chat.templateLoadedWithForms';
}

// File import (registered with the modeler context) and whole-diagram replacement.
export function useBpmnImport({
  getModeler,
  setBpmnImporter,
  ensureModelerTarget,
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
  // A Camunda diagram gets its placeholders first (a prebuilt `target` is rebuilt when they change it).
  // `keepPositions` renders the same diagram again with the shapes where the user put them, as a
  // rename does; `snapshot: false` leaves no restore point (the change is not one the user asked for).
  const replaceDiagram = useCallback(
    async (
      source: RichGraph,
      label: string,
      builtTarget?: DiagramTarget,
      options: { keepPositions?: boolean; snapshot?: boolean } = {},
    ) => {
      const modeler = getModeler();
      if (!modeler) throw new Error(t('errors.canvasNotReady'));
      const filled = fillPlaceholders(source);
      const graph = filled.graph;
      const target = filled.changed ? undefined : builtTarget;
      // The canvas is drawn from `graph`, and its render reports the repairs it makes (the import banner), so it
      // must get the graph as it came. What is stored is what that render makes of it, ids included.
      const settled = settleGraph(graph, false);
      const stored = settled.graph;
      const keepPositions = options.keepPositions === true && isArrangedByHand();
      const savedPositions = keepPositions ? captureCanvasPositions(modeler) : undefined;
      const previousXml = await readXml(modeler);
      // Manual canvas edits exist only in previousXml: reconcile them into the
      // snapshot graph so a later undo restores them and the guard keeps them.
      let previousGraph = await reconcileCanvas({ modeler }, applied.graph(), { applied });
      // A hand-drawn canvas has no stored graph; import it so the replacement still leaves a restore point.
      if (!previousGraph && previousXml) {
        try {
          if (canvasHasDrawing(modeler)) previousGraph = (await importBpmnXml(previousXml, 'canvas.bpmn')).graph;
        } catch {
          /* an unreadable canvas leaves no restore point, as before */
        }
      }
      const hadDrawing = previousGraph !== null || canvasHasDrawing(modeler);
      // The canvas moddle knows only its own target's extension package: a graph of another
      // target gets a new modeler, after the old canvas was read and reconciled above.
      const previousTarget = ensureModelerTarget?.(graphTarget(graph)) ?? null;
      const live = previousTarget === null ? modeler : getModeler();
      if (!live) throw new Error(t('errors.canvasNotReady'));
      // What the old diagram could not keep says nothing about this one; its own render reports anew.
      useAppStore.getState().resetEngineLossy();
      try {
        if (savedPositions) {
          // The position restore moves shapes; it must not become a manual draft.
          await runProgrammaticRender(async () => {
            await renderToModeler(live, graph, target);
            restoreCanvasPositions(live, savedPositions);
            markProgrammaticCanvasXml(await readXml(live));
          });
        } else {
          await renderToModeler(live, graph, target);
        }
      } catch (err) {
        if (previousTarget !== null) {
          // The new modeler is empty: put the old diagram back on a modeler of its own target.
          ensureModelerTarget?.(previousTarget);
          try {
            await getModeler()?.importXML(previousXml ?? emptyBpmnXML);
          } catch {
            /* the caller reports the render failure */
          }
        }
        throw err;
      }
      // Only a successful render leaves a restore point.
      if (options.snapshot !== false) {
        // An empty canvas has no graph to keep; its restore point is the empty state itself.
        if (!previousGraph && !hadDrawing) saveSnapshot(null, null, label, undefined, true);
        else saveSnapshot(previousXml, previousGraph, label);
      }
      applied.commitGraph(stored);
      applied.commitXml(await readXml(live));
      clearRedo();
      followTaskMoves(settled.taskMoves);
      setRichGraph(stored);
      clearCanvasDraft();
      // A fresh layout is the app's again, not the user's; kept positions stay the user's.
      if (!savedPositions) clearArrangedByHand();
      await healIfDiverged(live, stored, applied, 'replace diagram');
    },
    [applied, clearRedo, ensureModelerTarget, getModeler, saveSnapshot, setRichGraph],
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

      const embeddedDmn = extractDecisions(xml);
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
        // The banner the render left is about this file, which is not on the canvas: the error says it.
        useAppStore.getState().setBpmnImportWarnings([]);
        if (err instanceof SemanticValidationError) {
          const shown = err.issues.slice(0, LOSSY_ITEMS_SHOWN).join('; ');
          const issues =
            err.issues.length > LOSSY_ITEMS_SHOWN
              ? t('lossy.more', { items: shown, n: err.issues.length - LOSSY_ITEMS_SHOWN })
              : shown;
          setRenderError(t('errors.importBlocked', { file: fileName, issues }));
        } else {
          const message = err instanceof Error ? err.message : String(err);
          setRenderError(t('errors.importFileFailed', { file: fileName, message }));
        }
        throw err;
      }

      // Decisions the file carries go through the same import as a .dmn file (conversion, "Replace decisions?"). The
      // copy this diagram exported itself is skipped: nothing to replace.
      if (embeddedDmn && loadDmn()?.xml.trim() !== embeddedDmn) {
        const { importDmnText } = await import('@/features/dmn/dmnFiles');
        await importDmnText(embeddedDmn, fileName);
      }

      // The decisions stored for this diagram follow the file's engine, or are kept as they are and the chat says so.
      // After a committed embedded import they already match (null); when it was cancelled, failed or is waiting for
      // the answer, the stored ones still need to follow.
      const decisionsNote = await followImportedTarget(graphTarget(imported.graph));

      // Content of an engine diagram that cannot be written back is engine data lost, and is shown
      // with the rest of it (see engineLossy); every other skipped entry stays as it was.
      const { engine, other } =
        imported.graph.target && imported.graph.target !== 'none'
          ? splitSkipped(imported.skipped)
          : { engine: [], other: imported.skipped };
      reportEngineLossy(
        engine.map((entry) => friendlyImportEntry(entry, imported.graph, imported.skippedNames)),
        imported.graph,
      );
      const otherShown = other.map((entry) => friendlyImportEntry(entry, imported.graph, imported.skippedNames));
      // The user reads the interface language; the history the model gets stays English.
      const summarize = () => {
        const shown = other.map((entry) => friendlyImportEntry(entry, imported.graph, imported.skippedNames));
        return [
          t('chat.importedSummary', {
            file: fileName,
            elements: imported.graph.elements.length,
            flows: imported.graph.flows.length,
          }),
          ...imported.warnings.map(
            (warning) => `${friendlyImportEntry(warning, imported.graph, imported.skippedNames)}.`,
          ),
          decisionsNote ? importedTargetText(decisionsNote) : '',
          other.length
            ? t('chat.skippedSummary', {
                n: other.length,
                items: `${shown.slice(0, 3).join('; ')}${shown.length > 3 ? '; …' : ''}`,
              })
            : '',
        ]
          .filter(Boolean)
          .join(' ');
      };
      const summary = summarize();
      const payload = withLocale('en', summarize);

      if (other.length > 0) {
        const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
        setBpmnImportWarnings([
          ...bpmnImportWarnings,
          ...collapseRepeats(otherShown).map((entry) =>
            t('chat.skippedEntry', { entry }),
          ),
        ]);
      }

      updateMessages((prev) => [
        ...prev,
        { role: 'assistant', display: summary, payload },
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

  // A double click must not start a second load: it would repeat the message and toast,
  // or ask to replace the template that is just landing.
  const loadingTemplateRef = useRef(false);

  // Starts from a bundled template: no model call, so it works without an API key.
  const loadTemplate = useCallback(
    async (templateId: string) => {
      if (loadingTemplateRef.current) return;
      loadingTemplateRef.current = true;
      setError(null);
      setRenderError(null);
      setLastFailedInput(null);
      setCompletion(null);
      useAppStore.getState().setBpmnImportWarnings([]);
      try {
        const graph = adoptPendingTarget(
          getTemplate(templateId, getCurrentLocale()),
          useAppStore.getState().pendingTarget
        );
        const title = graph.process.name;
        // The canvas is lazy: a click right after page load must wait for it.
        const modeler = await waitForModelerOrAbort(getModeler, new AbortController().signal);
        // The empty state shows only without a stored graph, so a drawing here was made by hand
        // and has no snapshot: the confirm is its only protection.
        if (modeler && canvasHasDrawing(modeler)) {
          const ok = await requestConfirmation({
            title: t('dialog.template.title'),
            description: t('dialog.template.body', { title }),
            confirmLabel: t('dialog.template.confirm'),
            cancelLabel: t('common.keepCurrentDiagram'),
            destructive: true,
          });
          if (!ok) return;
        }
        await replaceDiagram(graph, t('snapshot.beforeTemplate', { title }));
        const seeded = await seedTemplateExtras(templateId, getCurrentLocale(), graphTarget(graph));
        const key = templateLoadedKey(seeded);
        const summary = t(key, { title });
        // What the model reads stays English, whatever language the screen is in.
        const payload = withLocale('en', () => t(key, { title }));
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: summary, payload },
        ]);
        notifyCompletion({
          kind: 'diagram-generated',
          title: t('chat.templateTitle'),
          detail: summary,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        recordDiagnostic('error', `Template failed: ${templateId}`, message);
        setRenderError(t('errors.renderFailed', { message }));
      } finally {
        loadingTemplateRef.current = false;
      }
    },
    [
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

  return { importBpmn, replaceDiagram, loadTemplate };
}
