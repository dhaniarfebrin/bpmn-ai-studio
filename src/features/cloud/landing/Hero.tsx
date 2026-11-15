import { useT } from '@/i18n';
import { SignInButton } from './SignInButton';

export function Hero({ onSignIn, waiting }: { onSignIn: () => void; waiting: boolean }) {
  const t = useT();
  return (
    <section className="flex flex-col items-center gap-4 text-center" data-testid="landing-hero">
      <p className="text-sm font-medium text-slate-500">BPMN AI Studio</p>
      <h1 className="max-w-2xl text-4xl font-semibold text-slate-900">{t('landing.hero.title')}</h1>
      <p className="max-w-xl text-slate-600">{t('landing.hero.sub')}</p>
      <SignInButton onClick={onSignIn} waiting={waiting} testId="landing-sign-in" />
      <p className="text-xs text-slate-500">{t('landing.hero.note')}</p>
    </section>
  );
}
