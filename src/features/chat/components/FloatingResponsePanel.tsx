import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react';
import { ChatMessagesArea } from './ChatMessagesArea';
import type { ChatMessage } from '../types';
import { useT } from '@/i18n';

interface FloatingResponsePanelProps {
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  onPickOption?: (prompt: string, option: string) => void;
}

export function FloatingResponsePanel({ messages, isLoading, progress, onPickOption }: FloatingResponsePanelProps) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const prevLengthRef = useRef(0);

  // Auto-expand when a new assistant message arrives.
  useEffect(() => {
    const len = messages.length;
    const last = messages[len - 1];
    const shouldExpand = len > prevLengthRef.current && last?.role === 'assistant';
    prevLengthRef.current = len;
    if (!shouldExpand) return;
    const id = requestAnimationFrame(() => setExpanded(true));
    return () => cancelAnimationFrame(id);
  }, [messages]);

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
    <div
      className={`chat-panel pointer-events-auto flex min-h-0 flex-col items-start ${expanded ? 'chat-panel-open' : ''}`}
      data-testid="assistant-panel"
    >
      {expanded ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-lg chat-panel-body flex flex-col min-h-0 w-full">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 flex-shrink-0">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              <span className="text-sm font-semibold text-slate-800">{t('chat.assistant')}</span>
              {isLoading && progress && (
                <span className="text-xs text-slate-400 whitespace-nowrap">{progress}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-slate-400 hover:text-slate-700"
              aria-label={t('chat.collapsePanel')}
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-hidden flex flex-col min-h-0">
            <ChatMessagesArea
              messages={messages}
              isLoading={isLoading}
              messagesEndRef={messagesEndRef}
              onPickOption={onPickOption}
            />
          </div>
        </div>
      ) : (
        // Collapsed pill
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex items-center gap-2 bg-white border border-slate-200 rounded-full px-3 py-1.5 shadow-md text-sm text-slate-700 hover:bg-slate-50"
          aria-label={t('chat.expandPanel')}
        >
          <MessageSquare className="w-4 h-4 text-indigo-600" />
          <span className="font-medium">{t('chat.assistant')}</span>
          {isLoading && progress && (
            <span className="text-xs text-slate-400 whitespace-nowrap">{progress}</span>
          )}
          {assistantCount > 0 && (
            <span className="bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-full px-1.5 py-0.5">
              {assistantCount}
            </span>
          )}
          <ChevronUp className="w-3 h-3 text-slate-400" />
        </button>
      )}
    </div>
  );
}
