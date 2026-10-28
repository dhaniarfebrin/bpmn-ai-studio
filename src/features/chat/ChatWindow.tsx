import { useEffect, useRef } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { FloatingResponsePanel } from './components/FloatingResponsePanel';
import { FloatingPromptCard } from './components/FloatingPromptCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CompletionToast } from './components/CompletionToast';
import { EmptyState } from './components/EmptyState';
import { useAppStore } from '@/store/useAppStore';
import { formatUsage } from '@/lib/usage';
import { estimateCost, formatCost } from '@/lib/modelPricing';
import { useT } from '@/i18n';

export function ChatWindow() {
  const t = useT();
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // The prompt box is disabled until the loading state commits, so a focus
  // call from the submit's finally block is a no-op; focus after the commit.
  const focusPending = useRef(false);
  const focusInput = () => {
    focusPending.current = true;
  };
  useEffect(() => {
    if (state.isLoading || !focusPending.current) return;
    focusPending.current = false;
    inputRef.current?.focus();
  }, [state.isLoading]);
  const hasGraph = useAppStore((store) => store.richGraph !== null);
  const usageLabel = formatUsage(useAppStore((store) => store.lastUsage));
  const sessionInput = useAppStore((store) => store.sessionInput);
  const sessionOutput = useAppStore((store) => store.sessionOutput);
  const sessionCost = estimateCost(state.provider, state.selectedModel || state.defaultModel, {
    input: sessionInput,
    output: sessionOutput,
  });
  const costLabel = sessionCost === null ? null : t('chat.cost', { cost: formatCost(sessionCost) });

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
      <CompletionToast
        notice={state.completion}
        onDismiss={actions.dismissCompletion}
      />

      {!hasGraph && !state.isLoading && (
        <EmptyState
          onPick={(text) => {
            actions.setInput(text);
            inputRef.current?.focus();
          }}
          onTemplate={(id) => void actions.loadTemplate(id)}
        />
      )}

      <FloatingResponsePanel
        messages={state.messages}
        isLoading={state.isLoading}
        progress={state.progress}
        onPickOption={(prompt, option) =>
          void actions.pickOption(prompt, option, focusInput)
        }
      />

      <ConfirmDialog
        request={state.confirmRequest}
        onResolve={actions.resolveConfirmation}
      />

      <FloatingPromptCard
        input={state.input}
        setInput={actions.setInput}
        selectedModel={state.selectedModel}
        setSelectedModel={actions.setSelectedModel}
        isLoading={state.isLoading}
        progress={state.progress}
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
        supportsImages={state.supportsImages}
        onAttach={actions.attachImage}
        onRemoveAttachment={actions.removeAttachment}
        error={state.error}
        renderError={state.renderError}
        lastFailedInput={state.lastFailedInput}
        onRetry={actions.handleRetry}
        onDismissRenderError={handleDismissRenderError}
      />
    </>
  );
}
