import { useRef } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { FloatingResponsePanel } from './components/FloatingResponsePanel';
import { FloatingPromptCard } from './components/FloatingPromptCard';
import { LaneConversionModal } from './components/LaneConversionModal';

export function ChatWindow() {
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLInputElement>(null);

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
      <FloatingResponsePanel
        messages={state.messages}
        isLoading={state.isLoading}
      />

      <FloatingPromptCard
        input={state.input}
        setInput={actions.setInput}
        selectedModel={state.selectedModel}
        setSelectedModel={actions.setSelectedModel}
        isLoading={state.isLoading}
        isConfigured={state.isConfigured}
        defaultModel={state.defaultModel}
        availableModels={state.availableModels}
        onSubmit={handleSubmit}
        inputRef={inputRef}
        error={state.error}
        renderError={state.renderError}
        lastFailedInput={state.lastFailedInput}
        onRetry={actions.handleRetry}
        onDismissRenderError={handleDismissRenderError}
      />

      <LaneConversionModal
        show={state.showLaneConversionModal}
        onConfirm={actions.handleLaneConversionConfirm}
        onCancel={actions.handleLaneConversionCancel}
      />
    </>
  );
}
