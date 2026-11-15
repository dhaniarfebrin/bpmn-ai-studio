import { useT } from '@/i18n';
import { Section } from './Section';

const TONES = {
  lay: { card: 'border-indigo-200 bg-indigo-50', kicker: 'text-indigo-800' },
  tech: { card: 'border-slate-200 bg-white', kicker: 'text-amber-700' },
} as const;

export function Audience() {
  const t = useT();
  return (
    <Section title={t('landing.audience.title')} testId="landing-audience">
      <div className="grid gap-6 md:grid-cols-2">
        {(['lay', 'tech'] as const).map((who) => (
          <div
            key={who}
            data-reveal="aud"
            className={`flex flex-col gap-3.5 rounded-[18px] border p-9 transition duration-[250ms] hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_16px_36px_rgba(15,23,42,0.10)] ${TONES[who].card}`}
          >
            <p className={`text-sm font-bold uppercase tracking-wider ${TONES[who].kicker}`}>{t(`landing.audience.${who}.title`)}</p>
            <h3 className="text-[28px] font-bold leading-tight tracking-tight text-slate-900">{t(`landing.audience.${who}.headline`)}</h3>
            <p className="text-lg leading-relaxed text-slate-700">{t(`landing.audience.${who}.body`)}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
