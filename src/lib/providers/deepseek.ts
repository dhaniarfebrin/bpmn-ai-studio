import type { ProviderAdapter } from './types';

export const deepseekAdapter: ProviderAdapter = {
  id: 'deepseek',
  name: 'DeepSeek',
  defaultModel: 'deepseek-chat',
  maxOutputTokens: 8192, // deepseek-chat rejects max_tokens above 8192
};
