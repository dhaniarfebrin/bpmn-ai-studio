import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { copyDiagnostics } from '@/lib/diagnostics';
import { ModelFormatError } from '@/lib/richGraphParse';
import { ChatgptLimitError, StudioLimitError } from '@/lib/providerErrors';
import { CHATGPT_USAGE_URL } from '@/lib/chatgpt/status';
import { useT } from '@/i18n';

interface AlertBannersProps {
  error: Error | null;
  renderError: string | null;
  blockedMessage: string | null;
  lastFailedInput: string | null;
  onRetry: () => void;
  onDismissError: () => void;
  onDismissRenderError: () => void;
  onDismissBlocked: () => void;
  /** Opens the own-key wizard; shown next to a Studio AI limit. */
  onOpenConnect?: () => void;
}

export function AlertBanners({
  error,
  renderError,
  blockedMessage,
  lastFailedInput,
  onRetry,
  onDismissError,
  onDismissRenderError,
  onDismissBlocked,
  onOpenConnect,
}: AlertBannersProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <>
      {/* API Error Banner */}
      {error && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-red-900 font-medium">{error instanceof ModelFormatError ? t('chat.formatError') : t('chat.apiError')}</p>
            <p className="text-xs text-red-800 mt-0.5 break-words">{error.message}</p>
            {error instanceof StudioLimitError && onOpenConnect && (
              <button
                type="button"
                onClick={onOpenConnect}
                className="mt-2 text-red-700 hover:text-red-800 text-xs font-medium whitespace-nowrap px-2 py-1 border border-red-300 rounded"
              >
                {t('chat.useOwnKey')}
              </button>
            )}
            {error instanceof ChatgptLimitError && (
              <a
                href={CHATGPT_USAGE_URL}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block text-red-700 hover:text-red-800 text-xs font-medium underline"
              >
                {t('chatgpt.manageUsage')}
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-red-600 hover:text-red-700 text-xs font-medium whitespace-nowrap"
          >
            {t('common.dismiss')}
          </button>
        </div>
      )}

      {/* Send blocked before any request */}
      {blockedMessage && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 flex items-center justify-between">
            <div>
              <p className="text-sm text-amber-900 font-medium">{t('chat.cantSend')}</p>
              <p className="text-xs text-amber-800 mt-0.5 break-words">{blockedMessage}</p>
            </div>
            <button
              type="button"
              onClick={onDismissBlocked}
              className="text-amber-600 hover:text-amber-700 text-xs font-medium whitespace-nowrap ml-2"
            >
              {t('common.dismiss')}
            </button>
          </div>
        </div>
      )}

      {/* Render Error Banner */}
      {renderError && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 flex items-center justify-between">
            <div>
              <p className="text-sm text-amber-900 font-medium">{t('chat.renderWarning')}</p>
              <p className="text-xs text-amber-800 mt-0.5 break-words">{renderError}</p>
            </div>
            <div className="flex gap-2 ml-2">
              {lastFailedInput && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="text-amber-700 hover:text-amber-800 text-xs font-medium whitespace-nowrap px-2 py-1 border border-amber-300 rounded"
                >
                  {t('common.retry')}
                </button>
              )}
              <button
                type="button"
                onClick={onDismissRenderError}
                className="text-amber-600 hover:text-amber-700 text-xs font-medium whitespace-nowrap"
              >
                {t('common.dismiss')}
              </button>
            </div>
          </div>
        </div>
      )}
      {(error || renderError) && (
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-1.5 flex justify-end">
          <button
            type="button"
            onClick={() => {
              void copyDiagnostics().then((ok) => setCopied(ok));
            }}
            className="text-slate-500 hover:text-slate-800 text-xs font-medium"
          >
            {copied ? t('chat.diagnosticsCopied') : t('chat.copyDiagnostics')}
          </button>
        </div>
      )}
    </>
  );
}
