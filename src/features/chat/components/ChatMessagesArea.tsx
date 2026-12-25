import { Ban, CornerDownRight, FileText, Table2 } from 'lucide-react';
import { Fragment } from 'react';
import type { ChatMessage } from '../types';
import { ChangeList } from './ChangeList';
import { SparkIcon } from './SparkIcon';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { openForm } from '@/features/forms/useFormsActions';
import { openReqdocWith } from '@/features/reqdoc/reqdocStore';
import { MAX_SELECTION_CHIPS } from '@/lib/selectionContext';
import { useT } from '@/i18n';

interface ChatMessagesAreaProps {
  messages: ChatMessage[];
  isLoading: boolean;
  progress?: string | null;
  /** The text of the step the diagram is being drawn at; set while a reveal plays. */
  revealStatus?: string | null;
  onSkipReveal?: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onPickOption?: (prompt: string, option: string) => void;
  onPickSuggestion?: (text: string) => void;
}

const BULLET = /^\s*(?:[-*•])\s+/;

// "View table": the Decisions workspace on the decision the reply is about.
function openDecision(id: string) {
  const store = useDmnStore.getState();
  if (store.workspaceOpen) {
    store.api?.open(id);
    return;
  }
  useDmnStore.setState({ focusId: id });
  store.openWorkspace();
}

// `**bold**` lead-ins read as emphasis; everything else stays literal text.
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
    ) : (
      part
    ),
  );
}

// The cells of a "| a | b |" line; "\|" is a literal pipe and <br> a line break.
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'));

// A table starts at a line with pipes whose next line is a "|---|---|" divider with as many columns.
function startsTable(line: string, next: string | undefined) {
  if (!line.includes('|') || !next?.includes('|')) return false;
  const divider = cellsOf(next);
  return divider.length === cellsOf(line).length && divider.every((cell) => /^:?-+:?$/.test(cell));
}

