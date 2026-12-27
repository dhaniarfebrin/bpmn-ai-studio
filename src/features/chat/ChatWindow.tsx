import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { useAssistantSheet } from './hooks/useAssistantSheet';
import { AssistantSheet } from './components/AssistantSheet';
import { Composer } from './components/Composer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CompletionToast } from './components/CompletionToast';
import { Notice } from '@/components/notices';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useAppStore } from '@/store/useAppStore';
import { formatUsage } from '@/lib/usage';
import { formatCost } from '@/lib/modelPricing';
import { useStudioQuota } from '@/lib/studio/quota';
import { useT } from '@/i18n';

const SHORTCUT_LABEL =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';

export function ChatWindow({ onOpenConnect }: { onOpenConnect?: () => void } = {}) {
  const t = useT();
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // The prompt box is disabled until the loading state commits, so a focus
  // call from the submit's finally block is a no-op; focus after the commit.
  // assistantBusy follows isLoading one render later and also disables the box.
  const assistantBusy = useAppStore((store) => store.assistantBusy);
  const focusPending = useRef(false);
  const focusInput = () => {
    focusPending.current = true;
  };
  useEffect(() => {
    if (state.isLoading || assistantBusy || !focusPending.current) return;
    focusPending.current = false;
    inputRef.current?.focus();
  }, [state.isLoading, assistantBusy]);
  const hasGraph = useAppStore((store) => store.richGraph !== null);
  // Decisions are a start too: the examples and the forced-open sheet of an empty first run would cover the
  // Decisions workspace, or tell someone who has decisions to start from nothing.
  const workspaceOpen = useDmnStore((store) => store.workspaceOpen);
  const decisionCount = useDmnStore((store) => store.count);
  const hasDecisions = workspaceOpen || decisionCount > 0;
  const emptyStart = !hasGraph && state.messages.length === 0 && !hasDecisions;
  // The examples only need an empty chat and diagram: stored decisions do not hide them (a reset that kept them).
  const showExamples = !hasGraph && state.messages.length === 0 && !workspaceOpen;
  const sheet = useAssistantSheet({
    emptyStart,
    replies: state.messages.filter((message) => message.role === 'assistant').length,
  });
  // Opens the sheet and puts the cursor in the composer (Ctrl/Cmd+K, the rail's Ask AI button).
  const [askTick, setAskTick] = useState(0);
  const askAi = () => {
    sheet.setOpen(true);
    setAskTick((n) => n + 1);
  };
  const onShortcut = useEffectEvent(askAi);
  useEffect(() => {
    if (askTick > 0) inputRef.current?.focus();
  }, [askTick]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      if (event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      onShortcut();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const studioQuota = useStudioQuota();
  const studioLeft = state.provider === 'studio' ? studioQuota : null;
  const usageLabel = formatUsage(useAppStore((store) => store.lastUsage));
  const sessionCost = useAppStore((store) => store.sessionCost);
  const sessionUnpriced = useAppStore((store) => store.sessionUnpriced);
  const costLabel =
    sessionCost > 0
      ? t(sessionUnpriced ? 'chat.costPartial' : 'chat.cost', { cost: formatCost(sessionCost) })
      : null;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    actions.onSubmit(focusInput);
  };

  const handleDismissRenderError = () => {
    actions.setRenderError(null);
    actions.setLastFailedInput(null);
  };

  return (
    <>
      {state.completion && (
        <Notice order={2}>
          <CompletionToast
            notice={state.completion}
            onDismiss={actions.dismissCompletion}
            assistantOpen={sheet.open}
            onOpenAssistant={() => {
              sheet.setOpen(true);
              actions.dismissCompletion();
            }}
          />
        </Notice>
      )}

      <ConfirmDialog
        request={state.confirmRequest}
        onResolve={actions.resolveConfirmation}
      />

      <AssistantSheet
        open={sheet.open}
        forced={sheet.forced}
        narrow={sheet.narrow}
        unread={sheet.unread}
        shortcutLabel={SHORTCUT_LABEL}
        onOpen={() => sheet.setOpen(true)}
        onClose={() => sheet.setOpen(false)}
        onAskAi={askAi}
        messages={state.messages}
        isLoading={state.isLoading}
        progress={state.progress}
        draft={state.draft}
        revealStatus={state.revealStatus}
        onSkipReveal={actions.skipReveal}
        showExamples={showExamples && !state.isLoading}
        onPickOption={(prompt, option) => void actions.pickOption(prompt, option, focusInput)}
        onPickSuggestion={(text) => void actions.pickSuggestion(text, focusInput)}
        onShowStep={actions.showStep}
        onApplyFinding={(finding) => void actions.applyFinding(finding, focusInput)}
        onPickExample={(text) => {
          actions.setInput(text);
          inputRef.current?.focus();
        }}
        onInterview={() => void actions.pickSuggestion(t('interview.start'), focusInput)}
        onTemplate={(id) => void actions.loadTemplate(id)}
      >
        <Composer
          input={state.input}
          setInput={actions.setInput}
          selectedModel={state.selectedModel}
          setSelectedModel={actions.setSelectedModel}
          isLoading={state.isLoading}
          onCancel={actions.cancel}
          isConfigured={state.isConfigured}
          defaultModel={state.defaultModel}
          availableModels={state.availableModels}
          modelListFallback={state.modelsFromFallback}
          snapshotCount={state.snapshotCount}
          canRedo={state.canRedo}
          usageLabel={usageLabel}
          costLabel={costLabel}
          onRestore={() => void actions.restorePrevious()}
          onRedo={() => void actions.redoPrevious()}
          onSubmit={handleSubmit}
          inputRef={inputRef}
          attachment={state.attachment}
          vision={state.vision}
          onAttach={actions.attachImage}
          selection={hasGraph || workspaceOpen ? state.selection : []}
          onDeselect={actions.deselect}
          contextHint={state.contextHint}
          onRemoveAttachment={actions.removeAttachment}
          error={state.error}
          renderError={state.renderError}
          blockedMessage={state.blockedMessage}
          lastFailedInput={state.lastFailedInput}
          onRetry={actions.handleRetry}
          onDismissError={() => actions.setError(null)}
          onDismissRenderError={handleDismissRenderError}
          onDismissBlocked={() => actions.setBlockedMessage(null)}
          onOpenConnect={onOpenConnect}
          studioLeft={studioLeft}
        />
      </AssistantSheet>
    </>
  );
}
