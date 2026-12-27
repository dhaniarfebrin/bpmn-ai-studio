import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getProviderDisplayName } from '@/lib/providers';
import { friendlyProviderError, isStudioLimit, StudioLimitError, ChatgptLimitError, isChatgptLimit } from '@/lib/providerErrors';
import { newStudioMessageId } from '@/lib/studio/messageId';
import { refreshStudioQuota } from '@/lib/studio/quota';
import { ModelFormatError } from '@/lib/richGraphParse';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { highlightChanges } from '@/features/bpmn/highlightChanges';
import { showOnCanvas } from '@/features/bpmn/showOnCanvas';
import { captureBefore, revealChanges, type RevealHandle } from '@/features/bpmn/reveal';
import { useCanvasSelectionList, useSelectionActions } from '@/features/bpmn/useCanvasSelection';
import { resolveSelection, selectionChips } from '@/lib/selectionContext';
import { recordDiagnostic } from '@/lib/diagnostics';
import { getActiveDiagramName, onTabStale } from '@/lib/workspace';
import { isFormsWriteBlocked, loadForms } from '@/lib/forms/formStorage';
import { useFormsStore } from '@/features/forms/formsStore';
import { activeFormTask, formFieldChips } from '@/features/forms/formChips';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { dmnChips } from '@/features/dmn/dmnChips';
import type { DmnSelected } from '@/features/dmn/dmnStore';
import type { RouteDecision } from '@/lib/routing/routeRequest';
import type { StickyRoute } from '@/lib/routing/stickyRoute';
import type { ChatMessage, CompletionNotice } from '../types';
import { loadChatMessages, saveChatMessages } from '../chatHistoryStorage';
import { clarifyPayload, conversationLines, stampRoute } from '../conversationContext';
import { interviewMessage } from '../interview';
import { readImageFile, validateImageFile, type ImageAttachment } from '../imageAttachment';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import { routeOfOutcome } from '../submit/routeOfOutcome';
import { findingsPayload, type Finding } from '../submit/findings';
import { runModel } from '../submit/runModel';
import { applyResult } from '../submit/applyResult';
import { applyImage } from '../submit/applyImage';
import { readDecisions } from '../submit/readDecisions';
import { readForms } from '../submit/readForms';
import { waitForModelerOrAbort } from '../submit/waitForModeler';
import { createReplyGate } from '../submit/replyGate';
import type { CanvasSync, SubmitContext } from '../submit/types';
import { useConfirmation } from './useConfirmation';
import { useSnapshots } from './useSnapshots';
import { useBpmnImport } from './useBpmnImport';
import { useTidyLayout } from './useTidyLayout';
import { useTargetChange } from './useTargetChange';
import { useGraphPatch } from './useGraphPatch';
import { useElapsedProgress } from './useElapsedProgress';
import { useAnswerDraft } from './useAnswerDraft';
import { useAppliedCanvas } from './useAppliedCanvas';
import { useBootRender } from './useBootRender';
import { useModelSelection } from './useModelSelection';
import { t } from '@/i18n';

