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
import { useAppStore } from '@/store/useAppStore';
import { getProviderDisplayName, getProviderList } from '@/lib/providers';
import { fetchAvailableModels, testProviderConnection } from '@/lib/providerModels';
import type { ProviderId } from '@/lib/providers';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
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

export function SettingsModal({ open, onOpenChange, onExploreSample }: SettingsModalProps) {
  const storedProvider = useAppStore((state) => state.provider);
  const configured = useAppStore((state) => state.isConfigured);
  const storedRouterBaseUrl = useAppStore((state) => state.routerBaseUrl);
  const storedRouterModels = useAppStore((state) => state.routerModels);
  const [apiKey, setApiKey] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(storedProvider);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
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
      result.ok ? { ok: true, message: 'Connection OK' } : { ok: false, message: result.error }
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
        error instanceof Error ? error.message : 'Could not load the sample diagram'
      );
    }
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

    try {
      const models = await fetchAvailableModels(selectedProvider, apiKey.trim());
      setProvider(selectedProvider);
      saveApiKey(apiKey.trim());
      setAvailableModels(models);

      setApiKey('');
      handleOpenChange(false);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch models';
      setFetchError(errorMessage);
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
    openai: 'Use your OpenAI API key (starts with sk-)',
    anthropic: 'Use your Anthropic API key (starts with sk-ant-)',
    gemini: 'Use your Google AI API key from Google Cloud Console',
    deepseek: 'DeepSeek. Enter the API key; the model list is built in.',
    router: 'OpenAI-compatible proxy. Enter Base URL, API key and models.',
  };

  const isRouterSaveDisabled =
    !apiKey.trim() || !routerBaseUrl.trim();

  const isSaveDisabled =
    selectedProvider === 'router' ? isRouterSaveDisabled : !apiKey.trim() || isFetching;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI Provider Configuration</DialogTitle>
          <DialogDescription>
            {selectedProvider === 'router'
              ? 'Configure your custom OpenAI-compatible proxy.'
              : "Select your AI provider and enter your API key. We'll fetch available models."}{' '}
            The key stays in this browser and is sent only to that provider.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          {/* Error Banner */}
          {fetchError && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-amber-900 font-medium">Warning</p>
                <p className="text-xs text-amber-800 mt-0.5">{fetchError}</p>
                <p className="text-xs text-amber-700 mt-1">
                  The key was not saved. Check the key or use Test connection.
                </p>
              </div>
            </div>
          )}

          {/* Provider Selection */}
          <div className="space-y-2">
            <label htmlFor="provider" className="text-sm font-medium text-slate-900">
              AI Provider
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
            <p className="text-xs text-slate-500">
              Recommended for most users: DeepSeek — low cost and tested with this app.
            </p>
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-slate-500">{providerDescriptions[selectedProvider]}</p>
              {selectedKeyUrl && (
                <a
                  href={selectedKeyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                >
                  Get a key
                </a>
              )}
            </div>
          </div>

          {selectedProvider !== 'router' && (
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer font-medium text-slate-600">How to get a key</summary>
              <p className="mt-1 leading-relaxed">
                {selectedProvider === 'deepseek'
                  ? '1. Sign up at platform.deepseek.com. 2. Top up a small prepaid balance. 3. Create an API key and paste it here.'
                  : `1. Sign in to ${getProviderDisplayName(selectedProvider)}. 2. Set up billing. 3. Create an API key and paste it here.`}
              </p>
            </details>
          )}

          {/* Router: Base URL */}
          {selectedProvider === 'router' && (
            <div className="space-y-2">
              <label htmlFor="base-url" className="text-sm font-medium text-slate-900">
                Base URL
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
              API Key
            </label>
            <div className="flex gap-2 items-center">
              <Input
                id="api-key"
                type="password"
                placeholder={`Enter your ${selectedProvider === 'router' ? 'proxy' : selectedProvider} API key`}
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
                {isTesting ? 'Testing...' : 'Test connection'}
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
            <p className="text-xs text-slate-500">
              Stored in this browser. Requests go directly to your AI provider; no app server sees
              the key. Prompts and diagram contents are sent to that provider. Use a
              limited-spend key: clearing it here does not revoke it at the provider.
            </p>
          </div>

          {/* Router: Model List */}
          {selectedProvider === 'router' && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-900">Model List</label>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {modelRows.map((row, index) => (
                  <div key={index} className="flex gap-2 items-center">
                    <Input
                      placeholder="Model ID (e.g. openai/gpt-4o)"
                      value={row.id}
                      onChange={(e) => updateModelRow(index, 'id', e.target.value)}
                      className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 text-sm"
                    />
                    <Input
                      placeholder="Label (optional)"
                      value={row.label}
                      onChange={(e) => updateModelRow(index, 'label', e.target.value)}
                      className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 text-sm w-32"
                    />
                    <button
                      type="button"
                      onClick={() => removeModelRow(index)}
                      disabled={modelRows.length === 1}
                      className="text-slate-400 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
                      aria-label="Remove model"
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
                Add model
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
              Supported BPMN import
            </summary>
            <p className="mt-1 leading-relaxed">
              Imports tasks, events, gateways, subprocesses, transactions, call activities,
              boundary events, pools, nested lanes, data objects, artifacts and sequence/message/
              association flows. Unsupported elements are skipped and listed after import.
            </p>
          </details>
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs text-slate-500">
              Tip: the semantic pipeline needs a model with strong JSON output (for example a recent
              DeepSeek, GPT, Claude or Gemini model).
            </p>
            {configured && (
              <button
                type="button"
                onClick={handleClearKey}
                className="flex-shrink-0 text-xs font-medium text-red-600 hover:text-red-700"
              >
                Clear stored key
              </button>
            )}
          </div>
        </div>

        <DialogFooter className="flex gap-2 justify-end">
          {!configured && (
            <Button variant="secondary" onClick={handleExploreSample} disabled={isFetching}>
              Explore sample
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isFetching}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSaveDisabled}
            className="flex items-center gap-2"
          >
            {isFetching ? (
              <>
                <Loader className="w-4 h-4 animate-spin" />
                Fetching Models...
              </>
            ) : (
              'Save Configuration'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
