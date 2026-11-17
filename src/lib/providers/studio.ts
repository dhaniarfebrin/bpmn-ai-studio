import type { ProviderAdapter } from './types';

/** The app's own managed AI (cloud slice 2): DeepSeek flash behind the API's /v1/ai proxy. Not a BYOK provider. */
export const studioAdapter: ProviderAdapter = {
  id: 'studio',
  name: 'Studio',
  keyUrl: '',
  defaultModel: 'deepseek-flash',
  maxOutputTokens: 8192,
  jsonMode: 'openai',
};
