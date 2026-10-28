import type { ProviderAdapter } from './types';

export const routerAdapter: ProviderAdapter = {
  id: 'router',
  name: 'Custom Router',
  keyUrl: '',
  defaultModel: '',
  maxOutputTokens: 16384,
  jsonMode: 'openai',
  supportsImages: true,
};
