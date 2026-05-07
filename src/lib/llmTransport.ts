import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId, UIMessage } from './providers';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
}

export async function* streamLLMResponse(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string
): AsyncGenerator<StreamEvent, void, unknown> {
  const state = useAppStore.getState();
  const { provider, apiKey } = state;

  if (!apiKey) {
    throw new Error('API Key is required. Please configure it in Settings.');
  }

  try {
    const adapter = getAdapter(provider as ProviderId);
    const modelToUse = customModel || adapter.defaultModel;

    const requestBody = adapter.buildRequestBody(messages, modelToUse, systemPrompt);
    let endpoint = adapter.endpoint(modelToUse);

    if (provider === 'gemini') {
      const separator = endpoint.includes('?') ? '&' : '?';
      endpoint = `${endpoint}${separator}key=${encodeURIComponent(apiKey)}`;
    }

    const headers = {
      ...adapter.buildHeaders(apiKey),
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      let errorMessage = `Provider returned ${response.status}`;
      try {
        const errorBody = await response.json();
        const error = errorBody.error || errorBody.errors?.[0];
        if (error) {
          errorMessage = error.message || JSON.stringify(error);
        }
      } catch {
        errorMessage = response.statusText || errorMessage;
      }
      throw new Error(errorMessage);
    }

    const parsedStream = adapter.parseStream(response);
    const reader = parsedStream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as StreamEvent;
          yield event;
        } catch {
          // Invalid JSON, skip
        }
      }
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
