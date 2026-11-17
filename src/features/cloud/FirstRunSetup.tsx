import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { CheckCircle2, Cloud, Compass, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/i18n';
import { getCloud } from './cloudRuntime';

type FirstRunSetupProps = {
  open: boolean;
  /** Closing the dialog by any route (X, Escape, "look around", "not now"). */
  onClose: () => void;
  /** Continue to the "Connect your AI" form, where the API key is entered. */
  onUseKey: () => void;
};

function Option({
  icon,
  title,
  description,
  onClick,
  disabled,
  testId,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  disabled?: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="flex w-full items-start gap-3 rounded-lg border border-slate-200 p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-wait disabled:opacity-60"
    >
      <span className="mt-0.5 text-slate-500">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500">{description}</span>
      </span>
    </button>
  );
}

/**
 * First-run setup when the cloud feature is on: one choice per screen instead of one crowded form.
 * Signed out it asks how to start; signed in it points at the one thing still missing, the AI key
 * (Studio AI works once signed in, so the key is optional).
 */
export function FirstRunSetup({ open, onClose, onUseKey }: FirstRunSetupProps) {
  const t = useT();
  const cloud = getCloud();
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const status = useSyncExternalStore(
    (listener) => cloud?.engine.subscribe(listener) ?? (() => {}),
    () => cloud?.engine.getStatus() ?? null,
  );
  if (!cloud || !status) return null;

  const signIn = () => {
    setFailed(false);
    setWaiting(true);
    cloud.auth
      .signIn()
      .catch(() => setFailed(true))
      .finally(() => setWaiting(false));
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="first-run-setup">
        {status.user ? (
          <>
            <DialogHeader>
              <CheckCircle2 className="mb-1 h-8 w-8 text-emerald-600" aria-hidden />
              <DialogTitle>{t('setup.signedIn.title')}</DialogTitle>
              <DialogDescription>
                {t('setup.signedIn.body', { email: status.user.email ?? t('cloud.accountUnknown') })}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-slate-700">{t('setup.signedIn.next')}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={onClose} data-testid="setup-later">
                {t('setup.signedIn.later')}
              </Button>
              <Button onClick={onUseKey} data-testid="setup-add-key">
                {t('setup.signedIn.addKey')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('setup.start.title')}</DialogTitle>
              <DialogDescription>{t('setup.start.desc')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Option
                testId="setup-sign-in"
                icon={waiting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Cloud className="h-5 w-5" />}
                title={t('setup.option.signIn')}
                description={waiting ? t('setup.signingIn') : t('setup.option.signIn.desc')}
                onClick={signIn}
                disabled={waiting}
              />
              <Option
                testId="setup-use-key"
                icon={<KeyRound className="h-5 w-5" />}
                title={t('setup.option.key')}
                description={t('setup.option.key.desc')}
                onClick={onUseKey}
              />
              <Option
                testId="setup-explore"
                icon={<Compass className="h-5 w-5" />}
                title={t('setup.option.explore')}
                description={t('setup.option.explore.desc')}
                onClick={onClose}
              />
            </div>
            {failed && (
              <p className="text-xs text-amber-800" role="alert">
                {t('cloud.signInFailed')}
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
