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
  /** Native JSON response mode the SDK maps from its JSON output; 'none' or absent keeps plain text parsing. */
  jsonMode?: 'openai' | 'gemini' | 'none';
}
