import { openaiAdapter } from './openai';
import { anthropicAdapter } from './anthropic';
import { geminiAdapter } from './gemini';
import { deepseekAdapter } from './deepseek';
import { routerAdapter } from './router';
import type { ProviderId, ProviderAdapter } from './types';

export type { ProviderId, ProviderAdapter, UIMessage, ImageAttachment } from './types';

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

export function getProviderList(): Array<{ id: ProviderId; name: string; keyUrl: string }> {
  return Object.values(providerRegistry).map(({ id, name, keyUrl }) => ({ id, name, keyUrl }));
}

export function getProviderDisplayName(id: ProviderId): string {
  const list = getProviderList();
  return list.find(p => p.id === id)?.name || id;
}
