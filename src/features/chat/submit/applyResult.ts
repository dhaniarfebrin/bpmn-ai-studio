import { useAppStore } from '@/store/useAppStore';
import { canvasHasDrawing } from '@/features/bpmn/canvasHasDrawing';
import {
  buildDiagramXml,
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
  type DiagramTarget,
  type ShapePosition,
} from '@/features/bpmn/canvasSync';
import { incrementalApplyEnabled } from '@/lib/applyVerify';
import { changedShapeIds } from '@/features/bpmn/highlightChanges';
import { diffGraphs, isInsertionOnly, sameContainerStructure, sameEditableContent, type GraphOp } from '@/lib/graphDiff';
import { settleGraph } from '@/lib/settleGraph';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import type { RichGraph } from '@/lib/richGraphSchema';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { releaseHeldEngineLossy } from '@/store/engineLossyReport';
import { collapseRepeats, friendlyIssue, friendlyNormalizeWarning } from '@/lib/friendlyMessages';
import {
  clearCanvasDraft,
  markProgrammaticCanvasXml,
  runProgrammaticRender,
  saveCanvasDraftIfManual,
} from '@/lib/canvasDraftStorage';
import { clearArrangedByHand, isArrangedByHand } from '@/lib/arrangedByHand';
import {
  createdElementIds,
  isStructuralEdit,
  layoutRegressions,
  needsFreshLayout,
  restructuredIds,
} from '@/lib/layoutPolicy';
import { nudgeNewShapes } from '@/lib/applyGraphOps/nudgeShapes';
import { changedSummary, describeChanges, describeOps, newDiagramReview, summarizeOps } from '../opsSummary';
import { DECLINED_PAYLOAD, NO_CHANGE_PAYLOAD, appliedPayload } from '../conversationContext';
import { t } from '@/i18n';
import { followTaskMoves } from '@/features/forms/followTaskMoves';
import { healIfDiverged } from './healIfDiverged';
import { replayOps } from './replayOps';
import type { ApplyOutcome, CanvasSync, SubmitContext } from './types';

