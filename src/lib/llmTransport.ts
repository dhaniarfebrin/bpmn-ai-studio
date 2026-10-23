import { streamText } from 'ai';
import type { ModelMessage, FinishReason } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId, UIMessage } from './providers';
import { MAX_TOKENS, MAX_CONTINUATION_ROUNDS, CONTINUATION_HINT } from './llmLimits';
import { parseRichGraph } from './richGraphParse';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';
import { RICH_GRAPH_ANALYZE_PROMPT, RICH_GRAPH_EDIT_PROMPT } from './skill';

export { extractJson, parseRichGraph } from './richGraphParse';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
  finishReason?: FinishReason;
}

function buildModelInstance(
  provider: ProviderId,
  apiKey: string,
  modelToUse: string,
  routerBaseUrl?: string,
) {
  if (provider === 'openai') {
    return createOpenAI({ apiKey })(modelToUse);
  } else if (provider === 'anthropic') {
    return createAnthropic({
      apiKey,
      headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
    })(modelToUse);
  } else if (provider === 'gemini') {
    return createGoogleGenerativeAI({ apiKey })(modelToUse);
  } else if (provider === 'router') {
    if (!routerBaseUrl)
      throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse)
      throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl })(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}

export async function* streamLLMResponse(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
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

    const modelInstance = buildModelInstance(
      provider as ProviderId,
      apiKey,
      modelToUse,
      state.routerBaseUrl,
    );

    const result = await streamText({
      model: modelInstance,
      system: systemPrompt,
      messages: formattedMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      // Reasoning models spend part of this budget on hidden thinking tokens.
      maxTokens: adapter.maxOutputTokens ?? MAX_TOKENS,
    });

    for await (const textPart of result.textStream) {
      yield { type: 'text_delta', text: textPart };
    }

    if (import.meta.env.DEV) console.debug('[llm] usage', await result.usage);

    const finishReason = await result.finishReason;
    yield { type: 'finish', finishReason };
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

async function collectStream(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
): Promise<string> {
  let text = '';
  let roundMessages = messages;

  for (let round = 0; round <= MAX_CONTINUATION_ROUNDS; round++) {
    let roundText = '';
    let finishReason: FinishReason | undefined;
    for await (const event of streamLLMResponse(roundMessages, systemPrompt, customModel)) {
      if (event.type === 'text_delta' && event.text) roundText += event.text;
      if (event.type === 'finish') finishReason = event.finishReason;
    }
    text += roundText;
    if (finishReason !== 'length' || round === MAX_CONTINUATION_ROUNDS) break;
    roundMessages = [
      ...roundMessages,
      { role: 'assistant', content: roundText },
      { role: 'user', content: CONTINUATION_HINT },
    ];
  }
  return text;
}

const RICH_RETRY_HINT =
  'Your last response failed schema validation. Output ONLY the raw JSON object matching the RichGraph schema — no fences, no prose.';

export async function analyzeRichGraph(
  prompt: string,
  customModel?: string,
): Promise<RichGraphType> {
  const messages: UIMessage[] = [{ role: 'user', content: prompt }];
  const text = await collectStream(messages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
  try {
    return parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: RICH_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}

export async function editRichGraph(
  current: RichGraphType,
  prompt: string,
  customModel?: string,
): Promise<RichGraphType> {
  const content = `[STATE]\n${JSON.stringify(stripForEdit(current))}\n\n[REQ]\n${prompt}`;
  const messages: UIMessage[] = [{ role: 'user', content }];
  const text = await collectStream(messages, RICH_GRAPH_EDIT_PROMPT, customModel);
  try {
    return parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: RICH_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_EDIT_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}
