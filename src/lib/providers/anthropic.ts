import type { ProviderAdapter } from './types';

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  name: 'Anthropic (Claude)',
  defaultModel: 'claude-3-5-sonnet-20241022',
  maxOutputTokens: 16384,
};
