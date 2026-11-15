import { useState } from 'react';
import { useT } from '@/i18n';
import type { AuthProvider } from '@/lib/cloud/authClient';
import { Audience } from './landing/Audience';
import { Demo } from './landing/Demo';
import { Faq } from './landing/Faq';
import { Features } from './landing/Features';
import { Footer } from './landing/Footer';
import { Hero } from './landing/Hero';
import { HowItWorks } from './landing/HowItWorks';
import { SignInButton } from './landing/SignInButton';
import { TemplateGallery } from './landing/TemplateGallery';
import { Trust } from './landing/Trust';

/** The page a signed-out visitor sees when the cloud is on: pitch, demo, how it works, templates, features, privacy, FAQ. */
export function Landing({ auth }: { auth: AuthProvider }) {
  const t = useT();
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
    <main className="min-h-screen bg-canvas" data-testid="landing">
      <div className="mx-auto flex max-w-5xl flex-col gap-16 px-4 py-12 sm:px-6">
        <Hero onSignIn={signIn} waiting={waiting} />
        {failed && (
          <p className="text-center text-sm text-amber-800" role="alert">
            {t('cloud.signInFailed')}
          </p>
        )}
        <Demo />
        <HowItWorks />
        <TemplateGallery />
        <Features />
        <Audience />
        <Trust />
        <Faq />
        <div className="flex justify-center">
          <SignInButton onClick={signIn} waiting={waiting} testId="landing-sign-in-bottom" />
        </div>
        <Footer />
      </div>
    </main>
  );
}
