import { useT } from '@/i18n';
import { Section } from './Section';

export function Faq() {
  const t = useT();
  return (
    <Section id="faq" title={t('landing.faq.title')} testId="landing-faq">
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-3">
        {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => (
          <details
            key={n}
            data-reveal="faq"
            className="group rounded-[14px] border border-slate-200 bg-white px-[22px] transition-[border-color,box-shadow] duration-200 hover:border-indigo-200 open:border-indigo-400 open:shadow-[0_8px_24px_rgba(67,56,202,0.08)]"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold text-slate-900 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-indigo-400 [&::-webkit-details-marker]:hidden">
              {t(`landing.faq.${n}.q`)}
              <span className="text-2xl font-medium text-indigo-700" aria-hidden>
                <span className="group-open:hidden">+</span>
                <span className="hidden group-open:inline">{'−'}</span>
              </span>
            </summary>
            <p className="mb-5 leading-relaxed text-slate-600">{t(`landing.faq.${n}.a`)}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
