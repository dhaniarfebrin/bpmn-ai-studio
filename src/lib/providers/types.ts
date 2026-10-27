export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'router';

export interface ImageAttachment {
  name: string;
  dataUrl: string;
  mediaType: string;
}

export interface UIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string | Array<{ type: 'text'; text: string } | { type: 'image'; image: string; mediaType: string }>;
}

export interface ProviderAdapter {
  defaultModel: string;
  maxOutputTokens: number;
  name: string;
  id: ProviderId;
  keyUrl: string;
  supportsImages: boolean;
}
