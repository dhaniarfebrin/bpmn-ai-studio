import { streamText } from 'ai';
import type { ModelMessage, FinishReason } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId, UIMessage } from './providers';
import { MAX_TOKENS } from './llmLimits';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
  finishReason?: FinishReason;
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

    // Format messages to Vercel AI SDK ModelMessage format
    const formattedMessages: ModelMessage[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    // Initialize the correct provider dynamically based on stored provider ID
    let modelInstance;
    if (provider === 'openai') {
      const openai = createOpenAI({ apiKey });
      modelInstance = openai(modelToUse);
    } else if (provider === 'anthropic') {
      const anthropic = createAnthropic({
        apiKey,
        headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
      });
      modelInstance = anthropic(modelToUse);
    } else if (provider === 'gemini') {
      const google = createGoogleGenerativeAI({ apiKey });
      modelInstance = google(modelToUse);
    } else if (provider === 'router') {
      const { routerBaseUrl } = state;
      if (!routerBaseUrl) {
        throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
      }
      if (!modelToUse) {
        throw new Error('No model selected. Please add and select a model in Settings.');
      }
      const router = createOpenAI({ apiKey, baseURL: routerBaseUrl });
      modelInstance = router(modelToUse);
    } else {
      throw new Error(`Unsupported provider: ${provider}`);
    }

    const result = await streamText({
      model: modelInstance,
      system: systemPrompt,
      messages: formattedMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });

    for await (const textPart of result.textStream) {
      yield { type: 'text_delta', text: textPart };
    }

    const finishReason = await result.finishReason;
    yield { type: 'finish', finishReason };
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
