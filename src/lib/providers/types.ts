export type ProviderId = 'openai' | 'anthropic' | 'gemini';

export interface UIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ProviderAdapter {
  defaultModel: string;
  endpoint(model: string): string;
  buildHeaders(apiKey: string): Record<string, string>;
  buildRequestBody(messages: UIMessage[], model: string, systemPrompt: string): unknown;
  parseStream(response: Response): ReadableStream<Uint8Array>;
}
