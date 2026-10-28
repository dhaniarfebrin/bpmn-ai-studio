import type { ProviderAdapter } from './types';

export const openaiAdapter: ProviderAdapter = {
  id: 'openai',
  name: 'OpenAI',
  keyUrl: 'https://platform.openai.com/api-keys',
  defaultModel: 'gpt-4.1-mini',
  maxOutputTokens: 16384,
  jsonMode: 'openai',
  supportsImages: true,
};
