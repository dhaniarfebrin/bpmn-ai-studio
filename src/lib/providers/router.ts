import type { ProviderAdapter } from './types';

export const routerAdapter: ProviderAdapter = {
  id: 'router',
  name: 'Custom Router',
  keyUrl: '',
  defaultModel: '',
  maxOutputTokens: 16384,
  // Arbitrary OpenAI-compatible backends: a generic 400 on response_format would regress, so stay on text parsing.
  jsonMode: 'none',
  supportsImages: true,
};
