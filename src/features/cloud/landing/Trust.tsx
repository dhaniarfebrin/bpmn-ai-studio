import { useT } from '@/i18n';
import { Section } from './Section';

// The three points live under one key group (landing.trust.*): when managed AI ships, point 2 is a one-place edit.
export function Trust() {
  const t = useT();
  return (
    <Section title={t('landing.trust.title')} testId="landing-trust">
      <ul className="mx-auto flex max-w-2xl list-disc flex-col gap-2 pl-5 text-slate-700">
        {([1, 2, 3] as const).map((n) => (
          <li key={n}>{t(`landing.trust.${n}`)}</li>
        ))}
      </ul>
    </Section>
  );
}
