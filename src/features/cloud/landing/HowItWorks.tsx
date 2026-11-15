import { useT } from '@/i18n';
import { Section } from './Section';

export function HowItWorks() {
  const t = useT();
  return (
    <Section id="how" title={t('landing.how.title')} sub={t('landing.how.sub')} testId="landing-how">
      <ol className="grid gap-5 md:grid-cols-3">
        {([1, 2, 3] as const).map((n) => (
          <li
            key={n}
            data-reveal="step"
            className="flex flex-col gap-3.5 rounded-[18px] border border-slate-200 bg-white p-7 transition duration-[250ms] hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_16px_36px_rgba(15,23,42,0.10)]"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-700 text-xl font-bold text-white">{n}</span>
            <h3 className="text-[22px] font-bold tracking-tight text-slate-900">{t(`landing.how.${n}.title`)}</h3>
            <p className="leading-relaxed text-slate-600">{t(`landing.how.${n}.body`)}</p>
            <p className="mt-auto rounded-[10px] bg-slate-100 px-3.5 py-3 text-[15px] leading-snug text-slate-700">{t(`landing.how.${n}.ex`)}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
