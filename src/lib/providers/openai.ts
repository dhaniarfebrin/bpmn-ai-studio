import type { ProviderAdapter } from './types';

export const openaiAdapter: ProviderAdapter = {
  id: 'openai',
  name: 'OpenAI',
  keyUrl: 'https://platform.openai.com/api-keys',
  defaultModel: 'gpt-4o-mini',
  maxOutputTokens: 16384,
};
