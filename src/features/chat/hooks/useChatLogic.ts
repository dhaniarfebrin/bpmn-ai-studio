import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  analyzeRichGraph,
  analyzeRichGraphFromImage,
  determineIntent,
  editRichGraph,
  explainRichGraph,
  proposeGraphOps,
  repairRichGraph,
} from '@/lib/llmTransport';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter, getProviderDisplayName } from '@/lib/providers';
import { friendlyProviderError } from '@/lib/providerErrors';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import {
  buildDiagramXml,
  captureCanvasPositions,
  fitCanvas,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
  type DiagramTarget,
  type ModelerLike,
  type ShapePosition,
} from '@/features/bpmn/canvasSync';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { FALLBACK, describeOp, incrementalApplyEnabled, semanticMismatches } from '@/lib/applyVerify';
import { diffGraphs, sameContainers } from '@/lib/graphDiff';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { alignContainerIds } from '@/lib/containerIds';
import { applyGraphEditPlan } from '@/lib/richGraphOps';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { BpmnImportError, importBpmnXml, type BpmnImportResult } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { friendlyNormalizeWarning, withElementNames } from '@/lib/friendlyMessages';
import {
  clearCanvasDraft,
  loadCanvasDraft,
  markProgrammaticCanvasXml,
  saveCanvasDraftIfManual,
} from '@/lib/canvasDraftStorage';
import {
  countGraphSnapshots,
  getLatestGraphSnapshot,
  pushGraphSnapshot,
  removeLatestGraphSnapshot,
} from '@/lib/graphSnapshotStorage';
import type { ChatMessage, CompletionNotice } from '../types';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import { loadChatMessages, saveChatMessages } from '../chatHistoryStorage';
import { describeOps, summarizeOps } from '../opsSummary';
import { readImageFile, validateImageFile, type ImageAttachment } from '../imageAttachment';

const OPS_EDIT_ENABLED = import.meta.env.VITE_OPS_EDIT !== 'false';

const QUESTION_RE =
  /\b(what|why|how|explain|describe|who|when|where|which|apa|mengapa|kenapa|bagaimana|jelaskan|siapa|kapan|di mana)\b/i;

const MODELER_POLL_MS = 50;
const MODELER_WAIT_MS = 10_000;

// The canvas is lazy: a prompt sent right after load must wait for it.
async function waitForModelerOrAbort<T>(get: () => T | null, signal: AbortSignal): Promise<T | null> {
  for (let waited = 0; !get() && !signal.aborted && waited < MODELER_WAIT_MS; waited += MODELER_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MODELER_POLL_MS));
  }
  return get();
}

