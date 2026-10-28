import { useAppStore } from '@/store/useAppStore';
import {
  buildDiagramXml,
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
  type DiagramTarget,
  type ShapePosition,
} from '@/features/bpmn/canvasSync';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { FALLBACK, describeOp, incrementalApplyEnabled, semanticMismatches } from '@/lib/applyVerify';
import { changedShapeIds } from '@/features/bpmn/highlightChanges';
import { canonical, diffGraphs, sameContainerStructure, type GraphOp } from '@/lib/graphDiff';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { stripForEdit } from '@/lib/richGraphStrip';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import type { RichGraph } from '@/lib/richGraphSchema';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { friendlyIssue, friendlyNormalizeWarning } from '@/lib/friendlyMessages';
import { clearCanvasDraft, markProgrammaticCanvasXml, saveCanvasDraftIfManual } from '@/lib/canvasDraftStorage';
import { changedSummary, describeOps, summarizeOps } from '../opsSummary';
import { t } from '@/i18n';
import { healIfDiverged } from './healIfDiverged';
import type { ApplyOutcome, CanvasSync, SubmitContext } from './types';

// diffGraphs ignores fields that never render (descriptions, roles, goals).
// Those are still real edits, so compare everything the model can edit. The
// model's own summary (`description`) is not content.
function sameEditableContent(a: RichGraph, b: RichGraph): boolean {
  try {
    const key = (g: RichGraph) =>
      canonical(JSON.parse(JSON.stringify({ ...stripForEdit(g), description: '' })));
    return key(a) === key(b);
  } catch {
    return false;
  }
}

