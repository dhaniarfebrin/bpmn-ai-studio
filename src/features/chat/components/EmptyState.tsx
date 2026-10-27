import { useT } from '@/i18n';

const EXAMPLES = ['empty.example1', 'empty.example2', 'empty.example3'] as const;

interface EmptyStateProps {
  onPick: (text: string) => void;
}

export function EmptyState({ onPick }: EmptyStateProps) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute bottom-44 left-1/2 z-10 -translate-x-1/2 w-[min(640px,calc(100vw-2rem))]">
      <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <h2 className="text-base font-semibold text-slate-900">{t('empty.heading')}</h2>
        <div className="mt-3 space-y-2">
          {EXAMPLES.map((key) => {
            const text = t(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => onPick(text)}
                className="block w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {text}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-slate-500">{t('empty.hint')}</p>
      </div>
    </div>
  );
}
