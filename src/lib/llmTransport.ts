import { streamText, generateObject } from 'ai';
import type { ModelMessage, FinishReason } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId, UIMessage } from './providers';
import { MAX_TOKENS } from './llmLimits';
import { GraphResponse } from './graphSchema';
import type { GraphResponse as GraphResponseType } from './graphSchema';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
  finishReason?: FinishReason;
}

function buildModelInstance(provider: ProviderId, apiKey: string, modelToUse: string, routerBaseUrl?: string) {
  if (provider === 'openai') {
    return createOpenAI({ apiKey })(modelToUse);
  } else if (provider === 'anthropic') {
    return createAnthropic({ apiKey, headers: { 'anthropic-dangerous-direct-browser-access': 'true' } })(modelToUse);
  } else if (provider === 'gemini') {
    return createGoogleGenerativeAI({ apiKey })(modelToUse);
  } else if (provider === 'router') {
    if (!routerBaseUrl) throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse) throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl })(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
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
    const formattedMessages: ModelMessage[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    const modelInstance = buildModelInstance(provider as ProviderId, apiKey, modelToUse, state.routerBaseUrl);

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

const RETRY_HINT = 'Your last response failed schema validation. Output ONLY a minimal valid JSON matching the required schema. No extra text.';

export async function generateGraph(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
): Promise<GraphResponseType> {
  const state = useAppStore.getState();
  const { provider, apiKey } = state;

  if (!apiKey) throw new Error('API Key is required. Please configure it in Settings.');

  const adapter = getAdapter(provider as ProviderId);
  const modelToUse = customModel || adapter.defaultModel;
  const formattedMessages: ModelMessage[] = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  const modelInstance = buildModelInstance(provider as ProviderId, apiKey, modelToUse, state.routerBaseUrl);

  try {
    const result = await generateObject({
      model: modelInstance,
      schema: GraphResponse,
      system: systemPrompt,
      messages: formattedMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });
    return result.object;
  } catch {
    // Single retry with compact hint
    const retryMessages: ModelMessage[] = [
      ...formattedMessages,
      { role: 'assistant', content: RETRY_HINT },
    ];
    const retry = await generateObject({
      model: modelInstance,
      schema: GraphResponse,
      system: systemPrompt,
      messages: retryMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });
    return retry.object;
  }
}
