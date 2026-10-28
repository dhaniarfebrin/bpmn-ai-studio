import type { ProviderAdapter } from './types';

export const deepseekAdapter: ProviderAdapter = {
  id: 'deepseek',
  name: 'DeepSeek',
  keyUrl: 'https://platform.deepseek.com/api_keys',
  defaultModel: 'deepseek-chat',
  maxOutputTokens: 8192, // deepseek-chat rejects max_tokens above 8192
  jsonMode: 'openai',
  supportsImages: false,
};
