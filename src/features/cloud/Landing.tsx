import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';
import { APP_INFO } from '@/lib/appInfo';
import { AboutLink } from '@/features/about/AboutLink';
import type { AuthProvider } from '@/lib/cloud/authClient';

/** The page a signed-out visitor sees when the cloud is on. Minimal in phase 1: name, pitch, sign-in, language. */
export function Landing({ auth }: { auth: AuthProvider }) {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);

  const signIn = () => {
    setFailed(false);
    setWaiting(true);
    auth
      .signIn()
      .catch(() => setFailed(true))
      .finally(() => setWaiting(false));
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-canvas p-6 text-center" data-testid="landing">
      <h1 className="text-3xl font-semibold text-slate-900">BPMN AI Studio</h1>
      <p className="max-w-md text-slate-600">{t('landing.pitch')}</p>
      <Button onClick={signIn} disabled={waiting} data-testid="landing-sign-in">
        {waiting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
        {waiting ? t('setup.signingIn') : t('setup.option.signIn')}
      </Button>
      {failed && (
        <p className="text-sm text-amber-800" role="alert">
          {t('cloud.signInFailed')}
        </p>
      )}
      <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'en' ? 'id' : 'en')} data-testid="landing-language">
        {t('home.language')}
      </Button>
      <footer className="text-xs text-slate-500">
        {t('about.madeBy', { author: APP_INFO.author })} · <AboutLink />
      </footer>
    </main>
  );
}
