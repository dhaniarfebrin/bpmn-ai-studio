import { Loader } from 'lucide-react';
import type { ChatMessage } from '../types';
import { useT } from '@/i18n';

interface ChatMessagesAreaProps {
  messages: ChatMessage[];
  isLoading: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onPickOption?: (prompt: string, option: string) => void;
}

export function ChatMessagesArea({ messages, isLoading, messagesEndRef, onPickOption }: ChatMessagesAreaProps) {
  const t = useT();
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
      {messages.length === 0 ? (
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">{t('chat.ai')}</p>
            <p className="text-sm text-slate-700 leading-relaxed">{t('chat.greeting')}</p>
          </div>
        </div>
      ) : (
        messages.map((message, idx) => {
          const isUser = message.role === 'user';
          return (
            <div key={idx} className={isUser ? 'flex justify-end' : 'flex items-start gap-3'}>
              {isUser ? (
                <div className="max-w-xs bg-indigo-100 rounded-lg px-3 py-2">
                  <p className="text-xs font-medium text-indigo-900 mb-1 text-right">{t('chat.you')}</p>
                  <p className="text-sm text-indigo-900 break-words whitespace-pre-wrap">
                    {message.display}
                  </p>
                </div>
              ) : (
                <div className="flex-1 border-l-2 border-indigo-600 pl-3">
                  <p className="text-xs font-medium text-slate-600 mb-1">{t('chat.ai')}</p>
                  <p className="text-sm text-slate-700 leading-relaxed break-words whitespace-pre-wrap">
                    {message.display}
                  </p>
                  {/* Only the latest question takes a pick; answered ones stay inert, also after a reload. */}
                  {message.clarify && (
                    <div role="group" aria-label={t('chat.clarifyOptions')} className="mt-2 flex flex-wrap gap-2">
                      {message.clarify.options.map((option, optionIndex) => (
                        <button
                          key={optionIndex}
                          type="button"
                          disabled={isLoading || !onPickOption || idx !== messages.length - 1}
                          onClick={() => message.clarify && onPickOption?.(message.clarify.prompt, option)}
                          className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}

      {isLoading && (
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">{t('chat.ai')}</p>
            <p className="text-sm text-slate-700 flex items-center gap-2">
              <Loader className="w-3 h-3 animate-spin" />
              <span>{t('chat.generating')}</span>
            </p>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}
