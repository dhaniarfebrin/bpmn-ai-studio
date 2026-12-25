import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CHATGPT_USAGE_URL, getChatgptReturn, getChatgptStatus, loadChatgptStatus, logout, startLogin } from '@/lib/chatgpt/status';
import { applyChatgptStatus } from '@/store/applyChatgptStatus';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** "Continue with ChatGPT" and the signed-in state, for the local build's connect dialog and Settings > AI. */
export function ChatgptConnect({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const provider = useAppStore((state) => state.provider);
  const setProvider = useAppStore((state) => state.setProvider);
  const setAvailableModels = useAppStore((state) => state.setAvailableModels);
  const [status, setStatus] = useState(getChatgptStatus);
  const [message, setMessage] = useState<string | null>(() => {
    const result = getChatgptReturn();
    return result && result !== 'connected' ? t(`chatgpt.${result}`) : null;
  });
  const [busy, setBusy] = useState(false);

  // The sign-in can end while the app is open, so ask again each time this opens.
  useEffect(() => {
    let open = true;
    void loadChatgptStatus().then((latest) => {
      applyChatgptStatus();
      if (open) setStatus(latest);
    });
    return () => {
      open = false;
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(errorText(error));
    }
    setBusy(false);
  };

  const handleContinue = () => {
    // Already signed in with plan use: just switch to it, no trip to OpenAI.
    if (status.signedIn && status.planEnabled) {
      setAvailableModels(status.models);
      setProvider('chatgpt');
      onOpenChange(false);
      return;
    }
    void run(startLogin);
  };

  const handleSignOut = () =>
    run(async () => {
      const { revoked } = await logout();
      setStatus(getChatgptStatus());
      if (provider === 'chatgpt') {
        setAvailableModels([]);
        // Recomputes isConfigured from the signed-out status.
        setProvider('chatgpt');
      }
      if (!revoked) setMessage(t('chatgpt.signOutNotRevoked'));
    });

  const inUse = provider === 'chatgpt' && status.signedIn && status.planEnabled;

  return (
    <div className="space-y-2">
      {!inUse && (
        <Button type="button" className="w-full" onClick={handleContinue} disabled={busy}>
          {t('chatgpt.continue')}
        </Button>
      )}
      {status.signedIn && (
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-slate-600">
          <span>{status.email ? t('chatgpt.signedIn', { email: status.email }) : t('chatgpt.signedInNoEmail')}</span>
          <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:text-indigo-800">
            {t('chatgpt.manageUsage')}
          </a>
          <button type="button" onClick={handleSignOut} disabled={busy} className="font-medium text-red-600 hover:text-red-700">
            {t('chatgpt.signOut')}
          </button>
        </p>
      )}
      {message && (
        <p className="text-xs text-amber-800" role="status">
          {message}
        </p>
      )}
      <p className="border-t border-slate-200 pt-2 text-xs font-medium text-slate-500">{t('chatgpt.orApiKey')}</p>
    </div>
  );
}
