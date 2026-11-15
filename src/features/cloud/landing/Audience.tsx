import { useT } from '@/i18n';
import { Section } from './Section';

export function Audience() {
  const t = useT();
  return (
    <Section title={t('landing.audience.title')} testId="landing-audience">
      <div className="grid gap-4 sm:grid-cols-2">
        {(['lay', 'tech'] as const).map((who) => (
          <div key={who} className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="font-medium text-slate-900">{t(`landing.audience.${who}.title`)}</h3>
            <p className="text-sm text-slate-600">{t(`landing.audience.${who}.body`)}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
