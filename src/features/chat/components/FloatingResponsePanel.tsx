import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react';
import { ChatMessagesArea } from './ChatMessagesArea';
import type { ChatMessage } from '../types';
import { useT } from '@/i18n';

interface FloatingResponsePanelProps {
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  onPickOption?: (prompt: string, option: string) => void;
  /** Set by the owner when it needs to know, or change, whether the panel is open. */
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
}

export function FloatingResponsePanel({ messages, isLoading, progress, onPickOption, expanded: controlled, onExpandedChange }: FloatingResponsePanelProps) {
  const t = useT();
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = controlled ?? ownExpanded;
  const setExpanded = useCallback(
    (open: boolean) => {
      setOwnExpanded(open);
      onExpandedChange?.(open);
    },
    [onExpandedChange],
  );
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const prevLengthRef = useRef(0);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Auto-expand when a new assistant message arrives.
  useEffect(() => {
    const len = messages.length;
    const last = messages[len - 1];
    const shouldExpand = len > prevLengthRef.current && last?.role === 'assistant';
    prevLengthRef.current = len;
    if (!shouldExpand) return;
    const id = requestAnimationFrame(() => setExpanded(true));
    return () => cancelAnimationFrame(id);
  }, [messages, setExpanded]);

  // Scroll to bottom when expanded + messages change.
  useEffect(() => {
    if (expanded && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [expanded, messages, isLoading]);

  const assistantCount = messages.filter((m) => m.role === 'assistant').length;

  // Nothing to show yet.
  if (messages.length === 0 && !isLoading) return null;

  return (
    <>
      {/* Corner launcher: a round, separate control, never part of the prompt card. */}
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="chat-toggle pointer-events-auto flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white text-sm text-slate-700 shadow-md hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        data-testid="assistant-toggle"
        aria-expanded={expanded}
        aria-controls="assistant-panel-body"
        aria-label={expanded ? t('chat.hidePanel') : t('chat.expandPanel')}
      >
        <MessageSquare className="h-4 w-4 flex-shrink-0 text-indigo-600" />
        <span className="chat-toggle-label font-medium">{t('chat.assistant')}</span>
        {assistantCount > 0 && (
          <span className="chat-toggle-count rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
            {assistantCount}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="chat-toggle-chevron h-3 w-3 text-slate-400" />
        ) : (
          <ChevronUp className="chat-toggle-chevron h-3 w-3 text-slate-400" />
        )}
      </button>

      {expanded && (
        <div
          id="assistant-panel-body"
          role="region"
          aria-label={t('chat.assistant')}
          data-testid="assistant-panel"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setExpanded(false);
            toggleRef.current?.focus();
          }}
          className="chat-panel pointer-events-auto flex min-h-0 flex-col"
        >
          <div className="chat-panel-body flex min-h-0 w-full flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            {/* Header */}
            <div className="flex flex-shrink-0 items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-indigo-600" />
                <span className="text-sm font-semibold text-slate-800">{t('chat.assistant')}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  toggleRef.current?.focus();
                }}
                className="text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label={t('chat.collapsePanel')}
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>

            {/* Messages */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <ChatMessagesArea
                messages={messages}
                isLoading={isLoading}
                progress={progress}
                messagesEndRef={messagesEndRef}
                onPickOption={onPickOption}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
