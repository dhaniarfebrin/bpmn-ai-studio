import { openaiAdapter } from './openai';
import { anthropicAdapter } from './anthropic';
import { geminiAdapter } from './gemini';
import { deepseekAdapter } from './deepseek';
import { routerAdapter } from './router';
import type { ProviderId, ProviderAdapter } from './types';

export type { ProviderId, ProviderAdapter, UIMessage } from './types';

const providerRegistry: Record<ProviderId, ProviderAdapter> = {
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
  deepseek: deepseekAdapter,
  router: routerAdapter,
};

export function getAdapter(providerId: ProviderId): ProviderAdapter {
  const adapter = providerRegistry[providerId];
  if (!adapter) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  return adapter;
}

export function getProviderList(): Array<{ id: ProviderId; name: string }> {
  return [
    { id: 'openai', name: 'OpenAI' },
    { id: 'anthropic', name: 'Anthropic (Claude)' },
    { id: 'gemini', name: 'Google Gemini' },
    { id: 'deepseek', name: 'DeepSeek' },
    { id: 'router', name: 'Custom Router' },
  ];
}

export function getProviderDisplayName(id: ProviderId): string {
  const list = getProviderList();
  return list.find(p => p.id === id)?.name || id;
}
