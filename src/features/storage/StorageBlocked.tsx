import type { Root } from 'react-dom/client';
import { StrictMode } from 'react';
import { t } from '@/i18n';

type StorageBlockedReason = 'open-failed' | 'newer-version';

/** Store-free screen: IndexedDB holds the verified copy but cannot be opened, so the stale localStorage copy must not be shown. */
function blockedScreen(reason: StorageBlockedReason) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div
        role="alert"
        data-testid="storage-blocked"
        className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h1 className="text-lg font-semibold text-slate-900">{t('storage.blocked.title')}</h1>
        <p className="mt-3 text-sm text-slate-700">
          {t(reason === 'newer-version' ? 'storage.blocked.newerVersion' : 'storage.blocked.openFailed')}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
        >
          {t('storage.blocked.reload')}
        </button>
      </div>
    </div>
  );
}

export function mountStorageBlocked(root: Root, reason: StorageBlockedReason): void {
  root.render(
    <StrictMode>
      {blockedScreen(reason)}
    </StrictMode>,
  );
}
