import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { MessageSquare, PanelLeftClose, Sparkles } from 'lucide-react';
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
  /** The diagram is still empty: with no conversation the sheet offers examples and templates. */
  showExamples: boolean;
  onPickOption: (prompt: string, option: string) => void;
  onPickExample: (text: string) => void;
  onTemplate: (id: string) => void;
  /** The composer, docked at the bottom of the sheet. */
  children: ReactNode;
}

const RAIL_BUTTON =
  'relative flex h-9 w-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

/**
 * The Assistant: a floating card on the left that holds the conversation with the composer docked at its bottom.
 * Minimized, it is a small floating card with two buttons (open, ask). Below 1024px it is a drawer over the canvas.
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
  showExamples,
  onPickOption,
  onPickExample,
  onTemplate,
  children,
}: AssistantSheetProps) {
  const t = useT();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const railOpenRef = useRef<HTMLButtonElement>(null);

  // Follow the conversation: a new message or the loading row scrolls into view.
  useEffect(() => {
    if (open) messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [open, messages, isLoading]);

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

      <nav className="assistant-rail" aria-label={t('chat.rail')} data-testid="assistant-rail" data-chrome="left">
        <button
          ref={railOpenRef}
          type="button"
          onClick={onOpen}
          className={`${RAIL_BUTTON} text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
          aria-label={t('chat.expandPanel')}
          aria-expanded={open}
          aria-controls="assistant-panel-body"
          title={t('chat.expandPanel')}
        >
          <MessageSquare className="h-4 w-4" />
          {unread && (
            <span
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-600 ring-2 ring-white"
              data-testid="assistant-unread"
              role="img"
              aria-label={t('chat.unread')}
            />
          )}
        </button>
        <button
          type="button"
          onClick={onAskAi}
          className={`${RAIL_BUTTON} bg-indigo-600 text-white hover:bg-indigo-700`}
          aria-label={t('chat.askAi')}
          title={t('chat.askAiTitle', { key: shortcutLabel })}
        >
          <Sparkles className="h-4 w-4" />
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
        className="assistant-sheet"
      >
        <header className="flex h-12 flex-shrink-0 items-center justify-between pl-5 pr-3">
          <h2 className="text-[15px] font-semibold leading-6 text-slate-900">{t('chat.assistant')}</h2>
          {!forced && (
            <button
              type="button"
              onClick={close}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label={t('chat.collapsePanel')}
              title={t('chat.collapsePanel')}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </header>

        {showExamples ? (
          <EmptyState onPick={onPickExample} onTemplate={onTemplate} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <ChatMessagesArea
              messages={messages}
              isLoading={isLoading}
              progress={progress}
              messagesEndRef={messagesEndRef}
              onPickOption={onPickOption}
            />
          </div>
        )}

        {children}
      </section>
    </aside>
  );
}
