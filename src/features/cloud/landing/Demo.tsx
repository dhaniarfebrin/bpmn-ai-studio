import { useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { Section } from './Section';

const SHOTS = [
  { file: 'chat-to-diagram', tab: 'landing.demo.tab.chat', caption: 'landing.demo.chat' },
  { file: 'edit-by-chat', tab: 'landing.demo.tab.edit', caption: 'landing.demo.edit' },
  { file: 'forms-and-decisions', tab: 'landing.demo.tab.forms', caption: 'landing.demo.forms' },
  { file: 'requirements-doc', tab: 'landing.demo.tab.doc', caption: 'landing.demo.doc' },
] as const;

/** App screenshots (public/landing, one file per language): tabs pick one, shown in a browser-style frame. */
export function Demo() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const [current, setCurrent] = useState(0);
  const shot = SHOTS[current];
  return (
    <Section
      title={t('landing.demo.title')}
      sub={t('landing.demo.sub')}
      testId="landing-demo"
      band="bg-slate-900 text-white"
      dark
    >
      <div className="mb-8 flex flex-wrap justify-center gap-2.5" data-reveal="tabs">
        {SHOTS.map(({ file, tab }, i) => (
          <button
            key={file}
            type="button"
            aria-pressed={i === current}
            onClick={() => setCurrent(i)}
            className="min-h-12 rounded-full border border-slate-700 px-[18px] text-[15px] font-medium text-slate-300 transition duration-200 hover:bg-slate-800 hover:text-white aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-slate-900 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
          >
            {t(tab)}
          </button>
        ))}
      </div>
      <div
        data-reveal="frame"
        className="mx-auto max-w-[1040px] overflow-hidden rounded-2xl border border-slate-700 bg-slate-800 shadow-[0_30px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-2 border-b border-slate-700 px-4 py-3" aria-hidden>
          {[0, 1, 2].map((n) => (
            <i key={n} className="block h-[11px] w-[11px] rounded-full bg-slate-600" />
          ))}
        </div>
        <img
          key={shot.file}
          src={`/landing/${shot.file}-${locale}.webp`}
          width={1440}
          height={900}
          alt={t(shot.caption)}
          className="landing-fade block h-auto w-full"
          data-testid="landing-demo-image"
        />
      </div>
      <p className="mt-6 text-center text-lg font-medium text-slate-200" data-testid="landing-demo-caption" data-reveal="caption">
        {t(shot.caption)}
      </p>
    </Section>
  );
}
