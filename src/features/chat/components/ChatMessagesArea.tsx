import { Ban, CornerDownRight, Loader, Sparkles } from 'lucide-react';
import type { ChatMessage } from '../types';
import { ChangeList } from './ChangeList';
import { useT } from '@/i18n';

interface ChatMessagesAreaProps {
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onPickOption?: (prompt: string, option: string) => void;
}

const BULLET = /^\s*(?:[-*•])\s+/;

// `**bold**` lead-ins read as emphasis; everything else stays literal text.
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={index} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>
    ) : (
      part
    ),
  );
}

// Plain reply text, with "- item" lines shown as a bulleted list.
function ReplyText({ text }: { text: string }) {
  const blocks: { bullets: boolean; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const bullets = BULLET.test(line);
    const last = blocks[blocks.length - 1];
    if (last && last.bullets === bullets && bullets) last.lines.push(line.replace(BULLET, ''));
    else blocks.push({ bullets, lines: [bullets ? line.replace(BULLET, '') : line] });
  }
  return (
    <div className="flex flex-col gap-2 break-words text-sm leading-6 text-slate-700">
      {blocks.map((block, index) =>
        block.bullets ? (
          <ul key={index} className="list-disc space-y-1 pl-5 marker:text-slate-400">
            {block.lines.map((line, lineIndex) => (
              <li key={lineIndex}>{inline(line)}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{inline(block.lines[0])}</p>
        ),
      )}
    </div>
  );
}

function AssistantRow({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="flex items-start gap-2.5">
      <Sparkles aria-hidden="true" className="mt-1 h-4 w-4 flex-shrink-0 text-indigo-500" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <span className="sr-only">{t('chat.ai')}</span>
        {children}
      </div>
    </div>
  );
}

export function ChatMessagesArea({ messages, isLoading, progress, messagesEndRef, onPickOption }: ChatMessagesAreaProps) {
  const t = useT();
  return (
    <div className="flex-1 overflow-y-auto overscroll-contain bg-white px-4 py-4 [mask-image:linear-gradient(to_bottom,transparent,black_16px,black_calc(100%-16px),transparent)]">
      <div className="flex flex-col gap-4">
        {messages.length === 0 ? (
          <AssistantRow>
            <p className="text-sm leading-6 text-slate-700">{t('chat.greeting')}</p>
          </AssistantRow>
        ) : (
          messages.map((message, idx) => {
            if (message.role === 'user') {
              return (
                <div key={idx} className="flex flex-col items-end gap-1.5">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-slate-100 px-3.5 py-2">
                    <span className="sr-only">{t('chat.you')}</span>
                    <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-900">{message.display}</p>
                  </div>
                  {message.cancelled && (
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Ban aria-hidden="true" className="h-3.5 w-3.5" />
                      {t('chat.cancelled')}
                    </p>
                  )}
                </div>
              );
            }
            return (
              <AssistantRow key={idx}>
                {message.display.trim() && <ReplyText text={message.display} />}
                {message.changes && message.changes.length > 0 && <ChangeList changes={message.changes} />}
                {/* Only the latest question takes a pick; answered ones stay inert, also after a reload. */}
                {message.clarify && (
                  <div role="group" aria-label={t('chat.clarifyOptions')} className="flex flex-col gap-2">
                    {message.clarify.options.map((option, optionIndex) => (
                      <button
                        key={optionIndex}
                        type="button"
                        disabled={isLoading || !onPickOption || idx !== messages.length - 1}
                        onClick={() => message.clarify && onPickOption?.(message.clarify.prompt, option)}
                        className="flex w-full items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left text-sm leading-5 text-slate-700 transition-colors duration-150 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 motion-reduce:transition-none"
                      >
                        <CornerDownRight aria-hidden="true" className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
                        <span className="min-w-0 break-words">{option}</span>
                      </button>
                    ))}
                  </div>
                )}
              </AssistantRow>
            );
          })
        )}

        {isLoading && (
          <AssistantRow>
            <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
              <Loader aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              <span>{t('chat.generating')}</span>
              {progress && <span className="text-xs text-slate-400">{progress}</span>}
            </p>
          </AssistantRow>
        )}
      </div>
      <div ref={messagesEndRef} aria-hidden="true" />
    </div>
  );
}
