import type { ProviderAdapter } from './types';

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',
  name: 'Google Gemini',
  keyUrl: 'https://aistudio.google.com/app/apikey',
  defaultModel: 'gemini-2.5-flash',
  maxOutputTokens: 8192,
  jsonMode: 'gemini',
  supportsImages: true,
};
