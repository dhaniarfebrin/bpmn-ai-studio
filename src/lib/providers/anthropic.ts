import type { ProviderAdapter } from './types';

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  name: 'Anthropic (Claude)',
  keyUrl: 'https://console.anthropic.com/settings/keys',
  defaultModel: 'claude-sonnet-4-5',
  maxOutputTokens: 16384,
  jsonMode: 'none',
  supportsImages: true,
};
