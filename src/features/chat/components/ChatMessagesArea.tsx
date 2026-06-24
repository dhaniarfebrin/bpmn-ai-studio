import { Loader } from 'lucide-react';
import type { ChatMessage } from '../types';

interface ChatMessagesAreaProps {
  messages: ChatMessage[];
  isLoading: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
}

export function ChatMessagesArea({ messages, isLoading, messagesEndRef }: ChatMessagesAreaProps) {
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
      {messages.length === 0 ? (
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Hello! I'm your BPMN AI Assistant. Describe the business process you'd like to
              diagram, and I'll generate a BPMN model for you.
            </p>
          </div>
        </div>
      ) : (
        messages.map((message, idx) => {
          const isUser = message.role === 'user';
          return (
            <div key={idx} className={isUser ? 'flex justify-end' : 'flex items-start gap-3'}>
              {isUser ? (
                <div className="max-w-xs bg-indigo-100 rounded-lg px-3 py-2">
                  <p className="text-xs font-medium text-indigo-900 mb-1 text-right">You</p>
                  <p className="text-sm text-indigo-900 break-words whitespace-pre-wrap">
                    {message.display}
                  </p>
                </div>
              ) : (
                <div className="flex-1 border-l-2 border-indigo-600 pl-3">
                  <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
                  <p className="text-sm text-slate-700 leading-relaxed break-words whitespace-pre-wrap">
                    {message.display}
                  </p>
                </div>
              )}
            </div>
          );
        })
      )}

      {isLoading && (
        <div className="flex items-start gap-3">
          <div className="flex-1 border-l-2 border-indigo-600 pl-3">
            <p className="text-xs font-medium text-slate-600 mb-1">AI</p>
            <p className="text-sm text-slate-700 flex items-center gap-2">
              <Loader className="w-3 h-3 animate-spin" />
              <span>Generating response...</span>
            </p>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}
