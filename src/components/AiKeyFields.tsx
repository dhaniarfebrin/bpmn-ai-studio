import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { getProviderDisplayName } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { useT } from '@/i18n';
import type { AiKeyForm } from './useAiKeyForm';

// Shared pieces of the API-key form; Settings > AI and the "Connect your AI" wizard compose them.

const inputClass =
  'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500';
const selectClass =
  'w-full px-3 py-2 border border-slate-300 rounded-md bg-white text-slate-900 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500';

export function AiKeyNotices({ form }: { form: AiKeyForm }) {
  const t = useT();
  return (
    <>
      {form.fetchError && (
        <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-amber-900 font-medium">{t('settings.warning')}</p>
            <p className="text-xs text-amber-800 mt-0.5">{form.fetchError}</p>
            <p className="text-xs text-amber-700 mt-1">{t('settings.keyNotSaved')}</p>
          </div>
        </div>
      )}
      {form.unverifiedNotice && (
        <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-3" role="status">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <p className="flex-1 min-w-0 text-xs text-amber-800">{form.unverifiedNotice}</p>
        </div>
      )}
    </>
  );
}

export function AiKeyField({ form }: { form: AiKeyForm }) {
  const t = useT();
  const { selectedProvider, isFetching } = form;
  return (
    <div className="space-y-2">
      <label htmlFor="api-key" className="text-sm font-medium text-slate-900">
        {t('settings.apiKeyLabel')}
      </label>
      <Input
        id="api-key"
        autoFocus
        type="password"
        placeholder={
          selectedProvider === 'router'
            ? t('settings.apiKeyPlaceholderRouter')
            : t('settings.apiKeyPlaceholder', { provider: selectedProvider })
        }
        value={form.apiKey}
        onChange={(e) => form.setApiKey(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isFetching) form.handleSave();
        }}
        disabled={isFetching}
        className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-500`}
      />
      <p className="text-xs text-slate-500">
        {t('settings.keyHint', { provider: getProviderDisplayName(selectedProvider) })}
      </p>
    </div>
  );
}

export function AiHowToKey({ form }: { form: AiKeyForm }) {
  const t = useT();
  const { selectedProvider, selectedKeyUrl } = form;
  if (selectedProvider === 'router') return null;
  return (
    <details className="text-xs text-slate-500">
      <summary className="cursor-pointer font-medium text-slate-600">{t('settings.howToKey')}</summary>
      {/* The strings hold "1. ... 2. ... 3. ..." in one line each; show them as a numbered list. */}
      <ol className="mt-1 list-decimal space-y-0.5 pl-4 leading-relaxed">
        {(selectedProvider === 'deepseek'
          ? t('settings.howToKeyDeepseek')
          : t('settings.howToKeyOther', { provider: getProviderDisplayName(selectedProvider) })
        )
          .split(/\s*\d+\.\s+/)
          .filter(Boolean)
          .map((step) => (
            <li key={step}>{step}</li>
          ))}
      </ol>
      {selectedKeyUrl && (
        <a
          href={selectedKeyUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block font-medium text-indigo-600 hover:text-indigo-800"
        >
          {t('settings.getKey')}
        </a>
      )}
    </details>
  );
}

/** Provider select plus, for a router, the Base URL and model list. */
export function AiProviderFields({ form }: { form: AiKeyForm }) {
  const t = useT();
  const { selectedProvider, isFetching } = form;
  const descriptions: Partial<Record<ProviderId, string>> = {
    openai: t('settings.providerDesc.openai'),
    anthropic: t('settings.providerDesc.anthropic'),
    gemini: t('settings.providerDesc.gemini'),
    router: t('settings.providerDesc.router'),
  };
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="provider" className="text-sm font-medium text-slate-900">
          {t('settings.provider')}
        </label>
        <select
          id="provider"
          value={selectedProvider}
          onChange={(e) => form.handleProviderChange(e.target.value as ProviderId)}
          disabled={isFetching}
          className={`${selectClass} disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
        >
          {form.providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {descriptions[selectedProvider] && (
          <p className="text-xs text-slate-500">{descriptions[selectedProvider]}</p>
        )}
      </div>

      {selectedProvider === 'router' && (
        <>
          <div className="space-y-2">
            <label htmlFor="base-url" className="text-sm font-medium text-slate-900">
              {t('settings.baseUrl')}
            </label>
            <Input
              id="base-url"
              type="text"
              placeholder="https://proxy.example.com/v1"
              value={form.routerBaseUrl}
              onChange={(e) => form.setRouterBaseUrl(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-900">{t('settings.modelList')}</label>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {form.modelRows.map((row, index) => (
                <div key={index} className="flex gap-2 items-center">
                  <Input
                    placeholder={t('settings.modelIdPlaceholder')}
                    value={row.id}
                    onChange={(e) => form.updateModelRow(index, 'id', e.target.value)}
                    className={`${inputClass} text-sm`}
                  />
                  <Input
                    placeholder={t('settings.modelLabelPlaceholder')}
                    value={row.label}
                    onChange={(e) => form.updateModelRow(index, 'label', e.target.value)}
                    className={`${inputClass} text-sm w-32`}
                  />
                  <button
                    type="button"
                    onClick={() => form.removeModelRow(index)}
                    disabled={form.modelRows.length === 1}
                    className="text-slate-400 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
                    aria-label={t('settings.removeModel')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={form.addModelRow}
              className="flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-medium"
            >
              <Plus className="w-3 h-3" />
              {t('settings.addModel')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
