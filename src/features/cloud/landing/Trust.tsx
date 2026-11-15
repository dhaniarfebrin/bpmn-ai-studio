import { ShieldCheck } from 'lucide-react';
import { useT } from '@/i18n';
import { Section } from './Section';

// The three points live under one key group (landing.trust.*): when managed AI ships, point 2 is a one-place edit.
export function Trust() {
  const t = useT();
  return (
    <Section
      title={t('landing.trust.title')}
      testId="landing-trust"
      band="border-y border-indigo-200 bg-indigo-50"
    >
      <ul className="grid gap-6 md:grid-cols-3">
        {([1, 2, 3] as const).map((n) => (
          <li key={n} data-reveal="trust" className="flex items-start gap-3.5">
            <ShieldCheck className="mt-0.5 h-7 w-7 flex-none text-indigo-700" aria-hidden />
            <p className="text-[17px] leading-relaxed text-slate-800">{t(`landing.trust.${n}`)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