function looksLikeQuestion(prompt: string): boolean {
  return prompt.includes('?') || QUESTION_RE.test(prompt);
}

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChatMessages);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<ImageAttachment | null>(null);
  const elementCountRef = useRef(0);
  const progressOverrideRef = useRef<string | null>(null);
  const [snapshotCount, setSnapshotCount] = useState(() => countGraphSnapshots());
  const [canRedo, setCanRedo] = useState(false);
  // One restored-from state is enough to undo a restore.
  const redoRef = useRef<{ graph: RichGraph; xml: string | null; label: string } | null>(null);
  const [completion, setCompletion] = useState<CompletionNotice | null>(null);
  const completionIdRef = useRef(0);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const confirmIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const notifyCompletion = useCallback(
    (notice: Omit<CompletionNotice, 'id'>) => {
      completionIdRef.current += 1;
      setCompletion({ ...notice, id: completionIdRef.current });
    },
    [],
  );

  const dismissCompletion = useCallback(() => setCompletion(null), []);

  const updateMessages = useCallback((updater: (prev: ChatMessage[]) => ChatMessage[]) => {
    setMessages((prev) => {
      const next = updater(prev);
      saveChatMessages(next);
      return next;
    });
  }, []);

  const requestConfirmation = useCallback(
    (request: Omit<ConfirmRequest, 'id'>) =>
      new Promise<boolean>((resolve) => {
        confirmResolverRef.current?.(false);
        confirmIdRef.current += 1;
        confirmResolverRef.current = resolve;
        setConfirmRequest({ ...request, id: `confirm-${confirmIdRef.current}` });
      }),
    [],
  );

  const resolveConfirmation = useCallback((confirmed: boolean) => {
    const resolve = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmRequest(null);
    resolve?.(confirmed);
  }, []);

  useEffect(
    () => () => {
      confirmResolverRef.current?.(false);
      confirmResolverRef.current = null;
    },
    [],
  );

  const { getModeler, setBpmnImporter } = useBpmnModeler();
  // The graph the canvas currently shows; only updated when the modeler is in sync.
  const appliedGraphRef = useRef<RichGraph | null>(null);
  // XML last written by us; a mismatch means the user edited the canvas manually.
  const appliedXmlRef = useRef<string | null>(null);

  const isConfigured = useAppStore((state) => state.isConfigured);
  const provider = useAppStore((state) => state.provider);
  const storedModels = useAppStore((state) => state.availableModels);
  const routerModels = useAppStore((state) => state.routerModels);
  const richGraph = useAppStore((state) => state.richGraph);
  const setRichGraph = useAppStore((state) => state.setRichGraph);

  const saveSnapshot = useCallback((xml: string | null, graph: RichGraph | null, label: string) => {
    if (!xml || !graph) return;
    setSnapshotCount(pushGraphSnapshot({ graph, xml, label }));
  }, []);

  // Reset clears the stored graph. Drop everything that described the old
  // session, but keep snapshots: restore must still work after a reset.
  const previousRichGraphRef = useRef(richGraph);
  useEffect(() => {
    if (previousRichGraphRef.current && !richGraph) {
      appliedGraphRef.current = null;
      appliedXmlRef.current = null;
      redoRef.current = null;
      setCanRedo(false);
      setLastFailedInput(null);
      setError(null);
      setRenderError(null);
      updateMessages(() => []);
    }
    previousRichGraphRef.current = richGraph;
  }, [richGraph, updateMessages]);

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);

  const availableModels = useMemo(() => {
    if (provider === 'router') return routerModels;
    return storedModels.length > 0 ? storedModels : fallbackModels[provider];
  }, [provider, storedModels, routerModels]);

  // DeepSeek presets are fixed, so only the fetchable providers can be stale.
  const modelsFromFallback =
    storedModels.length === 0 &&
    (provider === 'openai' || provider === 'anthropic' || provider === 'gemini');

  // Prefer the provider's freshly fetched list over a hardcoded model id that
  // may already be retired.
  const defaultModel = useMemo(
    () => availableModels[0]?.id ?? currentAdapter.defaultModel,
    [availableModels, currentAdapter],
  );

  // Do not keep a model id from another provider in the prompt; fall back to
  // the provider's default instead of sending an incompatible model.
  const effectiveSelectedModel = availableModels.some((model) => model.id === selectedModel)
    ? selectedModel
    : '';

  // Boot-time: render persisted richGraph into modeler once available.
  useEffect(() => {
    if (!richGraph) return;
    let cancelled = false;
    const waitForModeler = async () => {
      // Modeler may not be ready on first tick.
      for (let i = 0; i < 20 && !cancelled; i++) {
        const modeler = getModeler();
        if (modeler) return modeler;
        await new Promise((r) => setTimeout(r, 50));
      }
      return null;
    };
    const tryRender = async () => {
      // A StrictMode remount destroys the first modeler mid-import; retry on
      // whatever modeler is current instead of leaving an empty canvas.
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        const modeler = await waitForModeler();
        if (!modeler || cancelled) return;
        try {
          const draftXml = loadCanvasDraft(richGraph.meta.updatedAt);
          await renderToModeler(modeler, richGraph);
          let baselineXml = await readXml(modeler);

          // The canonical render is the app-written baseline. Restoring the
          // draft on top keeps manual geometry while dirty detection still
          // compares against this baseline.
          if (draftXml && draftXml !== baselineXml) {
            try {
              await modeler.importXML(draftXml);
              fitCanvas(modeler);
            } catch {
              clearCanvasDraft();
              await renderToModeler(modeler, richGraph);
              baselineXml = await readXml(modeler);
            }
          }

          appliedGraphRef.current = richGraph;
          appliedXmlRef.current = baselineXml;
          return;
        } catch (err) {
          console.warn('Failed to render persisted RichGraph:', err);
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    };
    void tryRender();
    return () => {
      cancelled = true;
    };
    // Only run on mount — persisted state loaded once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRetry = () => {
    if (!lastFailedInput) return;
    setInput(lastFailedInput);
    setLastFailedInput(null);
    setRenderError(null);
  };

  const attachImage = useCallback(async (file: File) => {
    const problem = validateImageFile(file);
    if (problem) {
      setRenderError(problem);
      return;
    }
    try {
      setAttachment(await readImageFile(file));
      setRenderError(null);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const removeAttachment = useCallback(() => setAttachment(null), []);

  // Replace the whole diagram: render, snapshot the old one, then re-sync the refs and store.
  const replaceDiagram = useCallback(
    async (graph: RichGraph, label: string) => {
      const modeler = getModeler();
      if (!modeler) throw new Error('Canvas is not ready');
      const previousXml = await readXml(modeler);
      const previousGraph = appliedGraphRef.current;
      await renderToModeler(modeler, graph);
      // Only a successful render leaves a restore point.
      saveSnapshot(previousXml, previousGraph, label);
      appliedGraphRef.current = graph;
      appliedXmlRef.current = await readXml(modeler);
      redoRef.current = null;
      setCanRedo(false);
      setRichGraph(graph);
      clearCanvasDraft();
    },
    [getModeler, saveSnapshot, setRichGraph],
  );

  const importBpmn = useCallback(
    async (xml: string, fileName: string) => {
      const modeler = getModeler();
      if (!modeler) throw new Error('Canvas is not ready');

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
        setRenderError(`Import failed: ${details}`);
        throw err;
      }

      const liveXml = await readXml(modeler);
      const previousXml = appliedXmlRef.current;
      if (previousXml && liveXml && liveXml !== previousXml) {
        const ok = await requestConfirmation({
          title: 'Discard manual canvas edits?',
          description: `Importing ${fileName} will replace the current diagram and any manual edits.`,
          details: ['The file itself is not modified. This only replaces the canvas and stored graph.'],
          confirmLabel: 'Discard and import',
          cancelLabel: 'Keep current diagram',
          destructive: true,
        });
        if (!ok) throw new Error('Import cancelled. Manual canvas edits were kept.');
      }

      try {
        await replaceDiagram(imported.graph, `Before importing ${fileName}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setRenderError(`Failed to import ${fileName}: ${message}`);
        throw err;
      }

      const skippedSummary = imported.skipped.length
        ? `Skipped ${imported.skipped.length}: ${imported.skipped.slice(0, 3).join('; ')}${
            imported.skipped.length > 3 ? '; …' : ''
          }`
        : '';
      const summary = [
        `Imported ${fileName}: ${imported.graph.elements.length} elements, ${imported.graph.flows.length} flows.`,
        ...imported.warnings,
        skippedSummary,
      ]
        .filter(Boolean)
        .join(' ');

      if (imported.skipped.length > 0) {
        const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
        setBpmnImportWarnings([
          ...bpmnImportWarnings,
          ...imported.skipped.map((entry) => `Skipped: ${withElementNames(entry, imported.graph)}`),
        ]);
      }

      updateMessages((prev) => [
        ...prev,
        { role: 'assistant', display: summary, payload: summary },
      ]);
      notifyCompletion({
        kind: 'import',
        title: imported.skipped.length > 0 ? 'BPMN imported with skipped items' : 'BPMN imported',
        detail: summary,
      });
    },
    [getModeler, notifyCompletion, replaceDiagram, requestConfirmation, updateMessages],
  );

  useEffect(() => {
    setBpmnImporter(importBpmn);
    return () => setBpmnImporter(null);
  }, [importBpmn, setBpmnImporter]);

  // One bounded repair pass when deterministic validation would block the
  // render. The error text is fed back verbatim; a second failure falls
  // through to the normal blocker so the user sees the real issue.
  const repairIfInvalid = async (
    graph: RichGraph,
    prompt: string,
    modelToUse: string,
    signal: AbortSignal,
  ): Promise<RichGraph> => {
    const semanticErrors = validateGraphSemantics(normalizeRichGraph(graph).graph).filter(
      (issue) => issue.severity === 'error',
    );
    if (semanticErrors.length === 0) return graph;
    elementCountRef.current = 0;
    progressOverrideRef.current = 'fixing semantic errors...';
    setProgress(progressOverrideRef.current);
    try {
      return await repairRichGraph(
        graph,
        semanticErrors.map((issue) => issue.message),
        prompt,
        modelToUse,
        { signal },
      );
    } catch (err) {
      if (signal.aborted) throw err;
      // Keep the original result; renderToModeler will show the errors.
      return graph;
    } finally {
      progressOverrideRef.current = null;
    }
  };

  const onSubmit = async (onFocusInput?: () => void) => {
    if ((!input.trim() && !attachment) || !isConfigured || isLoading) return;
    if (attachment && !currentAdapter.supportsImages) {
      setRenderError('This provider does not accept images.');
      return;
    }

    const prompt = input.trim();
    const image = attachment;

    const shown = image ? `${prompt} [image: ${image.name}]`.trim() : prompt;
    const userMessage: ChatMessage = { role: 'user', display: shown, payload: shown };
    updateMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);
    setCompletion(null);
    useAppStore.getState().setBpmnImportWarnings([]);
    setProgress('0s');
    elementCountRef.current = 0;
    progressOverrideRef.current = null;
    const onProgress = ({ elements }: { elements: number }) => {
      elementCountRef.current = elements;
    };

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (progressOverrideRef.current) return;
      const seconds = `${Math.floor((Date.now() - startedAt) / 1000)}s`;
      const count = elementCountRef.current;
      setProgress(count > 0 ? `${seconds} · ${count} elements` : seconds);
    }, 1000);

    try {
      const modelToUse = effectiveSelectedModel.trim() || defaultModel;
      if (provider === 'router' && !modelToUse) {
        setRenderError('Select a model in the dropdown or add one in Settings.');
        setIsLoading(false);
        return;
      }

      const modeler = await waitForModelerOrAbort(getModeler, controller.signal);
      if (controller.signal.aborted) return;
      if (!modeler) {
        setRenderError('Canvas is not ready. Reload the page and try again.');
        setLastFailedInput(prompt);
        return;
      }

      if (image) {
        // The image replaces the diagram, so it never goes through the edit path.
        if (richGraph) {
          const ok = await requestConfirmation({
            title: 'Replace the current diagram with the image?',
            description:
              'The diagram generated from the image replaces the current diagram and any manual edits.',
            details: ['A snapshot is saved first, so you can restore the previous diagram.'],
            confirmLabel: 'Replace diagram',
            cancelLabel: 'Keep current diagram',
            destructive: true,
          });
          if (controller.signal.aborted) return;
          if (!ok) {
            const note = 'Image discarded. The diagram was not modified.';
            updateMessages((prev) => [...prev, { role: 'assistant', display: note, payload: note }]);
            return;
          }
        }
        const drafted = await analyzeRichGraphFromImage(image, prompt, modelToUse, {
          signal: controller.signal,
          onProgress,
        });
        const generated = await repairIfInvalid(drafted, prompt, modelToUse, controller.signal);
        if (controller.signal.aborted) return;
        const graph = appendEditEntry(
          { ...generated, meta: { ...generated.meta, editHistory: [] } },
          {
            timestamp: new Date().toISOString(),
            prompt: shown,
            summary: generated.description,
          },
        );
        try {
          await replaceDiagram(graph, `Before generating from ${image.name}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setRenderError(`Failed to render diagram: ${msg}`);
          setLastFailedInput(prompt);
          return;
        }
        setAttachment(null);
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: graph.description, payload: graph.description },
        ]);
        notifyCompletion({
          kind: 'diagram-generated',
          title: 'BPMN diagram generated',
          detail: graph.description,
        });
        return;
      }

      // Manual canvas edits exist only as XML. Re-import the live canvas so the
      // model edits what the user sees, and so a later save keeps those edits.
      let baseGraph: RichGraph | null = richGraph;
      if (richGraph && appliedXmlRef.current) {
        const liveXml = await readXml(modeler);
        if (liveXml && liveXml !== appliedXmlRef.current) {
          try {
            const live = await importBpmnXml(liveXml, 'canvas.bpmn');
            const aligned = alignContainerIds(live.graph, richGraph);
            // The live canvas carries no edit history; keep the stored one.
            baseGraph = { ...aligned, meta: richGraph.meta };
            // appliedXmlRef stays on the app-written baseline so a destructive
            // fallback still warns about manual geometry.
            appliedGraphRef.current = baseGraph;
            if (live.skipped.length > 0) {
              const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
              setBpmnImportWarnings([
                ...bpmnImportWarnings,
                `Manual canvas items outside the supported subset stay out of the AI context: ${live.skipped
                  .slice(0, 3)
                  .map((entry) => withElementNames(entry, live.graph))
                  .join('; ')}`,
              ]);
              recordDiagnostic(
                'warn',
                'Manual canvas sync skipped items',
                live.skipped.join('; '),
              );
            }
          } catch (err) {
            recordDiagnostic(
              'warn',
              'Manual canvas sync failed',
              err instanceof Error ? err.message : String(err),
            );
          }
        }
      }

      // Questions about an existing diagram should not mutate it. Only route
      // question-shaped prompts through the classifier, so edit commands keep
      // their single model call.
      let intent: 'modify' | 'talk' = 'modify';
      if (baseGraph && looksLikeQuestion(prompt)) {
        try {
          intent = await determineIntent(prompt, baseGraph, modelToUse, {
            signal: controller.signal,
          });
        } catch (err) {
          if (controller.signal.aborted) throw err;
          // Router failure must not block the edit path.
        }
      }
      if (intent === 'talk' && baseGraph) {
        const answer = await explainRichGraph(baseGraph, prompt, modelToUse, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: answer, payload: answer },
        ]);
        notifyCompletion({ kind: 'answer', title: 'Answer ready', detail: answer });
        return;
      }

      const fullEdit = () =>
        editRichGraph(baseGraph as RichGraph, prompt, modelToUse, {
          signal: controller.signal,
          onProgress,
        });

      let result: RichGraph;
      if (!baseGraph) {
        result = await analyzeRichGraph(prompt, modelToUse, {
          signal: controller.signal,
          onProgress,
        });
      } else if (OPS_EDIT_ENABLED) {
        try {
          const plan = await proposeGraphOps(baseGraph, prompt, modelToUse, {
            signal: controller.signal,
          });
          result = plan.needsFullGraph
            ? await fullEdit()
            : applyGraphEditPlan(baseGraph, plan);
        } catch (err) {
          if (controller.signal.aborted) throw err;
          // Invalid ops, a structural request or a provider failure falls back
          // to the full-state edit path. The plan is never partially applied.
          result = await fullEdit();
        }
      } else {
        result = await fullEdit();
      }

      result = await repairIfInvalid(result, prompt, modelToUse, controller.signal);

      // A cancel can land after the last model call returned; apply nothing then.
      if (controller.signal.aborted) return;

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
          .map((issue) => withElementNames(issue.message, finalNormalized.graph)),
      ];

      // Local approval gate for structural changes. Property-only edits stay
      // frictionless; anything that adds/removes/reconnects asks first.
      const previousGraph = appliedGraphRef.current;
      const diff = previousGraph ? diffGraphs(previousGraph, result) : null;
      if (previousGraph && diff) {
        if (diff.structural && diff.ops.length > 0) {
          const ok = await requestConfirmation({
            title: 'Apply structural change?',
            description: `This change adds, removes or reconnects diagram elements (${summarizeOps(diff.ops)}).`,
            details: describeOps(previousGraph, result, diff.ops),
            confirmLabel: 'Apply change',
            cancelLabel: 'Keep current diagram',
          });
          if (controller.signal.aborted) return;
          if (!ok) {
            updateMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                display: 'Structural change discarded. The diagram was not modified.',
                payload: 'Structural change discarded. The diagram was not modified.',
              },
            ]);
            return;
          }
        }
      }

      // Read the pre-edit XML now, but only save the snapshot once the edit
      // is applied: a failed or cancelled edit must not add a restore point.
      const preEditXml = await readXml(modeler);
      if (controller.signal.aborted) return;

      let synced = false;
      let canvasReplaced = false;
      let incrementalApplied = false;
      let target: DiagramTarget | undefined;
      const prevGraph = appliedGraphRef.current;
      if (prevGraph) {
        // The awaits above may have moved the applied graph; then the diff is stale.
        const { ops } = prevGraph === previousGraph && diff ? diff : diffGraphs(prevGraph, result);
        if (ops.length === 0) {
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
          if (controller.signal.aborted) return;
          if (
            incrementalApplyEnabled() &&
            target !== undefined &&
            (ops.every((op) => op.kind === 'update-element') || sameContainers(prevGraph, result))
          ) {
            // Replay supported element/flow ops in place. Pool/lane changes are
            // excluded, and applyGraphOps still returns false for unsupported
            // cases; those fall back to import. The result is verified against
            // the target graph, and any failure restores the pre-apply canvas.
            const preApplyXml = await readXml(modeler);
            if (controller.signal.aborted) return;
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
        const prevXml = appliedXmlRef.current;
        const discardConfirm = prevXml !== null && liveXml !== null && liveXml !== prevXml;
        const preservePositions = prevGraph !== null && sameContainers(prevGraph, result);
        if (discardConfirm) {
          const ok = await requestConfirmation({
            title: preservePositions ? 'Preserve manual positions?' : 'Discard manual canvas edits?',
            description: preservePositions
              ? 'The canvas contains manual edits. Rebuilding will keep manual element positions but may replace other manual changes.'
              : 'The canvas contains edits that were not produced by the assistant. Rebuilding from the AI response will replace them.',
            details: preservePositions
              ? ['Positions of existing elements are kept. Manually added elements or property edits may be replaced.']
              : ['Manual edits cannot be recovered after this point.'],
            confirmLabel: preservePositions ? 'Apply and preserve positions' : 'Discard and apply',
            cancelLabel: 'Keep manual edits',
            destructive: !preservePositions,
          });
          if (controller.signal.aborted) return;
          if (!ok) {
            setRenderError('Manual canvas edits were kept. Re-run the prompt to overwrite them.');
            setLastFailedInput(prompt);
            return;
          }
        }
        if (controller.signal.aborted) return;
        const savedPositions = preservePositions
          ? captureCanvasPositions(modeler)
          : new Map<string, ShapePosition>();
        try {
          await renderToModeler(modeler, result, target);
          restoreCanvasPositions(modeler, savedPositions);
          synced = true;
          canvasReplaced = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setRenderError(`Failed to render diagram: ${msg}`);
          setLastFailedInput(prompt);
        }
      }

      if (synced) {
        if (previousGraph && (diff?.ops.length ?? 0) > 0) {
          saveSnapshot(preEditXml, previousGraph, prompt);
        }
        if (canvasReplaced) {
          appliedGraphRef.current = result;
          const lastXml = await readXml(modeler);
          if (lastXml) appliedXmlRef.current = lastXml;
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
          // A no-op edit must not invalidate a manual draft by advancing the
          // graph revision, so rebase the draft on the new revision.
          const lastXml = await readXml(modeler);
          if (lastXml) saveCanvasDraftIfManual(lastXml, nextGraph.meta.updatedAt);
        }

        // A new applied edit makes the restore-undo state stale.
        redoRef.current = null;
        setCanRedo(false);
        updateMessages((prev) => [
          ...prev,
          { role: 'assistant', display: result.description, payload: result.description },
        ]);
        notifyCompletion({
          kind: baseGraph ? 'diagram-updated' : 'diagram-generated',
          title: baseGraph ? 'BPMN diagram updated' : 'BPMN diagram generated',
          detail: result.description,
        });
      }
    } catch (err) {
      // A cancel is not a failure: no error banner, no retry prompt.
      const aborted =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (!aborted) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
        recordDiagnostic('error', 'Prompt failed', errorMessage);
        setError(new Error(friendlyProviderError(err, getProviderDisplayName(provider))));
        setLastFailedInput(prompt);
      }
    } finally {
      window.clearInterval(timer);
      setProgress(null);
      abortRef.current = null;
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  const cancel = () => {
    // The submit's finally block resets loading and progress once it unwinds.
    abortRef.current?.abort();
  };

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
    [setRichGraph],
  );

  const restorePrevious = useCallback(async () => {
    const snapshot = getLatestGraphSnapshot();
    if (!snapshot) {
      setRenderError('No previous diagram to restore.');
      return;
    }
    const modeler = getModeler();
    if (!modeler) {
      setRenderError('Canvas is not ready.');
      return;
    }

    const ok = await requestConfirmation({
      title: 'Restore previous diagram?',
      description: 'This replaces the current diagram with the version before the last applied edit.',
      details: [
        snapshot.label ? `Previous edit: ${snapshot.label}` : 'Previous diagram snapshot',
        `Saved: ${new Date(snapshot.savedAt).toLocaleString()}`,
        'The current diagram will be replaced.',
      ],
      confirmLabel: 'Restore diagram',
      cancelLabel: 'Keep current diagram',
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
            ? `Restored the diagram from before: ${snapshot.label}`
            : 'Restored the previous diagram.',
          payload: 'Restored the previous diagram.',
        },
      ]);
      notifyCompletion({
        kind: 'restore',
        title: 'Previous diagram restored',
        detail: snapshot.label ? `Restored before: ${snapshot.label}` : undefined,
      });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Restore failed', message);
      setRenderError(`Failed to restore previous diagram: ${message}`);
    }
  }, [
    applyRestoredState,
    getModeler,
    notifyCompletion,
    requestConfirmation,
    updateMessages,
  ]);

  // Undo the restore itself. The two states swap, so repeated clicks toggle.
  const redoPrevious = useCallback(async () => {
    const redo = redoRef.current;
    if (!redo) return;
    const modeler = getModeler();
    if (!modeler) {
      setRenderError('Canvas is not ready.');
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
          display: 'Re-applied the diagram from before the restore.',
          payload: 'Re-applied the diagram from before the restore.',
        },
      ]);
      notifyCompletion({ kind: 'restore', title: 'Restore undone' });
      setRenderError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordDiagnostic('error', 'Redo failed', message);
      setRenderError(`Failed to redo: ${message}`);
    }
  }, [applyRestoredState, getModeler, notifyCompletion, updateMessages]);

  return {
    state: {
      messages,
      input,
      selectedModel: effectiveSelectedModel,
      isLoading,
      error,
      renderError,
      lastFailedInput,
      progress,
      attachment,
      supportsImages: currentAdapter.supportsImages,
      confirmRequest,
      isConfigured,
      provider,
      defaultModel,
      availableModels,
      modelsFromFallback,
      snapshotCount,
      canRedo,
      completion,
    },
    actions: {
      setInput,
      attachImage,
      removeAttachment,
      setSelectedModel,
      setRenderError,
      setLastFailedInput,
      resolveConfirmation,
      handleRetry,
      onSubmit,
      cancel,
      restorePrevious,
      redoPrevious,
      dismissCompletion,
    },
  };
}
