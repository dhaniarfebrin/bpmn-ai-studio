import { useEffect, useRef, useState } from 'react';
import { useChatLogic } from './hooks/useChatLogic';
import { FloatingResponsePanel } from './components/FloatingResponsePanel';
import { FloatingPromptCard } from './components/FloatingPromptCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CompletionToast } from './components/CompletionToast';
import { EmptyState } from './components/EmptyState';
import { Notice } from '@/components/notices';
import { useAppStore } from '@/store/useAppStore';
import { formatUsage } from '@/lib/usage';
import { formatCost } from '@/lib/modelPricing';
import { useT } from '@/i18n';

export function ChatWindow() {
  const t = useT();
  const { state, actions } = useChatLogic();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Whether the Assistant is in view: the completion toast repeats the reply only when it is not.
  const [assistantOpen, setAssistantOpen] = useState(false);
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
            assistantOpen={assistantOpen}
            onOpenAssistant={() => {
              setAssistantOpen(true);
              actions.dismissCompletion();
            }}
          />
        </Notice>
      )}

      <ConfirmDialog
        request={state.confirmRequest}
        onResolve={actions.resolveConfirmation}
      />

      {/* Bottom of the canvas overlay: examples above, then the dock: the prompt card always centred, the assistant toggle in the bottom-left corner and its panel in a row above, so none covers another. */}
      <div className="pointer-events-none flex min-h-0 w-full flex-1 flex-col justify-end gap-2">
        {!hasGraph && !state.isLoading && (
          <EmptyState
            onPick={(text) => {
              actions.setInput(text);
              inputRef.current?.focus();
            }}
            onTemplate={(id) => void actions.loadTemplate(id)}
          />
        )}

        <div className="chat-dock">
          <FloatingResponsePanel
            messages={state.messages}
            isLoading={state.isLoading}
            progress={state.progress}
            expanded={assistantOpen}
            onExpandedChange={setAssistantOpen}
            onPickOption={(prompt, option) =>
              void actions.pickOption(prompt, option, focusInput)
            }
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
            vision={state.vision}
            onAttach={actions.attachImage}
            onRemoveAttachment={actions.removeAttachment}
            error={state.error}
            renderError={state.renderError}
            blockedMessage={state.blockedMessage}
            lastFailedInput={state.lastFailedInput}
            onRetry={actions.handleRetry}
            onDismissError={() => actions.setError(null)}
            onDismissRenderError={handleDismissRenderError}
            onDismissBlocked={() => actions.setBlockedMessage(null)}
          />
        </div>
      </div>
    </>
  );
}
