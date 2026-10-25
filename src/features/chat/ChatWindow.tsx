import { useRef } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { FloatingResponsePanel } from './components/FloatingResponsePanel';
import { FloatingPromptCard } from './components/FloatingPromptCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CompletionToast } from './components/CompletionToast';

export function ChatWindow() {
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLTextAreaElement>(null);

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

      <FloatingResponsePanel
        messages={state.messages}
        isLoading={state.isLoading}
        progress={state.progress}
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
        canRestore={state.snapshotCount > 0}
        onRestore={() => void actions.restorePrevious()}
        onSubmit={handleSubmit}
        inputRef={inputRef}
        error={state.error}
        renderError={state.renderError}
        lastFailedInput={state.lastFailedInput}
        onRetry={actions.handleRetry}
        onDismissRenderError={handleDismissRenderError}
      />
    </>
  );
}
