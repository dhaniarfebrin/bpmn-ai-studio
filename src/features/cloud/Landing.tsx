import { useRef, useState } from 'react';
import { useT } from '@/i18n';
import type { AuthProvider } from '@/lib/cloud/authClient';
import { Audience } from './landing/Audience';
import { Demo } from './landing/Demo';
import { ExportsStrip } from './landing/ExportsStrip';
import { Faq } from './landing/Faq';
import { Features } from './landing/Features';
import { Footer } from './landing/Footer';
import { Header } from './landing/Header';
import { Hero } from './landing/Hero';
import { HowItWorks } from './landing/HowItWorks';
import { SignInButton } from './landing/SignInButton';
import { TemplateGallery } from './landing/TemplateGallery';
import { Trust } from './landing/Trust';
import { useReveal } from './landing/useReveal';

/** The page a signed-out visitor sees when the cloud is on: pitch, demo, how it works, templates, features, privacy, FAQ. */
export function Landing({ auth }: { auth: AuthProvider }) {
  const t = useT();
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  const signIn = () => {
    setFailed(false);
    setWaiting(true);
    auth
      .signIn()
      .catch(() => setFailed(true))
      .finally(() => setWaiting(false));
  };

  return (
    <main ref={root} className="landing min-h-screen bg-[#f6f7fb]" data-testid="landing">
      <Header />
      <Hero onSignIn={signIn} waiting={waiting} />
      {failed && (
        <p className="pb-8 text-center text-sm text-amber-800" role="alert">
          {t('cloud.signInFailed')}
        </p>
      )}
      <ExportsStrip />
      <HowItWorks />
      <Demo />
      <TemplateGallery />
      <Features />
      <Audience />
      <Trust />
      <Faq />
      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div
          data-reveal="final"
          className="flex flex-col items-center gap-5 rounded-[28px] bg-indigo-900 px-6 py-[72px] text-center text-white"
        >
          <h2 className="max-w-[640px] text-3xl font-bold leading-[1.1] tracking-tight md:text-[44px]">{t('landing.final.title')}</h2>
          <p className="max-w-[520px] text-lg leading-relaxed text-indigo-100">{t('landing.hero.note')}</p>
          <SignInButton onClick={signIn} waiting={waiting} testId="landing-sign-in-bottom" tone="light" />
        </div>
      </section>
      <div className="border-t border-slate-200 bg-white py-7">
        <Footer />
      </div>
    </main>
  );
}
