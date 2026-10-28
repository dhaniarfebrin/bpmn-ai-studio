import { useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter, type ProviderId } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';

// Model list and default for the active provider, plus the selection to send.
export function useModelSelection(provider: ProviderId, selectedModel: string) {
  const storedModels = useAppStore((state) => state.availableModels);
  const routerModels = useAppStore((state) => state.routerModels);

  const currentAdapter = useMemo(() => getAdapter(provider), [provider]);

  const availableModels = useMemo(() => {
    if (provider === 'router') return routerModels;
    return storedModels.length > 0 ? storedModels : fallbackModels[provider];
  }, [provider, storedModels, routerModels]);

  // DeepSeek presets are fixed, so only the fetchable providers can be stale.
  const modelsFromFallback =
    storedModels.length === 0 &&
    (provider === 'openai' || provider === 'anthropic' || provider === 'gemini');

  // Prefer the provider's freshly fetched list over a hardcoded model id that
  // may already be retired.
  const defaultModel = useMemo(
    () => availableModels[0]?.id ?? currentAdapter.defaultModel,
    [availableModels, currentAdapter],
  );

  // Do not keep a model id from another provider in the prompt; fall back to
  // the provider's default instead of sending an incompatible model.
  const effectiveSelectedModel = availableModels.some((model) => model.id === selectedModel)
    ? selectedModel
    : '';

  return { currentAdapter, availableModels, modelsFromFallback, defaultModel, effectiveSelectedModel };
}
