import { useT } from '@/i18n';
import { Section } from './Section';

export function Faq() {
  const t = useT();
  return (
    <Section title={t('landing.faq.title')} testId="landing-faq">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
        {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => (
          <details key={n} className="rounded-lg border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer font-medium text-slate-900">{t(`landing.faq.${n}.q`)}</summary>
            <p className="mt-2 text-sm text-slate-600">{t(`landing.faq.${n}.a`)}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