// Puts a model result on the canvas: structural review gate, incremental
// apply with verification and rollback, else a full render. A snapshot of the
// pre-edit diagram is saved only once the edit is applied.
export async function applyResult(
  ctx: SubmitContext,
  { prompt, baseGraph, result }: { prompt: string; baseGraph: RichGraph | null; result: RichGraph },
  { applied, saveSnapshot, setRichGraph, clearRedo }: CanvasSync,
): Promise<ApplyOutcome> {
  const { modeler, signal } = ctx;

  // Re-normalize after the repair pass: an incremental apply must never
  // bypass the semantic blocker, and its warnings must stay visible.
  const finalNormalized = normalizeRichGraph(result);
  const finalIssues = validateGraphSemantics(finalNormalized.graph);
  const semanticBlocked = finalIssues.some((issue) => issue.severity === 'error');
  // Cosmetic repairs are logged by buildDiagramXml; visible ones show here.
  const syncWarnings = [
    ...finalNormalized.warnings
      .map((warning) => friendlyNormalizeWarning(warning, result))
      .filter((warning) => warning.visible)
      .map((warning) => warning.text),
    ...finalIssues
      .filter((issue) => issue.severity === 'warning')
      .map((issue) => friendlyIssue(issue, finalNormalized.graph)),
  ];

  // Local approval gate for structural changes. Property-only edits stay
  // frictionless; anything that adds/removes/reconnects asks first.
  const previousGraph = applied.graph();
  const diff = previousGraph ? diffGraphs(previousGraph, result) : null;
  const changed = diff !== null && (diff.ops.length > 0 || diff.containersChanged);
  // An edit that changes nothing must not be reported as "updated". Say so,
  // and write nothing: no history, snapshot, draft or redo change.
  if (baseGraph && diff && !changed && sameEditableContent(baseGraph, result)) {
    const text = t('chat.noChange');
    ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text }]);
    ctx.notify({ kind: 'no-change', title: text });
    return { kind: 'no-change' };
  }
  if (previousGraph && diff) {
    if (diff.structural && changed) {
      const summary = diff.ops.length > 0 ? summarizeOps(diff.ops) : t('ops.containersOnly');
      const ok = await ctx.requestConfirmation({
        title: t('dialog.structural.title'),
        description: t('dialog.structural.body', { summary }),
        details: describeOps(previousGraph, result, diff.ops),
        confirmLabel: t('dialog.structural.confirm'),
        cancelLabel: t('common.keepCurrentDiagram'),
      });
      if (signal.aborted) return { kind: 'cancelled' };
      if (!ok) {
        ctx.updateMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            display: t('chat.structuralDiscarded'),
            payload: t('chat.structuralDiscarded'),
          },
        ]);
        return { kind: 'declined' };
      }
    }
  }

  // Read the pre-edit XML now, but only save the snapshot once the edit
  // is applied: a failed or cancelled edit must not add a restore point.
  const preEditXml = await readXml(modeler);
  if (signal.aborted) return { kind: 'cancelled' };

  let synced = false;
  let canvasReplaced = false;
  let incrementalApplied = false;
  let target: DiagramTarget | undefined;
  // What this edit changed against the graph on the canvas, for highlighting.
  let edit: { base: RichGraph; ops: GraphOp[]; containersChanged: boolean } | null = null;
  const prevGraph = applied.graph();
  if (prevGraph) {
    // The awaits above may have moved the applied graph; then the diff is stale.
    const { ops, containersChanged } =
      prevGraph === previousGraph && diff ? diff : diffGraphs(prevGraph, result);
    edit = { base: prevGraph, ops, containersChanged };
    // Pools, lanes and the process name are outside ops: only a diff with
    // neither is already on the canvas.
    if (ops.length === 0 && !containersChanged) {
      synced = true;
    } else if (!semanticBlocked) {
      // One target for both paths. A build failure is left for
      // renderToModeler to rebuild and report.
      try {
        target = await buildDiagramXml(result);
      } catch (err) {
        target = undefined;
        recordDiagnostic(
          'warn',
          'Target diagram build failed',
          err instanceof Error ? err.message : String(err),
        );
      }
      if (signal.aborted) return { kind: 'cancelled' };
      if (
        incrementalApplyEnabled() &&
        target !== undefined &&
        !containersChanged
      ) {
        // Replay supported element/flow ops in place. Pool/lane changes are
        // excluded, and applyGraphOps still returns false for unsupported
        // cases; those fall back to import. The result is verified against
        // the target graph, and any failure restores the pre-apply canvas.
        const preApplyXml = await readXml(modeler);
        if (signal.aborted) return { kind: 'cancelled' };
        const opList = ops.map(describeOp).join(', ');
        let failure: { code: string; detail: string } | null = null;
        try {
          if (!(await applyGraphOps(modeler, prevGraph, result, ops, target.xml))) {
            failure = { code: FALLBACK.unsupported, detail: `ops: ${opList}` };
          } else {
            const liveXml = await readXml(modeler);
            // An unreadable canvas cannot be verified, so it counts as a mismatch.
            const mismatches =
              liveXml === null
                ? ['live canvas unreadable']
                : await semanticMismatches(liveXml, result);
            if (mismatches.length > 0) {
              failure = {
                code: FALLBACK.mismatch,
                detail: `ops: ${opList}; differences: ${mismatches.join(', ')}`,
              };
            }
          }
        } catch (err) {
          failure = {
            code: FALLBACK.threw,
            detail: `ops: ${opList}; ${err instanceof Error ? err.message : String(err)}`,
          };
        }
        if (failure) {
          // applyGraphOps may have mutated the canvas before failing.
          // Skip the re-import when nothing changed, so the command stack and
          // viewport survive.
          if (preApplyXml !== null && (await readXml(modeler)) !== preApplyXml) {
            try {
              await modeler.importXML(preApplyXml);
            } catch {
              // The full path below rebuilds the canvas anyway.
            }
          }
          recordDiagnostic(
            'warn',
            'Incremental apply fallback',
            `${failure.code}: ${failure.detail}`,
          );
        } else {
          synced = true;
          incrementalApplied = true;
          markProgrammaticCanvasXml(await readXml(modeler));
          canvasReplaced = true;
        }
      }
    }
  }
  if (!synced) {
    const liveXml = await readXml(modeler);
    const prevXml = applied.xml();
    const discardConfirm = prevXml !== null && liveXml !== null && liveXml !== prevXml;
    // Renames re-render but move nothing, so positions survive them.
    const preservePositions = prevGraph !== null && sameContainerStructure(prevGraph, result);
    if (discardConfirm) {
      const ok = await ctx.requestConfirmation({
        title: preservePositions ? t('dialog.preserve.title') : t('dialog.discardEdits.title'),
        description: preservePositions ? t('dialog.preserve.body') : t('dialog.discard.body'),
        details: preservePositions
          ? [t('dialog.preserve.detail')]
          : [t('dialog.discard.detail')],
        confirmLabel: preservePositions
          ? t('dialog.preserve.confirm')
          : t('dialog.discard.confirm'),
        cancelLabel: t('dialog.keepManual'),
        destructive: !preservePositions,
      });
      if (signal.aborted) return { kind: 'cancelled' };
      if (!ok) return { kind: 'failed', renderError: t('errors.manualKept') };
    }
    if (signal.aborted) return { kind: 'cancelled' };
    const savedPositions = preservePositions
      ? captureCanvasPositions(modeler)
      : new Map<string, ShapePosition>();
    try {
      await renderToModeler(modeler, result, target);
      restoreCanvasPositions(modeler, savedPositions);
      canvasReplaced = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { kind: 'failed', renderError: t('errors.renderFailed', { message: msg }) };
    }
  }

  if (previousGraph && changed) {
    saveSnapshot(preEditXml, previousGraph, prompt);
  }
  if (canvasReplaced) {
    applied.commitGraph(result);
    const lastXml = await readXml(modeler);
    if (lastXml) applied.commitXml(lastXml);
  }
  // Base the history on what the app already has: the model's own
  // editHistory is advisory and may shrink between rounds.
  const history = baseGraph?.meta.editHistory ?? result.meta.editHistory;
  const nextGraph = appendEditEntry(
    { ...result, meta: { ...result.meta, editHistory: history } },
    {
      timestamp: new Date().toISOString(),
      prompt,
      summary: result.description,
    },
  );
  setRichGraph(nextGraph);
  // A divergence is healed from the stored graph before success is shown.
  if (canvasReplaced) await healIfDiverged(modeler, nextGraph, applied, 'apply');

  if (incrementalApplied && syncWarnings.length > 0) {
    const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
    setBpmnImportWarnings([
      ...bpmnImportWarnings,
      ...syncWarnings.filter((warning) => !bpmnImportWarnings.includes(warning)),
    ]);
  }

  if (canvasReplaced) {
    clearCanvasDraft();
  } else {
    // Only an edit that never renders (descriptions, roles) leaves the canvas
    // alone. It must not invalidate a manual draft by advancing the graph
    // revision, so rebase the draft.
    const lastXml = await readXml(modeler);
    if (lastXml) saveCanvasDraftIfManual(lastXml, nextGraph.meta.updatedAt);
  }

  // A new applied edit makes the restore-undo state stale.
  clearRedo();
  ctx.updateMessages((prev) => [
    ...prev,
    { role: 'assistant', display: result.description, payload: result.description },
  ]);
  ctx.notify({
    kind: baseGraph ? 'diagram-updated' : 'diagram-generated',
    title: baseGraph ? t('chat.updated') : t('chat.generated'),
    detail: result.description,
  });
  if (!edit) return { kind: 'applied', changedIds: [] };
  return {
    kind: 'applied',
    changedIds: changedShapeIds(edit.base, result, edit.ops),
    changedSummary: changedSummary(edit.base, result, edit.ops, edit.containersChanged),
  };
}
