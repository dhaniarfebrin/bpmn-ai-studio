import { openaiAdapter } from './openai';
import { anthropicAdapter } from './anthropic';
import { geminiAdapter } from './gemini';
import { deepseekAdapter } from './deepseek';
import { routerAdapter } from './router';
import { studioAdapter } from './studio';
import { chatgptAdapter } from './chatgpt';
import type { ProviderId, ProviderAdapter } from './types';

export type { ProviderId, ProviderAdapter, UIMessage, ImageAttachment } from './types';

const providerRegistry: Record<ProviderId, ProviderAdapter> = {
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
  deepseek: deepseekAdapter,
  router: routerAdapter,
  studio: studioAdapter,
  chatgpt: chatgptAdapter,
};

export function getAdapter(providerId: ProviderId): ProviderAdapter {
  const adapter = providerRegistry[providerId];
  if (!adapter) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  return adapter;
}

/** The bring-your-own-key providers; Studio (the app's own AI) and ChatGPT (a sign-in) are never offered in the key pickers. */
export function getProviderList(): Array<{ id: ProviderId; name: string; keyUrl: string }> {
  return Object.values(providerRegistry)
    .filter(({ id }) => id !== 'studio' && id !== 'chatgpt')
    .map(({ id, name, keyUrl }) => ({ id, name, keyUrl }));
}

export function getProviderDisplayName(id: ProviderId): string {
  return providerRegistry[id]?.name || id;
}
