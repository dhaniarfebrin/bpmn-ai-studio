import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { MessageSquare, PanelLeftClose } from 'lucide-react';
import { SparkIcon } from './SparkIcon';
import { ChatMessagesArea } from './ChatMessagesArea';
import { EmptyState } from './EmptyState';
import type { ChatMessage } from '../types';
import { useT } from '@/i18n';

interface AssistantSheetProps {
  open: boolean;
  /** Cannot be minimized now (an empty start: the composer is the only way in). */
  forced: boolean;
  /** Below 1024px: an overlay drawer with a scrim. */
  narrow: boolean;
  unread: boolean;
  shortcutLabel: string;
  onOpen: () => void;
  onClose: () => void;
  onAskAi: () => void;
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  revealStatus?: string | null;
  onSkipReveal?: () => void;
  /** The diagram is still empty: with no conversation the sheet offers examples and templates. */
  showExamples: boolean;
  onPickOption: (prompt: string, option: string) => void;
  onPickSuggestion?: (text: string) => void;
  onPickExample: (text: string) => void;
  onInterview?: () => void;
  onTemplate: (id: string) => void;
  /** The composer, docked at the bottom of the sheet. */
  children: ReactNode;
}

/**
 * The Assistant: a floating card on the left that holds the conversation with the composer docked at its bottom.
 * Minimized, it is a small floating pill with two buttons (open, ask). Below 1024px it is a drawer over the canvas.
 */
export function AssistantSheet({
  open,
  forced,
  narrow,
  unread,
  shortcutLabel,
  onOpen,
  onClose,
  onAskAi,
  messages,
  isLoading,
  progress,
  revealStatus,
  onSkipReveal,
  showExamples,
  onPickOption,
  onPickSuggestion,
  onPickExample,
  onInterview,
  onTemplate,
  children,
}: AssistantSheetProps) {
  const t = useT();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const railOpenRef = useRef<HTMLButtonElement>(null);

  // Follow the conversation: a new message or the loading row scrolls into view. Scroll the list itself:
  // scrollIntoView would also scroll the overflow:hidden canvas area and shift the notices up under the top bar.
  useEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    if (!open || !list) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo?.({ top: list.scrollHeight, behavior: calm ? 'auto' : 'smooth' });
  }, [open, messages, isLoading, revealStatus]);

  const close = () => {
    onClose();
    railOpenRef.current?.focus();
  };

  return (
    <aside
      className="assistant-dock"
      data-open={open}
      data-narrow={narrow}
      data-testid="assistant-dock"
    >
      {narrow && open && <div className="assistant-scrim" onClick={close} aria-hidden="true" data-testid="assistant-scrim" />}

      <nav className="assistant-rail fl-pill" aria-label={t('chat.rail')} data-testid="assistant-rail" data-chrome="left">
        <button
          ref={railOpenRef}
          type="button"
          onClick={onOpen}
          className="fl-btn icon"
          aria-label={t('chat.expandPanel')}
          aria-expanded={open}
          aria-controls="assistant-panel-body"
          title={t('chat.expandPanel')}
        >
          <MessageSquare className="h-[18px] w-[18px]" />
          {unread && (
            <span className="assistant-unread" data-testid="assistant-unread" role="img" aria-label={t('chat.unread')} />
          )}
        </button>
        <div className="fl-sep" aria-hidden="true" />
        <button
          type="button"
          onClick={onAskAi}
          className="fl-btn font-semibold text-[var(--accent)] hover:text-[var(--accent)]"
          aria-label={t('chat.askAi')}
          title={t('chat.askAiTitle', { key: shortcutLabel })}
        >
          <SparkIcon />
          {t('chat.askAi')}
          <span className="fl-kbd">{shortcutLabel}</span>
        </button>
      </nav>

      <section
        id="assistant-panel-body"
        role="region"
        aria-label={t('chat.assistant')}
        data-testid="assistant-panel"
        data-chrome="left"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || forced) return;
          event.stopPropagation();
          close();
        }}
        className="assistant-sheet fl-card"
      >
        <header className="flex h-[52px] flex-none items-center justify-between pl-[18px] pr-2.5">
          <h2 className="fl-title text-slate-900">{t('chat.assistant')}</h2>
          {!forced && (
            <button
              type="button"
              onClick={close}
              className="fl-btn icon"
              aria-label={t('chat.collapsePanel')}
              title={t('chat.collapsePanel')}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </header>

        {showExamples ? (
          <EmptyState onPick={onPickExample} onInterview={onInterview} onTemplate={onTemplate} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <ChatMessagesArea
              messages={messages}
              isLoading={isLoading}
              progress={progress}
              revealStatus={revealStatus}
              onSkipReveal={onSkipReveal}
              messagesEndRef={messagesEndRef}
              onPickOption={onPickOption}
              onPickSuggestion={onPickSuggestion}
            />
          </div>
        )}

        {children}
      </section>
    </aside>
  );
}
