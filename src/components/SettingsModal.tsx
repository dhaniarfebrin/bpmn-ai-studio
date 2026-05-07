import { useState, useMemo } from 'react';
import { AlertCircle, Loader } from 'lucide-react';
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
import { getProviderList } from '@/lib/providers';
import { fetchAvailableModels, fallbackModels } from '@/lib/providerModels';
import type { ProviderId } from '@/lib/providers';

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  const [apiKey, setApiKey] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('openai');
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const saveApiKey = useAppStore((state) => state.setApiKey);
  const setProvider = useAppStore((state) => state.setProvider);
  const setAvailableModels = useAppStore((state) => state.setAvailableModels);
  
  const providers = useMemo(() => getProviderList(), []);

  const handleSave = async () => {
    if (!apiKey.trim()) return;

    setIsFetching(true);
    setFetchError(null);

    try {
      // Save configuration first
      setProvider(selectedProvider);
      saveApiKey(apiKey.trim());

      // Fetch available models from provider API
      const models = await fetchAvailableModels(selectedProvider, apiKey.trim());
      setAvailableModels(models);

      setApiKey('');
      onOpenChange(false);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch models';
      setFetchError(errorMessage);

      // Still save the API key even if model fetch fails, use fallback models
      setProvider(selectedProvider);
      saveApiKey(apiKey.trim());
      setAvailableModels(fallbackModels[selectedProvider]);
    } finally {
      setIsFetching(false);
    }
  };

  const providerDescriptions: Record<ProviderId, string> = {
    openai: 'Use your OpenAI API key (starts with sk-)',
    anthropic: 'Use your Anthropic API key (starts with sk-ant-)',
    gemini: 'Use your Google AI API key from Google Cloud Console',
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI Provider Configuration</DialogTitle>
          <DialogDescription>
            Select your AI provider and enter your API key. We'll fetch available models.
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
                <p className="text-xs text-amber-700 mt-1">Using fallback models instead.</p>
              </div>
            </div>
          )}

          {/* Provider Selection */}
          <div className="space-y-2">
            <label
              htmlFor="provider"
              className="text-sm font-medium text-slate-900"
            >
              AI Provider
            </label>
            <select
              id="provider"
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value as ProviderId)}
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
              {providerDescriptions[selectedProvider]}
            </p>
          </div>

          {/* API Key */}
          <div className="space-y-2">
            <label
              htmlFor="api-key"
              className="text-sm font-medium text-slate-900"
            >
              API Key
            </label>
            <Input
              id="api-key"
              type="password"
              placeholder={`Enter your ${selectedProvider} API key`}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isFetching) {
                  handleSave();
                }
              }}
              disabled={isFetching}
              className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
            />
            <p className="text-xs text-slate-500">
              Stored locally in your browser only, never sent to any server.
            </p>
          </div>
        </div>
        <DialogFooter className="flex gap-2 justify-end">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isFetching}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={!apiKey.trim() || isFetching}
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
