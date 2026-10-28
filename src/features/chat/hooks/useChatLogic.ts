import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter, getProviderDisplayName } from '@/lib/providers';
import { friendlyProviderError } from '@/lib/providerErrors';
import { fallbackModels } from '@/lib/providerModels';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { fitCanvas, readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import type { RichGraph } from '@/lib/richGraphSchema';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { onTabStale } from '@/lib/workspace';
import { clearCanvasDraft, loadCanvasDraft } from '@/lib/canvasDraftStorage';
import type { ChatMessage, CompletionNotice } from '../types';
import { loadChatMessages, saveChatMessages } from '../chatHistoryStorage';
import { readImageFile, validateImageFile, type ImageAttachment } from '../imageAttachment';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import { runModel } from '../submit/runModel';
import { applyResult } from '../submit/applyResult';
import type { CanvasSync, SubmitContext } from '../submit/types';
import { useConfirmation } from './useConfirmation';
import { useSnapshots } from './useSnapshots';
import { useBpmnImport } from './useBpmnImport';
import { useElapsedProgress } from './useElapsedProgress';
import { t } from '@/i18n';

const MODELER_POLL_MS = 50;
const MODELER_WAIT_MS = 10_000;

// The canvas is lazy: a prompt sent right after load must wait for it.
async function waitForModelerOrAbort<T>(get: () => T | null, signal: AbortSignal): Promise<T | null> {
  for (let waited = 0; !get() && !signal.aborted && waited < MODELER_WAIT_MS; waited += MODELER_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MODELER_POLL_MS));
  }
  return get();
}

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChatMessages);
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<ImageAttachment | null>(null);
  const { progress, start: startProgress, onProgress, holdStatus, releaseStatus } =
    useElapsedProgress();
  const [completion, setCompletion] = useState<CompletionNotice | null>(null);
  const completionIdRef = useRef(0);
  const { confirmRequest, requestConfirmation, resolveConfirmation } = useConfirmation();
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

  // A stale tab must not apply an AI result over what another tab saved.
  useEffect(() => onTabStale(() => abortRef.current?.abort()), []);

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

  const { snapshotCount, canRedo, saveSnapshot, clearRedo, restorePrevious, redoPrevious } =
    useSnapshots({
      getModeler,
      appliedGraphRef,
      appliedXmlRef,
      setRichGraph,
      requestConfirmation,
      updateMessages,
      notifyCompletion,
      setRenderError,
    });

  // Reset clears the stored graph. Drop everything that described the old
  // session, but keep snapshots: restore must still work after a reset.
  const previousRichGraphRef = useRef(richGraph);
  useEffect(() => {
    if (previousRichGraphRef.current && !richGraph) {
      appliedGraphRef.current = null;
      appliedXmlRef.current = null;
      clearRedo();
      setLastFailedInput(null);
      setError(null);
      setRenderError(null);
      updateMessages(() => []);
    }
    previousRichGraphRef.current = richGraph;
  }, [richGraph, clearRedo, updateMessages]);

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

  const { replaceDiagram } = useBpmnImport({
    getModeler,
    setBpmnImporter,
    appliedGraphRef,
    appliedXmlRef,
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
  });

  const onSubmit = async (onFocusInput?: () => void) => {
    if ((!input.trim() && !attachment) || !isConfigured || isLoading) return;
    if (attachment && !currentAdapter.supportsImages) {
      setRenderError(t('errors.noImages'));
      return;
    }

    const prompt = input.trim();
    const image = attachment;

    const shown = image ? `${prompt} ${t('chat.imageTag', { name: image.name })}`.trim() : prompt;
    const userMessage: ChatMessage = { role: 'user', display: shown, payload: shown };
    updateMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);
    setCompletion(null);
    useAppStore.getState().setBpmnImportWarnings([]);
    const stopProgress = startProgress();

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const modelToUse = effectiveSelectedModel.trim() || defaultModel;
      if (provider === 'router' && !modelToUse) {
        setRenderError(t('errors.selectModel'));
        setIsLoading(false);
        return;
      }

      const modeler = await waitForModelerOrAbort(getModeler, controller.signal);
      if (controller.signal.aborted) return;
      if (!modeler) {
        setRenderError(t('errors.canvasNotReadyReload'));
        setLastFailedInput(prompt);
        return;
      }

      const ctx: SubmitContext = {
        modeler,
        signal: controller.signal,
        model: modelToUse,
        onProgress,
        holdStatus,
        releaseStatus,
        requestConfirmation,
        updateMessages,
        notify: notifyCompletion,
      };
      const sync: CanvasSync = { appliedGraphRef, appliedXmlRef, saveSnapshot, setRichGraph, clearRedo };
      const say = (text: string) =>
        updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text }]);
      const fail = (message: string) => {
        setRenderError(message);
        setLastFailedInput(prompt);
      };

      // The image path replaces the diagram, so it skips the canvas re-import.
      const baseGraph = image ? richGraph : await reconcileCanvas(ctx, richGraph, sync);
      const outcome = await runModel(ctx, { prompt, image, baseGraph });
      if (outcome.kind === 'cancelled') return;
      if (outcome.kind === 'image-declined') {
        say(t('chat.imageDiscarded'));
        return;
      }
      if (outcome.kind === 'answer') {
        say(outcome.text);
        notifyCompletion({ kind: 'answer', title: t('chat.answerReady'), detail: outcome.text });
        return;
      }
      if (outcome.kind === 'image' && image) {
        const generated = outcome.graph;
        const graph = appendEditEntry(
          { ...generated, meta: { ...generated.meta, editHistory: [] } },
          {
            timestamp: new Date().toISOString(),
            prompt: shown,
            summary: generated.description,
          },
        );
        try {
          await replaceDiagram(graph, t('snapshot.beforeImage', { file: image.name }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          fail(t('errors.renderFailed', { message: msg }));
          return;
        }
        setAttachment(null);
        say(graph.description);
        notifyCompletion({
          kind: 'diagram-generated',
          title: t('chat.generated'),
          detail: graph.description,
        });
        return;
      }

      const applied = await applyResult(ctx, { prompt, baseGraph, result: outcome.graph }, sync);
      if (applied.kind === 'failed') fail(applied.renderError);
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
      stopProgress();
      abortRef.current = null;
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  const cancel = () => {
    // The submit's finally block resets loading and progress once it unwinds.
    abortRef.current?.abort();
  };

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
