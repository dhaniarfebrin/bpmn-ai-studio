import type { ProviderAdapter } from './types';

export const openaiAdapter: ProviderAdapter = {
  id: 'openai',
  name: 'OpenAI',
  defaultModel: 'gpt-4o-mini',
};
