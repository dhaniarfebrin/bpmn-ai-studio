import { CornerDownRight, MessagesSquare } from 'lucide-react';
import { getCurrentLocale, useT } from '@/i18n';
import { listTemplates } from '../templates';
import { SparkIcon } from './SparkIcon';

// Each example shows a short label; a pick puts the full prompt in the composer.
const EXAMPLES = [
  { prompt: 'empty.example1', label: 'empty.example1Label' },
  { prompt: 'empty.example2', label: 'empty.example2Label' },
  { prompt: 'empty.example3', label: 'empty.example3Label' },
] as const;

interface EmptyStateProps {
  onPick: (text: string) => void;
  // "Interview me": the assistant asks one question at a time. Only shown when the caller can start it.
  onInterview?: () => void;
  // The template section only shows when the caller can load one.
  onTemplate?: (id: string) => void;
}

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

/** First-run content of the Assistant sheet: what to do, examples to start from, then templates. */
export function EmptyState({ onPick, onInterview, onTemplate }: EmptyStateProps) {
  const t = useT();
  return (
    <div className="assistant-scroll">
      <div className="flex flex-col gap-[18px] px-[18px] pb-5 pt-1.5">
        <div>
          <div className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <SparkIcon size={18} />
          </div>
          <h2 className="text-[19px] font-semibold leading-normal tracking-[-0.015em] text-slate-900">{t('empty.heading')}</h2>
          <p className="mt-1 text-[13.5px] leading-normal text-slate-600">{t('empty.hint')}</p>
        </div>
        {onInterview && (
          <button
            type="button"
            onClick={onInterview}
            data-testid="interview-start"
            className={`flex w-full items-center gap-2.5 rounded-xl border border-hair bg-white px-3 py-[9px] text-left text-[13px] font-medium leading-normal text-slate-900 transition-colors duration-150 hover:bg-surface-2 motion-reduce:transition-none ${FOCUS}`}
          >
            <MessagesSquare aria-hidden="true" className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
            <span className="min-w-0">{t('interview.start')}</span>
          </button>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="fl-overline">{t('empty.try')}</h3>
          {EXAMPLES.map(({ prompt, label }) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPick(t(prompt))}
              title={t(prompt)}
              className={`flex w-full items-center gap-2.5 rounded-xl border border-hair bg-white px-3 py-[9px] text-left text-[13px] leading-normal text-slate-600 transition-colors duration-150 hover:bg-surface-2 motion-reduce:transition-none ${FOCUS}`}
            >
              <CornerDownRight aria-hidden="true" className="h-3.5 w-3.5 flex-none text-slate-400" />
              <span className="min-w-0">{t(label)}</span>
            </button>
          ))}
        </section>
        {onTemplate && (
          <section className="flex flex-col gap-2">
            <h3 className="fl-overline">{t('templates.heading')}</h3>
            <div className="grid grid-cols-2 gap-2">
              {listTemplates(getCurrentLocale()).map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => onTemplate(template.id)}
                  className={`flex flex-col items-stretch justify-start rounded-xl border border-hair bg-white px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2 motion-reduce:transition-none ${FOCUS}`}
                >
                  <span className="block text-[13px] font-semibold leading-normal text-slate-900">{template.title}</span>
                  <span className="mt-0.5 line-clamp-2 text-xs leading-[1.4] text-slate-400">{template.summary}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
