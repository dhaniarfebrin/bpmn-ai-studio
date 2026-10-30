import { useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter, type ProviderId } from '@/lib/providers';
import { fallbackModels } from '@/lib/providerModels';
import { classifyModel, pickDefaultModel } from '@/lib/modelCatalog';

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

  // The list's order says nothing about which model suits (it used to be the first entry, which could be an audio
  // model). pickDefaultModel takes the provider's mid-tier model among those with a verified price; the adapter's
  // own default covers a list that has none.
  const defaultModel = useMemo(
    () => pickDefaultModel(provider, availableModels) ?? currentAdapter.defaultModel,
    [provider, availableModels, currentAdapter],
  );

  // Do not keep a model id from another provider in the prompt; fall back to
  // the provider's default instead of sending an incompatible model.
  const effectiveSelectedModel = availableModels.some((model) => model.id === selectedModel)
    ? selectedModel
    : '';

  // Image input of the model a send would use: the list's own word, else what its id says.
  const modelInUse = effectiveSelectedModel || defaultModel;
  const vision =
    availableModels.find((model) => model.id === modelInUse)?.vision ??
    classifyModel(provider, { id: modelInUse }).vision;

  return { currentAdapter, availableModels, modelsFromFallback, defaultModel, effectiveSelectedModel, vision };
}
