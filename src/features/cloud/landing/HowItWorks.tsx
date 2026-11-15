import { useT } from '@/i18n';
import { Section } from './Section';

export function HowItWorks() {
  const t = useT();
  return (
    <Section title={t('landing.how.title')} testId="landing-how">
      <ol className="grid gap-4 sm:grid-cols-3">
        {([1, 2, 3] as const).map((n) => (
          <li key={n} className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-4">
            <span className="text-sm font-medium text-slate-500">{n}</span>
            <h3 className="font-medium text-slate-900">{t(`landing.how.${n}.title`)}</h3>
            <p className="text-sm text-slate-600">{t(`landing.how.${n}.body`)}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