// Puts a model result on the canvas: structural review gate, incremental
// apply with verification and rollback, else a full render. A snapshot of the
// pre-edit diagram is saved only once the edit is applied.
// Layout policy: a structural edit on a diagram the user never arranged by hand
// gets a fresh auto-layout. On an arranged one the positions are kept, unless the
// edit would add an overlap or an edge through a shape; then it is laid out afresh too.
export async function applyResult(
  ctx: SubmitContext,
  {
    prompt,
    baseGraph: rawBase,
    result: modelResult,
    manualEditsSynced = false,
    skipReview = false,
  }: {
    prompt: string;
    baseGraph: RichGraph | null;
    result: RichGraph;
    // True when the live canvas's manual edits were read into baseGraph before the model call.
    manualEditsSynced?: boolean;
    // An interview answer: the question already told the user what it adds, so no review dialog.
    skipReview?: boolean;
  },
  { applied, saveSnapshot, setRichGraph, clearRedo }: CanvasSync,
): Promise<ApplyOutcome> {
  const { modeler, signal } = ctx;

  // Re-normalize after the repair pass: an incremental apply must never
  // bypass the semantic blocker, and its warnings must stay visible.
  // The canvas is drawn from the normalized graph, so that one is also what is diffed, stored and
  // committed: a raw result would name a renamed element differently from the canvas.
  const settled = settleGraph(modelResult);
  const result = settled.graph;
  // What is on the canvas and in the store before this edit may still be a raw graph (saved by an older
  // build). Both sides of a diff must be repaired alike, or a repair would show up as the assistant's change.
  const repaired = new Map<RichGraph, RichGraph>();
  const repairedOf = (graph: RichGraph | null): RichGraph | null => {
    if (!graph) return null;
    const known = repaired.get(graph) ?? settleGraph(graph).graph;
    repaired.set(graph, known);
    return known;
  };
  const baseGraph = repairedOf(rawBase);
  // buildDiagramXml logs these for a graph it repairs; the graph it gets now has nothing left to repair.
  if (settled.warnings.length > 0) {
    recordDiagnostic('info', 'Auto-fixed', settled.warnings.map((warning) => warning.message).join('; '));
  }
  const finalIssues = validateGraphSemantics(result);
  const semanticBlocked = finalIssues.some((issue) => issue.severity === 'error');
  // Cosmetic repairs are logged by buildDiagramXml; visible ones show here. A full render sees none of
  // them (its input is already repaired), so they are kept apart to be added after it.
  const normalizeNotes = settled.warnings
    .map((warning) => friendlyNormalizeWarning(warning, modelResult))
    .filter((warning) => warning.visible)
    .map((warning) => warning.text);
  const syncWarnings = [
    ...normalizeNotes,
    ...finalIssues
      .filter((issue) => issue.severity === 'warning')
      .map((issue) => friendlyIssue(issue, result)),
  ];

  // Local approval gate for structural changes. Property-only edits stay
  // frictionless; anything that adds/removes/reconnects asks first.
  const previousGraph = repairedOf(applied.graph());
  const diff = previousGraph ? diffGraphs(previousGraph, result) : null;
  const changed = diff !== null && (diff.ops.length > 0 || diff.containersChanged);
  // An edit that changes nothing must not be reported as "updated". Say so,
  // and write nothing: no history, snapshot, draft or redo change.
  if (baseGraph && diff && !changed && sameEditableContent(baseGraph, result)) {
    const text = t('chat.noChange');
    ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: NO_CHANGE_PAYLOAD }]);
    ctx.notify({ kind: 'no-change', title: text });
    return { kind: 'no-change' };
  }
  if (previousGraph && diff) {
    // An interview answer grows the diagram: the question already said what it adds. Only a pure insertion skips the
    // dialog; anything that removes or changes what was there, or breaks an old connection, still asks first.
    if (diff.structural && changed && !(skipReview && isInsertionOnly(previousGraph, result, diff))) {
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
            payload: DECLINED_PAYLOAD,
          },
        ]);
        return { kind: 'declined' };
      }
    }
  }

  // Read the pre-edit XML now, but only save the snapshot once the edit
  // is applied: a failed or cancelled edit must not add a restore point.
  const preEditXml = await readXml(modeler);
  const preEditHadDrawing = previousGraph !== null || canvasHasDrawing(modeler);
  if (signal.aborted) return { kind: 'cancelled' };

  let synced = false;
  let canvasReplaced = false;
  let incrementalApplied = false;
  const arranged = isArrangedByHand();
  let structural = false;
  // Positions are not kept: the edit needs a fresh layout.
  let fresh = false;
  // The kept positions did not fit the edit, so the layout was redone.
  let tidied = false;
  // The fresh layout on offer is only the simple fallback grid: the kept positions stay, whatever they look like.
  let gridOnly = false;
  // Whether the canvas now has an issue that the pre-edit canvas lacked.
  const regressed = async () => (await layoutRegressions(preEditXml, await readXml(modeler))).length > 0;
  let target: DiagramTarget | undefined;
  // What this edit changed against the graph on the canvas, for highlighting.
  let edit: { base: RichGraph; ops: GraphOp[]; containersChanged: boolean } | null = null;
  const prevGraph = repairedOf(applied.graph());
  if (prevGraph) {
    // The awaits above may have moved the applied graph; then the diff is stale.
    const { ops, containersChanged } =
      prevGraph === previousGraph && diff ? diff : diffGraphs(prevGraph, result);
    edit = { base: prevGraph, ops, containersChanged };
    // A pool or lane rename moves nothing, so only changed container structure counts.
    structural = isStructuralEdit(ops, !sameContainerStructure(prevGraph, result));
    fresh = needsFreshLayout(arranged, structural);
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
      // A fresh layout that is only the simple fallback grid is worse than the positions on the canvas.
      if (target && !target.laidOut) {
        fresh = false;
        gridOnly = true;
      }
      if (
        incrementalApplyEnabled() &&
        target !== undefined &&
        !containersChanged &&
        !fresh
      ) {
        // Replay supported element/flow ops in place. Pool/lane changes are
        // excluded, and applyGraphOps still returns false for unsupported
        // cases; those fall back to import. The result is verified against
        // the target graph, and any failure restores the pre-apply canvas.
        const preApplyXml = await readXml(modeler);
        if (signal.aborted) return { kind: 'cancelled' };
        const failure = await replayOps(modeler, prevGraph, result, ops, target.xml, preApplyXml);
        if (failure) {
          recordDiagnostic(
            'warn',
            'Incremental apply fallback',
            `${failure.code}: ${failure.detail}`,
          );
        } else {
          synced = true;
          incrementalApplied = true;
          canvasReplaced = true;
          // Kept positions that no longer fit: lay the diagram out afresh below (the grid is no fix).
          if (structural && !gridOnly && (await regressed())) {
            synced = false;
            incrementalApplied = false;
            tidied = true;
            fresh = true;
          }
        }
      }
    }
  }
  if (!synced) {
    const liveXml = await readXml(modeler);
    const prevXml = applied.xml();
    // After a tidy the incremental edit changed the canvas; those changes are not manual edits.
    // Manual edits already read into the graph lose nothing on a diagram nobody arranged:
    // only hand-made positions (arranged) or edits that never synced need the warning.
    const discardConfirm =
      !tidied &&
      prevXml !== null &&
      liveXml !== null &&
      liveXml !== prevXml &&
      (arranged || !manualEditsSynced);
    // Renames re-render but move nothing, so positions survive them.
    const keepPositions = !fresh && prevGraph !== null && sameContainerStructure(prevGraph, result);
    // The user chose to keep positions: a misfit then moves only the new shapes, never re-lays out.
    const preserveChosen = discardConfirm && keepPositions;
    if (discardConfirm) {
      const ok = await ctx.requestConfirmation({
        title: keepPositions ? t('dialog.preserve.title') : t('dialog.discardEdits.title'),
        description: keepPositions ? t('dialog.preserve.body') : t('dialog.discard.body'),
        details: keepPositions
          ? [t('dialog.preserve.detail')]
          : [t('dialog.discard.detail')],
        confirmLabel: keepPositions
          ? t('dialog.preserve.confirm')
          : t('dialog.discard.confirm'),
        cancelLabel: t('dialog.keepManual'),
        destructive: !keepPositions,
      });
      if (signal.aborted) return { kind: 'cancelled' };
      if (!ok) return { kind: 'failed', renderError: t('errors.manualKept') };
    }
    if (signal.aborted) return { kind: 'cancelled' };
    const savedPositions = keepPositions
      ? captureCanvasPositions(modeler)
      : new Map<string, ShapePosition>();
    try {
      // The position restore moves shapes; it must not become a manual draft.
      await runProgrammaticRender(async () => {
        await renderToModeler(modeler, result, target);
        restoreCanvasPositions(modeler, savedPositions, new Set(restructuredIds(edit?.ops ?? [])));
        // The grid put the new shapes without regard to the kept ones; a fresh grid is no fix, so move them.
        if ((gridOnly || preserveChosen) && keepPositions && structural && (await regressed())) {
          nudgeNewShapes(modeler, createdElementIds(edit?.ops ?? []));
        }
        markProgrammaticCanvasXml(await readXml(modeler));
      });
      if (!gridOnly && !preserveChosen && keepPositions && structural && (await regressed())) {
        await renderToModeler(modeler, result, target);
        tidied = true;
      }
      // Without kept positions the layout is the app's again.
      if (!keepPositions || tidied) clearArrangedByHand();
      canvasReplaced = true;
    } catch (err) {
      // The raw text can name internals; the user gets a plain sentence and the diagnostics get the detail.
      recordDiagnostic('error', 'Render failed', err instanceof Error ? err.message : String(err));
      return { kind: 'failed', renderError: t('errors.renderFailedGeneric') };
    }
  }

  if (previousGraph && changed) {
    // The edit may have laid the diagram out afresh; the snapshot keeps the flag the canvas had before.
    saveSnapshot(preEditXml, previousGraph, prompt, arranged);
  } else if (!previousGraph && canvasReplaced && !preEditHadDrawing) {
    // The first diagram on an empty canvas: Undo goes back to the empty canvas.
    saveSnapshot(null, null, prompt, arranged, true);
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
  // Forms of User Tasks that took another id follow them in the same step as the graph.
  followTaskMoves(settled.taskMoves);
  setRichGraph(nextGraph);
  // The edit is on the canvas: what it had to drop of the engine data is now the user's to see.
  releaseHeldEngineLossy(nextGraph);
  // A divergence is healed from the stored graph before success is shown.
  if (canvasReplaced) await healIfDiverged(modeler, nextGraph, applied, 'apply');

  // The incremental path leaves the list as it was, so it takes every note; a full render has set the
  // semantic ones itself and only lacks the repairs.
  const notes = incrementalApplied ? syncWarnings : canvasReplaced ? collapseRepeats(normalizeNotes) : [];
  if (notes.length > 0) {
    const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
    setBpmnImportWarnings([
      ...bpmnImportWarnings,
      ...notes.filter((warning) => !bpmnImportWarnings.includes(warning)),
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
  const summary = edit
    ? changedSummary(edit.base, result, edit.ops, edit.containersChanged)
    : undefined;
  // The reader sees the description plus the change list; the model is told what changed.
  const changes = edit ? describeChanges(edit.base, result, edit.ops, edit.containersChanged) : [];
  // A new diagram has no change list: its review line goes in the reply itself.
  const review = edit ? null : newDiagramReview(result);
  const reply = [result.description, review].filter(Boolean).join('\n');
  ctx.updateMessages((prev) => [
    ...prev,
    {
      role: 'assistant',
      display: tidied ? `${reply}\n${t('chat.layoutTidied')}`.trim() : reply,
      payload: appliedPayload(summary, result.description),
      ...(changes.length > 0 && { changes }),
    },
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
    changedSummary: summary,
  };
}
