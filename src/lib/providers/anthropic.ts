import type { ProviderAdapter } from './types';

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  name: 'Anthropic (Claude)',
  keyUrl: 'https://console.anthropic.com/settings/keys',
  defaultModel: 'claude-3-5-sonnet-20241022',
  maxOutputTokens: 16384,
};