export function useChatLogic() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChatMessages);
  const [input, setInput] = useState('');
  const selectedModel = useAppStore((state) => state.pickedModel);
  const setSelectedModel = useAppStore((state) => state.setPickedModel);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  // Why a send was refused before any request; shown under "Can't send", not as a render warning.
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<ImageAttachment | null>(null);
  const { progress, start: startProgress, onProgress, holdStatus, releaseStatus } =
    useElapsedProgress();
  const { draft, onAnswerText, clearDraft } = useAnswerDraft();
  const [completion, setCompletion] = useState<CompletionNotice | null>(null);
  const completionIdRef = useRef(0);
  const { confirmRequest, requestConfirmation, resolveConfirmation } = useConfirmation();
  const abortRef = useRef<AbortController | null>(null);
  // Cleanup of the canvas highlight for the last applied edit.
  const highlightRef = useRef<(() => void) | null>(null);
  // The reveal of what the last apply drew, while it plays; its text shows in the Assistant. The reply waits behind
  // the gate until the drawing is done.
  const revealRef = useRef<RevealHandle | null>(null);
  const [revealStatus, setRevealStatus] = useState<string | null>(null);
  const [replyGate] = useState(createReplyGate);
  // Ends a reveal without its highlight (a new request, unmount) and lets the held reply through.
  const cancelReveal = useCallback(() => {
    revealRef.current?.cancel();
    revealRef.current = null;
    setRevealStatus(null);
    replyGate.release();
  }, [replyGate]);
  const clearHighlight = useCallback(() => {
    cancelReveal();
    highlightRef.current?.();
    highlightRef.current = null;
  }, [cancelReveal]);
  useEffect(() => clearHighlight, [clearHighlight]);

  // While an interview waits for its next answer, the "create forms" offer stays hidden; it shows when the interview ends.
  const interviewing = (() => {
    const last = messages[messages.length - 1];
    const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
    return lastAssistant?.interview !== undefined && (isLoading || lastAssistant === last);
  })();
  useEffect(() => {
    useFormsStore.getState().setOfferHeld(interviewing);
    return () => useFormsStore.getState().setOfferHeld(false);
  }, [interviewing]);
  const skipReveal = useCallback(() => revealRef.current?.finish(), []);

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

  // Import and Reset lock while a request runs; the cleanup also covers unmount.
  useEffect(() => {
    useAppStore.getState().setAssistantBusy(isLoading);
    return () => useAppStore.getState().setAssistantBusy(false);
  }, [isLoading]);

  // A stale tab must not apply an AI result over what another tab saved.
  useEffect(() => onTabStale(() => abortRef.current?.abort()), []);

  const {
    getModeler,
    setBpmnImporter,
    setLayoutTidier,
    ensureModelerTarget,
    setTargetChanger,
    setPlaceholderSyncer,
    setGraphPatcher,
    setResetSaver,
  } = useBpmnModeler();
  const applied = useAppliedCanvas();
  const canvasSelection = useCanvasSelectionList();
  const selectionActions = useSelectionActions();

  const isConfigured = useAppStore((state) => state.isConfigured);
  const provider = useAppStore((state) => state.provider);
  const richGraph = useAppStore((state) => state.richGraph);
  const resetEpoch = useAppStore((state) => state.resetEpoch);
  const dropEpoch = useAppStore((state) => state.dropEpoch);
  // While the Decisions workspace is open the canvas is out of sight: the chips are what the user picked in dmn-js.
  const dmnWorkspaceOpen = useDmnStore((state) => state.workspaceOpen);
  const dmnSelected = useDmnStore((state) => state.selected);
  // The form workspace works the same way when the Decisions workspace is closed: the canvas is out of sight, the chips
  // are the fields picked in the open form, and with nothing picked the open form stands in as a hint.
  const formsWorkspaceOpen = useFormsStore((state) => state.workspaceOpen);
  const formSelection = useFormsStore((state) => state.selection);
  const storedForms = useFormsStore((state) => state.forms);
  const activeFormTaskId = useAppStore((state) => state.activeFormTaskId);
  const formsActive = formsWorkspaceOpen && !dmnWorkspaceOpen;
  const openFormTask = useMemo(() => {
    const id = formsActive ? activeFormTask(richGraph, activeFormTaskId) : null;
    return id ? { id, name: richGraph?.elements.find((element) => element.id === id)?.name.trim() ?? '' } : null;
  }, [formsActive, richGraph, activeFormTaskId]);
  const formChips = useMemo(
    () => (openFormTask ? formFieldChips(storedForms[openFormTask.id], formSelection, openFormTask.name) : []),
    [openFormTask, storedForms, formSelection],
  );
  // What the composer shows as chips: the canvas selection, named as the user sees it.
  const selectedChips = useMemo(
    () => (dmnWorkspaceOpen ? dmnChips(dmnSelected) : formsActive ? formChips : selectionChips(canvasSelection, richGraph)),
    [dmnWorkspaceOpen, dmnSelected, formsActive, formChips, canvasSelection, richGraph],
  );
  // The decision open in the workspace stands in for a pick: "add a rule for VIP" needs no selection. It is shown as a
  // hint in the composer, not as a chip, and the chat history does not list it as a selection.
  const dmnViews = useDmnStore((state) => state.views);
  const dmnActiveId = useDmnStore((state) => state.activeId);
  const openDecision = useMemo((): DmnSelected | null => {
    if (!dmnWorkspaceOpen || dmnSelected.length > 0) return null;
    const view = dmnViews.find((item) => item.id === dmnActiveId && (item.type === 'decisionTable' || item.type === 'literalExpression'));
    return view ? { id: view.id, kind: 'decision', name: view.name } : null;
  }, [dmnWorkspaceOpen, dmnSelected, dmnViews, dmnActiveId]);
  const formHint = formChips.length === 0 && openFormTask?.name ? t('forms.chip.form', { task: openFormTask.name }) : undefined;
  const contextHint = openDecision ? openDecision.name.trim() || t('dmn.chip.unnamed') : formHint;
  const deselect = useCallback(
    (id: string) => {
      if (dmnWorkspaceOpen) useDmnStore.getState().api?.deselect(id);
      else if (formsActive) {
        const rest = useFormsStore.getState().selection.filter((fieldId) => fieldId !== id);
        useFormsStore.getState().setSelection(rest);
        useAppStore.getState().setSelectedFieldId(rest[rest.length - 1] ?? null);
      } else selectionActions.deselect(id);
    },
    [dmnWorkspaceOpen, formsActive, selectionActions],
  );
  const setRichGraph = useAppStore((state) => state.setRichGraph);

  const { snapshotCount, canRedo, saveSnapshot, saveBeforeReset, clearRedo, restorePrevious, redoPrevious } =
    useSnapshots({
      getModeler,
      ensureModelerTarget,
      applied,
      setRichGraph,
      requestConfirmation,
      updateMessages,
      notifyCompletion,
      setRenderError,
    });

  // The canvas runs the reset; the restore points are kept here.
  useEffect(() => {
    setResetSaver(saveBeforeReset);
    return () => setResetSaver(null);
  }, [saveBeforeReset, setResetSaver]);

  // Reset clears the stored graph. Drop everything that described the old
  // session, but keep snapshots: restore must still work after a reset. A reset
  // on an already empty canvas changes no graph, so the reset count is the signal.
  const previousRichGraphRef = useRef(richGraph);
  const previousResetEpochRef = useRef(resetEpoch);
  const previousDropEpochRef = useRef(dropEpoch);
  useEffect(() => {
    // A drop (restore to an empty canvas) empties the graph without ending the session.
    const dropped = previousDropEpochRef.current !== dropEpoch;
    if ((previousRichGraphRef.current && !richGraph && !dropped) || previousResetEpochRef.current !== resetEpoch) {
      applied.commitApplied(null, null);
      clearRedo();
      setLastFailedInput(null);
      setError(null);
      setRenderError(null);
      updateMessages(() => []);
    }
    previousRichGraphRef.current = richGraph;
    previousResetEpochRef.current = resetEpoch;
    previousDropEpochRef.current = dropEpoch;
  }, [richGraph, resetEpoch, dropEpoch, applied, clearRedo, updateMessages]);

  const { availableModels, modelsFromFallback, defaultModel, effectiveSelectedModel, vision } =
    useModelSelection(provider, selectedModel);
  // Other features that call the model (form generation) use the model the composer shows.
  useEffect(() => {
    useAppStore.getState().setComposerModel(effectiveSelectedModel);
  }, [effectiveSelectedModel]);

  // Effects run in call order, and this call replaces the inline boot effect
  // at its original position: after the tab-stale and reset effects, before
  // useBpmnImport registers the importer. Keep it here so the mount-time
  // effects run in their original order.
  useBootRender(richGraph, getModeler, applied);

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

  const { replaceDiagram, loadTemplate } = useBpmnImport({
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
  });
  useTargetChange({
    getModeler,
    ensureModelerTarget,
    setTargetChanger,
    setPlaceholderSyncer,
    applied,
    replaceDiagram,
    updateMessages,
    notifyCompletion,
    setRenderError,
  });
  useGraphPatch({ getModeler, setGraphPatcher, applied, replaceDiagram });
  useTidyLayout({
    getModeler,
    setLayoutTidier,
    applied,
    requestConfirmation,
    replaceDiagram,
    updateMessages,
    notifyCompletion,
    setRenderError,
  });

  // The offer card's retry runs the latest submit, not the one of the render that made the card.
  const onSubmitRef = useRef<typeof onSubmit | null>(null);

  // `text` sends a picked clarify option instead of the input box (no image). `decisionSteps` is the offer card's
  // retry: those decisions are written, with no router call and no diagram edit. `stepId` (a finding's card) replaces
  // the canvas selection for this request; null sends none.
  const onSubmit = async (onFocusInput?: () => void, text?: string, decisionSteps?: RouteDecision[], stepId?: string | null) => {
    const image = text === undefined ? attachment : null;
    const prompt = (text ?? input).trim();
    // Tidy layout also holds the assistant (assistantBusy) without a request in flight.
    if ((!prompt && !image) || !isConfigured || isLoading || useAppStore.getState().assistantBusy) return;
    // The model may have changed after the image was attached; 'unknown' is allowed through (the attach button warned).
    if (image && vision === false) {
      setRenderError(null);
      setBlockedMessage(t('errors.noImagesModel', { model: effectiveSelectedModel || defaultModel }));
      return;
    }
    // A reveal still playing ends here, so its held reply lands before this request's own message.
    cancelReveal();

    // Taken before any await: the canvas stays clickable while a request runs. An image replaces the diagram, so it sends none.
    const dmnExplicit = image || !dmnWorkspaceOpen ? [] : dmnSelected;
    const dmnPicked = dmnExplicit.length > 0 || image || !openDecision ? dmnExplicit : [openDecision];
    const formPicked = image || !formsActive || !openFormTask ? null : { openTaskId: openFormTask.id, fieldIds: formSelection };
    const ofStep = () => (richGraph?.elements ?? []).filter((element) => element.id === stepId);
    const picked = image || dmnWorkspaceOpen || formsActive ? [] : stepId !== undefined ? ofStep() : canvasSelection;
    const pickedLabels =
      dmnExplicit.length > 0
        ? dmnChips(dmnExplicit).map((chip) => chip.label)
        : formPicked
          ? formChips.map((chip) => chip.label)
          : selectionChips(picked, richGraph).map((chip) => chip.label);
    const shown = image ? `${prompt} ${t('chat.imageTag', { name: image.name })}`.trim() : prompt;
    const userMessage: ChatMessage = {
      role: 'user',
      display: shown,
      payload: shown,
      ...(pickedLabels.length > 0 && { selection: pickedLabels }),
    };
    updateMessages((prev) => [...prev, userMessage]);
    if (text === undefined) setInput('');
    setIsLoading(true);
    setError(null);
    setRenderError(null);
    setBlockedMessage(null);
    setCompletion(null);
    useDmnStore.getState().setOffer(null);
    clearHighlight();
    // What the Issues popover shows now; the line below clears it, and the answer may need to explain it.
    const shownWarnings = useAppStore.getState().bpmnImportWarnings;
    useAppStore.getState().setBpmnImportWarnings([]);
    const stopProgress = startProgress();

    const controller = new AbortController();
    // One chat message is one Studio quota unit: every model call of this submission carries the same id.
    const studioMessageId = newStudioMessageId();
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

      // The route of this turn's reply, known once the model has answered: a short follow-up continues a form or decisions turn.
      const turn: { route?: StickyRoute } = {};
      const ctx: SubmitContext = {
        modeler,
        signal: controller.signal,
        studioMessageId,
        model: modelToUse,
        onProgress,
        onAnswerText,
        holdStatus,
        releaseStatus,
        requestConfirmation,
        // What an apply posts waits behind the gate while its drawing plays.
        updateMessages: (updater) => replyGate.run(() => updateMessages((prev) => stampRoute(prev, updater(prev), turn.route))),
        notify: (notice) => replyGate.run(() => notifyCompletion(notice)),
      };
      const sync: CanvasSync = { applied, saveSnapshot, setRichGraph, clearRedo };
      const say = (text: string, suggestions?: string[], findings?: Finding[]) =>
        updateMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            display: text,
            payload: findings ? findingsPayload(text, findings) : text,
            ...(turn.route && { route: turn.route }),
            ...(suggestions && { suggestions }),
            ...(findings && { findings }),
          },
        ]);
      const fail = (message: string) => {
        setRenderError(message);
        setLastFailedInput(prompt);
      };
      // Plays what the apply drew; the highlight and the held reply follow when it ends. `replaceDiagram` may have
      // switched the engine target, so the canvas is asked again.
      const startReveal = (before: ReturnType<typeof captureBefore>, ids: string[], generate: boolean) => {
        const live = getModeler() ?? modeler;
        const handle = revealChanges(live, {
          before,
          changedIds: ids,
          generate,
          onStatus: setRevealStatus,
          onDone: () => {
            revealRef.current = null;
            setRevealStatus(null);
            // The reveal used the picture the user sees; the marks say what changed.
            if (ids.length > 0) highlightRef.current = highlightChanges(live, ids);
            replyGate.release();
          },
        });
        revealRef.current = handle;
      };

      // The image path replaces the diagram, so it skips the canvas re-import.
      const baseGraph = image ? richGraph : await reconcileCanvas(ctx, richGraph, sync);
      // `messages` is the chat before this prompt, so it never holds the new request.
      // Resolved against the reconciled graph, so a shape the user just drew by hand is known.
      const selection = baseGraph && picked.length > 0 ? resolveSelection(picked, baseGraph) : undefined;
      // Read from storage, not the React store, so a form saved a moment ago is included.
      const screen = {
        diagramName: getActiveDiagramName(),
        warnings: shownWarnings,
        forms: { ...loadForms(), newer: isFormsWriteBlocked() },
        reviewIds: useFormsStore.getState().review?.order ?? [],
      };
      // The image path replaces the diagram and never touches decisions.
      const decisions = image ? undefined : await readDecisions(baseGraph, dmnPicked, screen.forms.forms, screen.diagramName);
      if (controller.signal.aborted) return;
      const forms = readForms(baseGraph, screen.forms.forms, formPicked);
      let outcome: Awaited<ReturnType<typeof runModel>>;
      try {
        outcome = await runModel(ctx, { prompt, image, baseGraph, chat: messages, selection, screen, decisions, decisionSteps, forms });
      } finally {
        // The draft goes in the same render that posts the final reply.
        clearDraft();
        if (provider === 'studio') void refreshStudioQuota();
      }
      turn.route = routeOfOutcome(outcome);
      if (outcome.kind === 'cancelled') return;
      if (outcome.kind === 'image-declined') {
        say(t('chat.imageDiscarded'));
        return;
      }
      if (outcome.kind === 'clarify') {
        const { question, options, interview, outline } = outcome;
        // An interview question may have no picks (nothing to click). Its picks, and those of an outline, send only the
        // pick, no earlier prompt.
        updateMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            display: question,
            payload: options.length > 0 ? clarifyPayload(question, options) : question,
            ...(options.length > 0 && { clarify: { prompt: interview || outline ? '' : prompt, options } }),
            ...(interview && { interview }),
            ...(outline && { outline }),
            ...(turn.route && { route: turn.route }),
          },
        ]);
        return;
      }
      if (outcome.kind === 'answer') {
        say(outcome.text, outcome.suggestions, outcome.findings);
        const count = outcome.findings?.length;
        const detail = outcome.text || (count ? t('chat.findings.count', { count }) : '');
        notifyCompletion({ kind: 'answer', title: t('chat.answerReady'), detail });
        return;
      }
      if (outcome.kind === 'decisions') {
        // Only a request about decisions needs these: they load with it, not with the page.
        const { applyDecisions } = await import('../submit/applyDecisions');
        const decisionsOutcome = await applyDecisions(ctx, {
          outcome,
          baseXml: decisions?.xml ?? null,
          target: decisions?.target ?? 'none',
          graph: baseGraph,
          replaceDiagram,
        });
        if (decisionsOutcome.kind === 'failed') fail(decisionsOutcome.renderError);
        return;
      }
      if (outcome.kind === 'reqdoc') {
        const { postReqdocReply } = await import('../submit/postReqdocReply');
        postReqdocReply(ctx, outcome.template);
        return;
      }
      if (outcome.kind === 'forms-blocked' || outcome.kind === 'forms-change' || outcome.kind === 'forms-generate') {
        // Only a form request needs these: they load with it, not with the page.
        const { applyForms, postFormsReply } = await import('../submit/applyForms');
        if (outcome.kind === 'forms-blocked') {
          postFormsReply(ctx, outcome.text, {
            ...(outcome.openForm && { openForm: outcome.openForm }),
            ...(outcome.review && { openFormReview: true }),
          });
          return;
        }
        const formsOutcome =
          outcome.kind === 'forms-change'
            ? await applyForms(ctx, { outcome })
            : await (await import('../submit/chatGenerateForms')).chatGenerateForms(ctx, { outcome });
        if (formsOutcome.kind === 'failed') fail(formsOutcome.renderError);
        // The change is in the form; the old picks would ride along on the next request.
        if (formsOutcome.kind === 'applied' && outcome.kind === 'forms-change' && formPicked && formPicked.fieldIds.length > 0) {
          useFormsStore.getState().setSelection([]);
          useAppStore.getState().setSelectedFieldId(null);
        }
        return;
      }
      // `image` is always set here; if it were not, the result falls through to applyResult.
      if (outcome.kind === 'image' && image) {
        const before = captureBefore(modeler);
        replyGate.hold();
        const imageOutcome = await applyImage(
          ctx,
          { prompt, imageName: image.name, generated: outcome.graph },
          replaceDiagram,
          () => setAttachment(null),
        );
        if (imageOutcome.kind === 'failed') {
          fail(imageOutcome.renderError);
          replyGate.release();
        } else {
          // A diagram from an image replaces the old one whatever its ids: it draws itself like a new one.
          startReveal(before, [], true);
        }
        return;
      }

      // reconcileCanvas returns a new graph only when it read manual canvas edits into it.
      const manualEditsSynced = baseGraph !== richGraph;
      const before = captureBefore(modeler);
      replyGate.hold();
      const applyOutcome = await applyResult(
        ctx,
        {
          prompt: (outcome.kind === 'graph' && outcome.request) || prompt,
          baseGraph,
          result: outcome.graph,
          manualEditsSynced,
          skipReview: outcome.kind === 'graph' && outcome.interview !== undefined,
        },
        sync,
      );
      if (applyOutcome.kind === 'failed') fail(applyOutcome.renderError);
      // Right here, with no await since the canvas became final: no frame shows the finished drawing first.
      if (applyOutcome.kind === 'applied') startReveal(before, applyOutcome.changedIds ?? [], false);
      else replyGate.release();
      // Replies already posted get their extra lines appended in place. An
      // empty reply (the model gave no description) gets no leading separator.
      const appendToReply = (text: string, separator: string) =>
        replyGate.run(() =>
          updateMessages((prev) =>
            prev.map((message, index) =>
              index === prev.length - 1 && message.role === 'assistant'
                ? { ...message, display: message.display.trim() ? `${message.display}${separator}${text}` : text }
                : message,
            ),
          ),
        );
      let chainRan = false;
      if (applyOutcome.kind === 'applied' && outcome.kind === 'graph' && outcome.frozen) {
        // The freeze guard kept drift out; say so on the reply just posted.
        appendToReply(t('chat.frozenNote', { count: outcome.frozen }), ' ');
      }
      // "both": the diagram is stored, now its decisions. A failure here keeps the diagram and offers the decisions again.
      if ((applyOutcome.kind === 'applied' || applyOutcome.kind === 'no-change') && outcome.kind === 'graph' && outcome.chain && decisions) {
        chainRan = true;
        const { runDecisionChain, stepNames } = await import('../submit/chainDecisions');
        await runDecisionChain(ctx, {
          prompt,
          steps: outcome.chain,
          history: conversationLines(messages, prompt),
          decisions,
          replaceDiagram,
          offer: (steps) =>
            useDmnStore.getState().setOffer({
              steps,
              run: () => {
                useDmnStore.getState().setOffer(null);
                void onSubmitRef.current?.(undefined, t('dmn.offer.prompt', { names: stepNames(steps) }), steps);
              },
            }),
        });
        if (controller.signal.aborted) return;
      }
      // An interview answer is in the diagram: the next question (or the summary) follows its reply.
      if ((applyOutcome.kind === 'applied' || applyOutcome.kind === 'no-change') && outcome.kind === 'graph' && outcome.interview) {
        const next = interviewMessage(outcome.interview);
        ctx.updateMessages((prev) => [...prev, next]);
      }
      // The answer was not applied (declined or failed): ask the same question again after the notice, so the interview goes on.
      if ((applyOutcome.kind === 'declined' || applyOutcome.kind === 'failed') && outcome.kind === 'graph' && outcome.interview) {
        const asked = [...messages].reverse().find((message) => message.role === 'assistant' && message.interview);
        if (asked) ctx.updateMessages((prev) => [...prev, { ...asked }]);
      }
      if (applyOutcome.kind === 'applied') {
        // The highlight shows what changed; the old selection would ride along on the next request.
        if (stepId === undefined && picked.length > 0) selectionActions.clear();
        // Linking a decision draws the canvas again, which wipes the marks the reveal put up: mark once more.
        if (chainRan && !revealRef.current && applyOutcome.changedIds?.length) {
          highlightRef.current?.();
          highlightRef.current = highlightChanges(getModeler() ?? modeler, applyOutcome.changedIds);
        }
      }
    } catch (err) {
      // A cancel is not a failure: no error banner, no retry prompt.
      const aborted =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (!aborted) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error occurred';
        recordDiagnostic('error', 'Prompt failed', errorMessage);
        const friendly = friendlyProviderError(err, getProviderDisplayName(provider));
        // The banner titles a format failure differently from a provider error.
        setError(
          err instanceof ModelFormatError
            ? new ModelFormatError(friendly, { cause: err })
            : isStudioLimit(err)
              ? new StudioLimitError(friendly, { cause: err })
              : isChatgptLimit(err)
                ? new ChatgptLimitError(friendly, { cause: err })
                : new Error(friendly),
        );
        setLastFailedInput(prompt);
      }
    } finally {
      // A request cancelled before any reply: flag the question so the chat can say so.
      if (controller.signal.aborted) {
        updateMessages((prev) =>
          prev.length > 0 && prev[prev.length - 1] === userMessage
            ? [...prev.slice(0, -1), { ...userMessage, cancelled: true }]
            : prev,
        );
      }
      // A request that never reached the drawing (an error, a cancel) must not keep a reply behind the gate.
      if (!revealRef.current) replyGate.release();
      stopProgress();
      abortRef.current = null;
      setIsLoading(false);
      onFocusInput?.();
    }
  };

  useEffect(() => {
    onSubmitRef.current = onSubmit;
  });

  const pickOption = (prompt: string, option: string, onFocusInput?: () => void) =>
    onSubmit(onFocusInput, prompt ? `${prompt} — ${option}` : option);

  // A suggestion is a request of its own: it takes the normal path, with no picked prompt.
  const pickSuggestion = (text: string, onFocusInput?: () => void) => onSubmit(onFocusInput, text);

  // A card's fix is an edit request about that card's own step, whatever is selected on the canvas.
  const applyFinding = (finding: Finding, onFocusInput?: () => void) =>
    onSubmit(onFocusInput, finding.fix, undefined, finding.elementId ?? null);

  const showStep = (id: string) => showOnCanvas(getModeler(), id);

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
      blockedMessage,
      lastFailedInput,
      progress,
      revealStatus,
      draft,
      attachment,
      selection: selectedChips,
      contextHint,
      vision,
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
      deselect,
      setSelectedModel,
      setError,
      setRenderError,
      setBlockedMessage,
      setLastFailedInput,
      resolveConfirmation,
      handleRetry,
      onSubmit,
      pickOption,
    pickSuggestion,
      applyFinding,
      showStep,
      cancel,
      skipReveal,
      restorePrevious,
      redoPrevious,
      dismissCompletion,
      loadTemplate,
    },
  };
}
