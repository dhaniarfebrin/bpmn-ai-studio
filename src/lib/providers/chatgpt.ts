import type { ProviderAdapter } from './types';

/** The user's own ChatGPT plan, through the local server; offered only in the local build. */
export const chatgptAdapter: ProviderAdapter = {
  id: 'chatgpt',
  name: 'ChatGPT',
  keyUrl: '',
  // Last resort: the sign-in's own model list is used first.
  defaultModel: 'gpt-6.2-sol',
  maxOutputTokens: 16384,
  jsonMode: 'openai',
};
