import { CornerDownRight, Sparkles } from 'lucide-react';
import { getCurrentLocale, useT } from '@/i18n';
import { listTemplates } from '../templates';

const EXAMPLES = ['empty.example1', 'empty.example2', 'empty.example3'] as const;

interface EmptyStateProps {
  onPick: (text: string) => void;
  // The template section only shows when the caller can load one.
  onTemplate?: (id: string) => void;
}

const ROW =
  'flex w-full items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none';

/** First-run content of the Assistant sheet: examples to start from, then templates. */
export function EmptyState({ onPick, onTemplate }: EmptyStateProps) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pb-6 pt-2 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)]">
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold leading-6 text-slate-900">
          <Sparkles aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-indigo-500" />
          {t('empty.heading')}
        </h2>
        <div className="flex flex-col gap-2">
          {EXAMPLES.map((key) => {
            const text = t(key);
            return (
              <button key={key} type="button" onClick={() => onPick(text)} className={ROW}>
                <CornerDownRight aria-hidden="true" className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
                <span className="line-clamp-3 min-w-0 text-sm leading-5 text-slate-700">{text}</span>
              </button>
            );
          })}
        </div>
      </section>
      {onTemplate && (
        <section className="flex flex-col gap-3">
          <h3 className="text-xs font-medium leading-5 text-slate-500">{t('templates.heading')}</h3>
          <div className="flex flex-col gap-2">
            {listTemplates(getCurrentLocale()).map((template) => (
              <button key={template.id} type="button" onClick={() => onTemplate(template.id)} className={ROW}>
                <span className="min-w-0">
                  <span className="block text-sm font-medium leading-5 text-slate-900">{template.title}</span>
                  <span className="mt-0.5 line-clamp-2 block text-xs leading-4 text-slate-500">{template.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <p className="text-xs leading-5 text-slate-500">{t('empty.hint')}</p>
    </div>
  );
}
