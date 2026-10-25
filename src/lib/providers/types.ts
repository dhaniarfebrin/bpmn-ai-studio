export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'router';

export interface UIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ProviderAdapter {
  defaultModel: string;
  maxOutputTokens: number;
  name: string;
  id: ProviderId;
  keyUrl: string;
}
