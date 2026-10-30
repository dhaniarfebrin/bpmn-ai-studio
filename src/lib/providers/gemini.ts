import type { ProviderAdapter } from './types';

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',
  name: 'Google Gemini',
  keyUrl: 'https://aistudio.google.com/app/apikey',
  defaultModel: 'gemini-3.5-flash-lite',
  maxOutputTokens: 8192,
  jsonMode: 'gemini',
  supportsImages: true,
};