function ReplyTable({ lines }: { lines: string[] }) {
  const [head, ...rows] = lines.map(cellsOf);
  return (
    <div className="overflow-x-auto rounded-lg border border-hair">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead className="bg-surface-2">
          <tr>
            {head.map((cell, index) => (
              <th key={index} scope="col" className="min-w-[100px] px-2.5 py-1.5 align-top font-semibold">
                {inline(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-hair">
              {head.map((_, index) => (
                <td key={index} className="whitespace-pre-line px-2.5 py-1.5 align-top">
                  {inline(row[index] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Plain reply text, with "- item" lines shown as a bulleted list and pipe tables as tables.
function ReplyText({ text }: { text: string }) {
  const blocks: { bullets: boolean; table?: boolean; lines: string[] }[] = [];
  const source = text.split('\n');
  for (let i = 0; i < source.length; i++) {
    const line = source[i];
    if (!line.trim()) continue;
    if (startsTable(line, source[i + 1])) {
      const lines = [line];
      for (i += 2; source[i]?.includes('|'); i++) lines.push(source[i]);
      i--; // the loop steps past the table's last line
      blocks.push({ bullets: false, table: true, lines });
      continue;
    }
    const bullets = BULLET.test(line);
    const last = blocks[blocks.length - 1];
    if (last && last.bullets === bullets && bullets) last.lines.push(line.replace(BULLET, ''));
    else blocks.push({ bullets, lines: [bullets ? line.replace(BULLET, '') : line] });
  }
  return (
    <div className="break-words [&>*+*]:mt-1.5">
      {blocks.map((block, index) =>
        block.table ? (
          <ReplyTable key={index} lines={block.lines} />
        ) : block.bullets ? (
          <ul key={index} className="list-disc pl-[18px]">
            {block.lines.map((line, lineIndex) => (
              <li key={lineIndex} className="my-[3px]">
                {inline(line)}
              </li>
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
    <div className="flex gap-2.5 text-[14px] leading-normal text-slate-800">
      <span className="mt-px flex h-6 w-6 flex-none items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
        <SparkIcon size={14} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="sr-only">{t('chat.ai')}</span>
        {children}
      </div>
    </div>
  );
}

export function ChatMessagesArea({
  messages,
  isLoading,
  progress,
  revealStatus,
  onSkipReveal,
  messagesEndRef,
  onPickOption,
  onPickSuggestion,
}: ChatMessagesAreaProps) {
  const t = useT();
  return (
    <div className="assistant-scroll">
      <div className="flex flex-col gap-4 px-[18px] pb-5 pt-2">
        {messages.length === 0 ? (
          <AssistantRow>
            <p>{t('chat.greeting')}</p>
          </AssistantRow>
        ) : (
          messages.map((message, idx) => {
            if (message.role === 'user') {
              return (
                <div key={idx} className="flex flex-col items-end gap-1.5">
                  <div className="max-w-[86%] rounded-[16px_16px_6px_16px] border border-hair bg-surface-2 px-[13px] py-[9px] text-[14px] leading-normal text-slate-900">
                    <span className="sr-only">{t('chat.you')}</span>
                    <p className="whitespace-pre-wrap break-words">{message.display}</p>
                  </div>
                  {message.selection && message.selection.length > 0 && (
                    <p
                      className="flex max-w-[86%] flex-wrap justify-end gap-1 text-xs text-slate-500"
                      title={message.selection.join(', ')}
                      data-testid="message-selection"
                    >
                      <span className="sr-only">{t('chat.selection.label')}</span>
                      {message.selection.slice(0, MAX_SELECTION_CHIPS).map((label, labelIndex) => (
                        <span key={labelIndex} className="max-w-full truncate rounded-full bg-surface-3 px-2 py-0.5">
                          {label}
                        </span>
                      ))}
                      {message.selection.length > MAX_SELECTION_CHIPS && (
                        <span className="rounded-full bg-surface-3 px-2 py-0.5">
                          {t('chat.selection.more', { n: message.selection.length - MAX_SELECTION_CHIPS })}
                        </span>
                      )}
                    </p>
                  )}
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
              <Fragment key={idx}>
                <AssistantRow>
                  {message.display.trim() && <ReplyText text={message.display} />}
                  {message.changes && message.changes.length > 0 && <ChangeList changes={message.changes} />}
                  {message.openDecision && (
                    <button
                      type="button"
                      data-testid="chat-view-table"
                      onClick={() => openDecision(message.openDecision as string)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-hair bg-white px-2.5 py-1 text-[12.5px] text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none"
                    >
                      <Table2 aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                      {t('dmn.chat.view')}
                    </button>
                  )}
                  {message.openForm && (
                    <button
                      type="button"
                      data-testid="chat-open-form"
                      onClick={() => openForm(message.openForm as string)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-hair bg-white px-2.5 py-1 text-[12.5px] text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none"
                    >
                      <FileText aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                      {t(message.openFormReview ? 'forms.chat.review' : 'forms.chat.open')}
                    </button>
                  )}
                  {message.openReqdoc && (
                    <button
                      type="button"
                      data-testid="chat-open-reqdoc"
                      onClick={() => openReqdocWith(message.openReqdoc as 'prd' | 'srs')}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-hair bg-white px-2.5 py-1 text-[12.5px] text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none"
                    >
                      <FileText aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                      {t('reqdoc.chat.open')}
                    </button>
                  )}
                </AssistantRow>
                {/* Suggestions of an answer: only the latest message takes a click, like the picks below. */}
                {message.suggestions && message.suggestions.length > 0 && (
                  <div role="group" aria-label={t('chat.suggestOptions')} className="-mt-3.5 flex flex-col gap-2">
                    {message.suggestions.map((suggestion, suggestionIndex) => (
                      <button
                        key={suggestionIndex}
                        type="button"
                        data-testid="chat-suggestion"
                        disabled={isLoading || !onPickSuggestion || idx !== messages.length - 1}
                        onClick={() => onPickSuggestion?.(suggestion)}
                        className="flex w-full items-center gap-2.5 rounded-xl border border-hair bg-white px-3 py-[9px] text-left text-[13px] leading-normal text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 motion-reduce:transition-none"
                      >
                        <CornerDownRight aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                        <span className="min-w-0 break-words">{suggestion}</span>
                      </button>
                    ))}
                  </div>
                )}
                {/* Only the latest question takes a pick; answered ones stay inert, also after a reload. */}
                {message.clarify && (
                  <div role="group" aria-label={t('chat.clarifyOptions')} className="-mt-3.5 flex flex-col gap-2">
                    {message.clarify.options.map((option, optionIndex) => (
                      <button
                        key={optionIndex}
                        type="button"
                        disabled={isLoading || !onPickOption || idx !== messages.length - 1}
                        onClick={() => message.clarify && onPickOption?.(message.clarify.prompt, option)}
                        className="flex w-full items-center gap-2.5 rounded-xl border border-hair bg-white px-3 py-[9px] text-left text-[13px] leading-normal text-slate-600 transition-colors duration-150 hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 motion-reduce:transition-none"
                      >
                        <CornerDownRight aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
                        <span className="min-w-0 break-words">{option}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Fragment>
            );
          })
        )}

        {revealStatus && (
          // The text changes with every element: a screen reader would be flooded, and the completion notice
          // already announces the result. The button stays reachable by keyboard.
          <div data-testid="reveal-status" className="flex items-center gap-2.5 text-[13.5px] leading-normal text-slate-900">
            <span
              aria-hidden="true"
              className="reveal-live flex h-6 w-6 flex-none items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
            >
              <SparkIcon size={14} />
            </span>
            <span aria-hidden="true" className="min-w-0 flex-1 truncate">
              {revealStatus}
            </span>
            <button type="button" onClick={onSkipReveal} className="fl-btn !h-[26px] !px-2 !text-xs">
              {t('reveal.skip')}
            </button>
          </div>
        )}

        {isLoading && !revealStatus && (
          <AssistantRow>
            <p role="status" className="flex items-center gap-2.5 pt-0.5 text-[13.5px] text-slate-900">
              <span className="flex h-5 w-5 flex-none items-center justify-center">
                <span className="assistant-spin" aria-hidden="true" />
              </span>
              <span>{t('chat.generating')}</span>
              {progress && <span className="fl-meta">{progress}</span>}
            </p>
          </AssistantRow>
        )}
      </div>
      <div ref={messagesEndRef} aria-hidden="true" />
    </div>
  );
}
