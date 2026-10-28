import { useRef } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { FloatingResponsePanel } from './components/FloatingResponsePanel';
import { FloatingPromptCard } from './components/FloatingPromptCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CompletionToast } from './components/CompletionToast';
import { EmptyState } from './components/EmptyState';
import { useAppStore } from '@/store/useAppStore';
import { formatUsage } from '@/lib/usage';

export function ChatWindow() {
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hasGraph = useAppStore((store) => store.richGraph !== null);
  const usageLabel = formatUsage(useAppStore((store) => store.lastUsage));

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    actions.onSubmit(() => inputRef.current?.focus());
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
        onPickOption={(prompt, option) => void actions.pickOption(prompt, option)}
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
