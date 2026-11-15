import { useT } from '@/i18n';
import { Section } from './Section';

export function Features() {
  const t = useT();
  return (
    <Section title={t('landing.features.title')} testId="landing-features">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => (
          <li key={n} className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="font-medium text-slate-900">{t(`landing.feature.${n}.title`)}</h3>
            <p className="text-sm text-slate-600">{t(`landing.feature.${n}.body`)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
