import { useT } from '@/i18n';
import { HeroVisual } from './HeroVisual';
import { SignInButton } from './SignInButton';

export function Hero({ onSignIn, waiting }: { onSignIn: () => void; waiting: boolean }) {
  const t = useT();
  // "Describe the process. Get the diagram.": the second sentence gets the accent colour.
  const [first, ...rest] = t('landing.hero.title').split(/(?<=\.)\s+/);
  return (
    <section id="top" className="mx-auto max-w-6xl px-6 pb-16 pt-12 text-center" data-testid="landing-hero">
      <p className="landing-rise mb-6 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3.5 py-1.5 text-sm font-semibold text-indigo-800" style={{ animationDelay: '0.05s' }}>
        <span className="landing-pulse h-2 w-2 rounded-full bg-amber-500" aria-hidden />
        {t('landing.hero.badge')}
      </p>
      <h1 className="landing-rise mx-auto max-w-[900px] text-[40px] font-bold leading-[1.04] tracking-tight text-slate-900 md:text-7xl" style={{ animationDelay: '0.15s' }}>
        {first}{' '}
        <br className="hidden md:block" />
        <span className="text-indigo-700">{rest.join(' ')}</span>
      </h1>
      <p className="landing-rise mx-auto mt-6 max-w-[640px] text-lg leading-relaxed text-slate-600 md:text-xl" style={{ animationDelay: '0.25s' }}>
        {t('landing.hero.sub')}
      </p>
      <div className="landing-rise mt-9 flex flex-col items-center gap-3.5" style={{ animationDelay: '0.35s' }}>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <SignInButton onClick={onSignIn} waiting={waiting} testId="landing-sign-in" />
          <a href="#how" className="inline-flex min-h-12 items-center px-4 font-semibold text-indigo-700 hover:text-indigo-900">
            {t('landing.hero.seeHow')}
          </a>
        </div>
        <p className="text-sm text-slate-600">{t('landing.hero.note')}</p>
      </div>
      <HeroVisual />
    </section>
  );
}
