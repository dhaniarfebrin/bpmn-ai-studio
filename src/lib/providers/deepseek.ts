import type { ProviderAdapter } from './types';

export const deepseekAdapter: ProviderAdapter = {
  id: 'deepseek',
  name: 'DeepSeek',
  keyUrl: 'https://platform.deepseek.com/api_keys',
  defaultModel: 'deepseek-flash',
  // The API now accepts max_tokens up to 384K (https://api-docs.deepseek.com/api/create-chat-completion, 2026-10-29).
  // Kept at 8192 on purpose: the old cap, and the API default for non-thinking mode.
  maxOutputTokens: 8192,
  jsonMode: 'openai',
  supportsImages: false,
};
