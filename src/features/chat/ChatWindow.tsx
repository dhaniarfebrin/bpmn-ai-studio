import { useRef } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { ChatHeader } from './components/ChatHeader';
import { ChatMessagesArea } from './components/ChatMessagesArea';
import { ChatInputArea } from './components/ChatInputArea';
import { LaneConversionModal } from './components/LaneConversionModal';
import { AlertBanners } from './components/AlertBanners';

export function ChatWindow() {
  const { state, actions } = useChatLogic();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFocusInput = () => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    actions.onSubmit(handleFocusInput);
  };

  const handleDismissRenderError = () => {
    actions.setRenderError(null);
    actions.setLastFailedInput(null);
  };

  return (
    <div className="flex flex-col h-full bg-white relative">
      <ChatHeader isConfigured={state.isConfigured} provider={state.provider} />

      <AlertBanners
        error={state.error}
        renderError={state.renderError}
        lastFailedInput={state.lastFailedInput}
        onRetry={actions.handleRetry}
        onDismissRenderError={handleDismissRenderError}
      />

      <ChatMessagesArea
        messages={state.messages}
        isLoading={state.isLoading}
        messagesEndRef={messagesEndRef}
      />

      <ChatInputArea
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
      />

      <LaneConversionModal
        show={state.showLaneConversionModal}
        onConfirm={actions.handleLaneConversionConfirm}
        onCancel={actions.handleLaneConversionCancel}
      />
    </div>
  );
}
