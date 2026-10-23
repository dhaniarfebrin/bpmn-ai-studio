import type { ProviderAdapter } from './types';

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',
  name: 'Google Gemini',
  defaultModel: 'gemini-1.5-flash',
  maxOutputTokens: 8192,
};
