import { useState, useMemo } from 'react';
import { AlertCircle, Loader, Plus, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { RememberKeyField } from '@/components/RememberKeyField';
import { useAppStore } from '@/store/useAppStore';
import { getProviderDisplayName, getProviderList } from '@/lib/providers';
import { fetchAvailableModels, testProviderConnection } from '@/lib/providerModels';
import type { ProviderId } from '@/lib/providers';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useT, type Locale } from '@/i18n';
import { friendlyProviderError } from '@/lib/providerErrors';
import { recordDiagnostic } from '@/lib/diagnostics';
import sampleXml from '@/lib/fixtures/sample.bpmn?raw';

interface ModelRow {
  id: string;
  label: string;
}

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExploreSample?: () => void;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function SettingsModal({ open, onOpenChange, onExploreSample }: SettingsModalProps) {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const setLocale = useAppStore((state) => state.setLocale);
  const storedProvider = useAppStore((state) => state.provider);
  const configured = useAppStore((state) => state.isConfigured);
  const hasDiagram = useAppStore((state) => state.richGraph !== null);
  const storedRouterBaseUrl = useAppStore((state) => state.routerBaseUrl);
  const storedRouterModels = useAppStore((state) => state.routerModels);
  const [apiKey, setApiKey] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(storedProvider);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [unverifiedNotice, setUnverifiedNotice] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const { importBpmnFile } = useBpmnModeler();

  // Router-specific local state, hydrated from the persisted configuration.
  const [routerBaseUrl, setRouterBaseUrl] = useState(storedRouterBaseUrl);
  const [modelRows, setModelRows] = useState<ModelRow[]>(() =>
    storedRouterModels.length > 0
      ? storedRouterModels.map((m) => ({ id: m.id, label: m.label }))
      : [{ id: '', label: '' }],
  );

  const saveApiKey = useAppStore((state) => state.setApiKey);
  const setProvider = useAppStore((state) => state.setProvider);
  const setAvailableModels = useAppStore((state) => state.setAvailableModels);
  const storeSetRouterBaseUrl = useAppStore((state) => state.setRouterBaseUrl);
  const setRouterModels = useAppStore((state) => state.setRouterModels);

  const providers = useMemo(() => getProviderList(), []);
  const selectedKeyUrl = providers.find((p) => p.id === selectedProvider)?.keyUrl ?? '';

  const handleProviderChange = (p: ProviderId) => {
    setSelectedProvider(p);
    setFetchError(null);
    setUnverifiedNotice(null);
    setTestResult(null);
    if (p === 'router') {
      setRouterBaseUrl(storedRouterBaseUrl);
      setModelRows(
        storedRouterModels.length > 0
          ? storedRouterModels.map((m) => ({ id: m.id, label: m.label }))
          : [{ id: '', label: '' }]
      );
    }
  };

  // Closing the dialog drops unsaved local state so reopening starts from the stored config.
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      // Read the store directly: a save just updated it, but this render still holds the old value.
      setSelectedProvider(useAppStore.getState().provider);
      setApiKey('');
      setFetchError(null);
      setUnverifiedNotice(null);
      setTestResult(null);
      setSampleError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleTestConnection = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) return;

    setIsTesting(true);
    setTestResult(null);
    const result = await testProviderConnection(selectedProvider, trimmedKey, routerBaseUrl);
    setTestResult(
      result.ok ? { ok: true, message: t('settings.connectionOk') } : { ok: false, message: result.error }
    );
    setIsTesting(false);
  };

  const handleExploreSample = async () => {
    setSampleError(null);
    try {
      await importBpmnFile(sampleXml, 'sample.bpmn');
      onExploreSample?.();
      handleOpenChange(false);
    } catch (error) {
      setSampleError(
        error instanceof Error ? error.message : t('settings.sampleFailed')
      );
    }
  };

  // Without a key the setup dialog cannot be dismissed, so this is the way to the
  // empty canvas, where the templates are.
  const handleStartFromTemplate = () => {
    onExploreSample?.();
    handleOpenChange(false);
  };

  const handleSaveRouter = () => {
    const trimmedBaseUrl = routerBaseUrl.trim();
    const trimmedKey = apiKey.trim();
    if (!trimmedKey || !trimmedBaseUrl) return;

    const validModels = modelRows
      .filter((r) => r.id.trim())
      .map((r) => ({ id: r.id.trim(), label: r.label.trim() || r.id.trim() }));

    setProvider('router');
    saveApiKey(trimmedKey);
    storeSetRouterBaseUrl(trimmedBaseUrl);
    setRouterModels(validModels);
    setApiKey('');
    handleOpenChange(false);
  };

  const handleClearKey = () => {
    saveApiKey('');
    setAvailableModels([]);
    setApiKey('');
    setFetchError(null);
  };

  const handleSave = async () => {
    if (selectedProvider === 'router') {
      handleSaveRouter();
      return;
    }

    if (!apiKey.trim()) return;

    setIsFetching(true);
    setFetchError(null);
    setUnverifiedNotice(null);

    const providerName = getProviderDisplayName(selectedProvider);
    let unverified: unknown = null;

    try {
      const models = await fetchAvailableModels(selectedProvider, apiKey.trim(), (reason) => {
        unverified = reason;
      });
      setProvider(selectedProvider);
      saveApiKey(apiKey.trim());
      setAvailableModels(models);
      setApiKey('');

      if (unverified === null) {
        handleOpenChange(false);
      } else {
        // The key is kept (a /models outage must not block a working key), but say it was not checked.
        recordDiagnostic('warn', `${providerName} model list unavailable; key saved with preset models`, errorText(unverified));
        setUnverifiedNotice(t('settings.keyUnverified', { provider: providerName }));
        // First-time setup opens this dialog only while no key is configured; saving would close it
        // before the notice is read, so ask the parent to keep it open until the user dismisses it.
        onOpenChange(true);
      }
    } catch (error) {
      recordDiagnostic('error', `${providerName} key check failed on save`, errorText(error));
      setFetchError(
        error === undefined || error === null ? t('settings.fetchFailed') : friendlyProviderError(error, providerName),
      );
      // Do not persist a key that failed validation. Keeping the modal open and
      // the previous configuration intact is safer for a non-technical user.
      setAvailableModels([]);
    } finally {
      setIsFetching(false);
    }
  };

  const addModelRow = () => setModelRows((prev) => [...prev, { id: '', label: '' }]);
  const removeModelRow = (index: number) =>
    setModelRows((prev) => prev.filter((_, i) => i !== index));
  const updateModelRow = (index: number, field: 'id' | 'label', value: string) =>
    setModelRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));

  const providerDescriptions: Record<ProviderId, string> = {
    openai: t('settings.providerDesc.openai'),
    anthropic: t('settings.providerDesc.anthropic'),
    gemini: t('settings.providerDesc.gemini'),
    deepseek: t('settings.providerDesc.deepseek'),
    router: t('settings.providerDesc.router'),
  };

  const isRouterSaveDisabled =
    !apiKey.trim() || !routerBaseUrl.trim();

  const isSaveDisabled =
    selectedProvider === 'router' ? isRouterSaveDisabled : !apiKey.trim() || isFetching;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogDescription>
            {selectedProvider === 'router' ? t('settings.descRouter') : t('settings.descProvider')}{' '}
            {t('settings.descKeyStays')}
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          {/* Error Banner */}
          {fetchError && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-amber-900 font-medium">{t('settings.warning')}</p>
                <p className="text-xs text-amber-800 mt-0.5">{fetchError}</p>
                <p className="text-xs text-amber-700 mt-1">
                  {t('settings.keyNotSaved')}
                </p>
              </div>
            </div>
          )}

          {unverifiedNotice && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-3" role="status">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="flex-1 min-w-0 text-xs text-amber-800">{unverifiedNotice}</p>
            </div>
          )}

          {/* Language */}
          <div className="space-y-2">
            <label htmlFor="language" className="text-sm font-medium text-slate-900">
              {t('settings.language')}
            </label>
            <select
              id="language"
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white text-slate-900 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
            >
              <option value="en">English</option>
              <option value="id">Bahasa Indonesia</option>
            </select>
          </div>

          {/* Provider Selection */}
          <div className="space-y-2">
            <label htmlFor="provider" className="text-sm font-medium text-slate-900">
              {t('settings.provider')}
            </label>
            <select
              id="provider"
              value={selectedProvider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              disabled={isFetching}
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white text-slate-900 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500">{t('settings.recommended')}</p>
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-slate-500">{providerDescriptions[selectedProvider]}</p>
              {selectedKeyUrl && (
                <a
                  href={selectedKeyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                >
                  {t('settings.getKey')}
                </a>
              )}
            </div>
          </div>

          {selectedProvider !== 'router' && (
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer font-medium text-slate-600">
                {t('settings.howToKey')}
              </summary>
              <p className="mt-1 leading-relaxed">
                {selectedProvider === 'deepseek'
                  ? t('settings.howToKeyDeepseek')
                  : t('settings.howToKeyOther', { provider: getProviderDisplayName(selectedProvider) })}
              </p>
            </details>
          )}

          {/* Router: Base URL */}
          {selectedProvider === 'router' && (
            <div className="space-y-2">
              <label htmlFor="base-url" className="text-sm font-medium text-slate-900">
                {t('settings.baseUrl')}
              </label>
              <Input
                id="base-url"
                type="text"
                placeholder="https://proxy.example.com/v1"
                value={routerBaseUrl}
                onChange={(e) => setRouterBaseUrl(e.target.value)}
                className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500"
              />
            </div>
          )}

          {/* API Key */}
          <div className="space-y-2">
            <label htmlFor="api-key" className="text-sm font-medium text-slate-900">
              {t('settings.apiKeyLabel')}
            </label>
            <div className="flex gap-2 items-center">
              <Input
                id="api-key"
                type="password"
                placeholder={
                  selectedProvider === 'router'
                    ? t('settings.apiKeyPlaceholderRouter')
                    : t('settings.apiKeyPlaceholder', { provider: selectedProvider })
                }
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestResult(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isFetching) {
                    handleSave();
                  }
                }}
                disabled={isFetching}
                className="flex-1 bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={!apiKey.trim() || isTesting || isFetching}
                className="flex-shrink-0"
              >
                {isTesting ? t('settings.testing') : t('settings.testConnection')}
              </Button>
            </div>
            {testResult && (
              <p
                className={`text-xs ${testResult.ok ? 'text-emerald-600' : 'text-red-600'}`}
                role="status"
              >
                {testResult.message}
              </p>
            )}
            <p className="text-xs text-slate-500">{t('settings.keyPrivacy')}</p>
            <RememberKeyField />
          </div>

          {/* Router: Model List */}
          {selectedProvider === 'router' && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-900">{t('settings.modelList')}</label>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {modelRows.map((row, index) => (
                  <div key={index} className="flex gap-2 items-center">
                    <Input
                      placeholder={t('settings.modelIdPlaceholder')}
                      value={row.id}
                      onChange={(e) => updateModelRow(index, 'id', e.target.value)}
                      className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 text-sm"
                    />
                    <Input
                      placeholder={t('settings.modelLabelPlaceholder')}
                      value={row.label}
                      onChange={(e) => updateModelRow(index, 'label', e.target.value)}
                      className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 text-sm w-32"
                    />
                    <button
                      type="button"
                      onClick={() => removeModelRow(index)}
                      disabled={modelRows.length === 1}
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
                onClick={addModelRow}
                className="flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-medium"
              >
                <Plus className="w-3 h-3" />
                {t('settings.addModel')}
              </button>
            </div>
          )}

          {sampleError && (
            <p className="text-xs text-red-600" role="status">
              {sampleError}
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200">
          <details className="mb-3 text-xs text-slate-500">
            <summary className="cursor-pointer font-medium text-slate-600">
              {t('settings.importSupported')}
            </summary>
            <p className="mt-1 leading-relaxed">{t('settings.importSupportedBody')}</p>
          </details>
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs text-slate-500">
              {t('settings.modelTip')}
            </p>
            {configured && (
              <button
                type="button"
                onClick={handleClearKey}
                className="flex-shrink-0 text-xs font-medium text-red-600 hover:text-red-700"
              >
                {t('settings.clearKey')}
              </button>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
          {!configured && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={handleExploreSample} disabled={isFetching}>
                {t('settings.exploreSample')}
              </Button>
              {!hasDiagram && (
                <Button variant="secondary" onClick={handleStartFromTemplate} disabled={isFetching}>
                  {t('settings.startFromTemplate')}
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-1 flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isFetching}
            >
              {t('common.cancel')}
            </Button>
            <Button
              onClick={handleSave}
              disabled={isSaveDisabled}
              className="flex items-center gap-2"
            >
              {isFetching ? (
                <>
                  <Loader className="w-4 h-4 animate-spin" />
                  {t('settings.fetching')}
                </>
              ) : (
                t('settings.save')
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
