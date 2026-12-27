import { useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getProviderDisplayName, getProviderList } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { fetchAvailableModels, testProviderConnection } from '@/lib/providerModels';
import { friendlyProviderError } from '@/lib/providerErrors';
import { recordDiagnostic } from '@/lib/diagnostics';
import { useT } from '@/i18n';

export interface ModelRow {
  id: string;
  label: string;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The one place the API-key form's behaviour lives (state, save + verify, friendly errors, router
 * fields, test connection, clear key). Settings > AI and the "Connect your AI" wizard both render
 * from it, so they cannot drift. Mount it inside the dialog content so closing drops unsaved state.
 */
export function useAiKeyForm(onOpenChange: (open: boolean) => void) {
  const t = useT();
  const storedProvider = useAppStore((state) => state.provider);
  const storedRouterBaseUrl = useAppStore((state) => state.routerBaseUrl);
  const storedRouterModels = useAppStore((state) => state.routerModels);
  const saveApiKey = useAppStore((state) => state.setApiKey);
  const setProvider = useAppStore((state) => state.setProvider);
  const setAvailableModels = useAppStore((state) => state.setAvailableModels);
  const storeSetRouterBaseUrl = useAppStore((state) => state.setRouterBaseUrl);
  const setRouterModels = useAppStore((state) => state.setRouterModels);

  const [apiKey, setApiKeyState] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(
    storedProvider === 'studio' || storedProvider === 'chatgpt' ? 'deepseek' : storedProvider,
  );
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [unverifiedNotice, setUnverifiedNotice] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  // Only the wizard hides the provider fields; they open by themselves for a router or after an error.
  const [providerOpen, setProviderOpen] = useState(storedProvider === 'router');
  const [routerBaseUrl, setRouterBaseUrl] = useState(storedRouterBaseUrl);
  const storedRows = () =>
    storedRouterModels.length > 0
      ? storedRouterModels.map((m) => ({ id: m.id, label: m.label }))
      : [{ id: '', label: '' }];
  const [modelRows, setModelRows] = useState<ModelRow[]>(storedRows);

  const providers = useMemo(() => getProviderList(), []);
  const selectedKeyUrl = providers.find((p) => p.id === selectedProvider)?.keyUrl ?? '';

  const setApiKey = (value: string) => {
    setApiKeyState(value);
    setTestResult(null);
  };

  const handleProviderChange = (p: ProviderId) => {
    setSelectedProvider(p);
    setFetchError(null);
    setUnverifiedNotice(null);
    setTestResult(null);
    if (p === 'router') {
      setProviderOpen(true);
      setRouterBaseUrl(storedRouterBaseUrl);
      setModelRows(storedRows());
    }
  };

  const handleTestConnection = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) return;

    setIsTesting(true);
    setTestResult(null);
    const result = await testProviderConnection(selectedProvider, trimmedKey, routerBaseUrl);
    setTestResult(
      result.ok ? { ok: true, message: t('settings.connectionOk') } : { ok: false, message: result.error },
    );
    setIsTesting(false);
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
    setApiKeyState('');
    onOpenChange(false);
  };

  const handleClearKey = () => {
    saveApiKey('');
    setAvailableModels([]);
    setApiKeyState('');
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
      setApiKeyState('');

      if (unverified === null) {
        onOpenChange(false);
      } else {
        // The key is kept (a /models outage must not block a working key), but say it was not checked.
        recordDiagnostic('warn', `${providerName} model list unavailable; key saved with preset models`, errorText(unverified));
        setUnverifiedNotice(t('settings.keyUnverified', { provider: providerName }));
        // First-time setup opens the dialog only while no key is configured; saving would close it
        // before the notice is read, so ask the parent to keep it open until the user dismisses it.
        onOpenChange(true);
      }
    } catch (error) {
      recordDiagnostic('error', `${providerName} key check failed on save`, errorText(error));
      // Open the provider fields so the user can fix what the error names.
      if (selectedProvider !== 'deepseek') setProviderOpen(true);
      setFetchError(
        error === undefined || error === null ? t('settings.fetchFailed') : friendlyProviderError(error, providerName),
      );
      // Do not persist a key that failed validation. Keeping the dialog open and
      // the previous configuration intact is safer for a non-technical user.
      // The ChatGPT list belongs to the sign-in, not to the key being tried.
      if (storedProvider !== 'chatgpt') setAvailableModels([]);
    } finally {
      setIsFetching(false);
    }
  };

  const addModelRow = () => setModelRows((prev) => [...prev, { id: '', label: '' }]);
  const removeModelRow = (index: number) => setModelRows((prev) => prev.filter((_, i) => i !== index));
  const updateModelRow = (index: number, field: 'id' | 'label', value: string) =>
    setModelRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));

  const isSaveDisabled =
    selectedProvider === 'router' ? !apiKey.trim() || !routerBaseUrl.trim() : !apiKey.trim() || isFetching;

  return {
    apiKey,
    setApiKey,
    selectedProvider,
    providers,
    selectedKeyUrl,
    handleProviderChange,
    isFetching,
    fetchError,
    unverifiedNotice,
    isTesting,
    testResult,
    providerOpen,
    setProviderOpen,
    routerBaseUrl,
    setRouterBaseUrl,
    modelRows,
    addModelRow,
    removeModelRow,
    updateModelRow,
    handleSave,
    handleTestConnection,
    handleClearKey,
    isSaveDisabled,
  };
}

export type AiKeyForm = ReturnType<typeof useAiKeyForm>;
