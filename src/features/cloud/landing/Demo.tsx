import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { Section } from './Section';

const SHOTS = [
  { file: 'chat-to-diagram', caption: 'landing.demo.chat' },
  { file: 'edit-by-chat', caption: 'landing.demo.edit' },
  { file: 'forms-and-decisions', caption: 'landing.demo.forms' },
  { file: 'requirements-doc', caption: 'landing.demo.doc' },
] as const;

/** App screenshots (public/landing, one file per language), shown at about 960 px wide in a frame. */
export function Demo() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  return (
    <Section title={t('landing.demo.title')} testId="landing-demo">
      <div className="flex flex-col items-center gap-10">
        {SHOTS.map(({ file, caption }) => (
          <figure key={file} className="flex w-full max-w-[960px] flex-col gap-2">
            <img
              src={`/landing/${file}-${locale}.webp`}
              width={1440}
              height={900}
              loading="lazy"
              alt={t(caption)}
              className="h-auto w-full rounded-lg border border-slate-200 bg-white shadow-sm"
            />
            <figcaption className="text-center text-sm text-slate-600">{t(caption)}</figcaption>
          </figure>
        ))}
      </div>
    </Section>
  );
}
