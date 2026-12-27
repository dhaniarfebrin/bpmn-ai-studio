import type { ProviderId } from './types';
import { createStudioFetch, getStudioSource } from '../studio/studioFetch';
import { isLocalBuild } from '../chatgpt/status';
import { createChatgptFetch } from '../chatgpt/chatgptFetch';

// DeepSeek V4 thinks by default (https://api-docs.deepseek.com/guides/thinking_mode). The AI SDK has no
// pass-through for this body field, so the request is rewritten here. Both models run non-thinking: the JSON graph
// task does not need it, thinking costs latency and output tokens, and reasoning could exhaust the 8192 cap.
const withoutThinking: typeof fetch = (input, init) => {
  if (typeof init?.body !== 'string') return fetch(input, init);
  const body = JSON.stringify({ ...JSON.parse(init.body), thinking: { type: 'disabled' } });
  return fetch(input, { ...init, body });
};

// Provider SDKs are loaded on demand so the initial bundle does not carry every
// vendor client. The adapter metadata (default model, token cap) stays static.
export async function buildModelInstance(
  provider: ProviderId,
  apiKey: string,
  modelToUse: string,
  routerBaseUrl?: string,
  studioMessageId?: string,
) {
  if (provider === 'openai') {
    const { createOpenAI } = await import('@ai-sdk/openai');
    return createOpenAI({ apiKey })(modelToUse);
  }
  if (provider === 'anthropic') {
    const { createAnthropic } = await import('@ai-sdk/anthropic');
    return createAnthropic({
      apiKey,
      headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
    })(modelToUse);
  }
  if (provider === 'gemini') {
    const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
    return createGoogleGenerativeAI({ apiKey })(modelToUse);
  }
  if (provider === 'studio') {
    const source = getStudioSource();
    if (!source) throw new Error('Studio AI needs the cloud sign-in.');
    const { createOpenAI } = await import('@ai-sdk/openai');
    // The SDK insists on an apiKey; this is a placeholder, createStudioFetch swaps in the Firebase token.
    return createOpenAI({
      apiKey: 'studio',
      baseURL: `${source.apiUrl}/v1/ai`,
      fetch: createStudioFetch(source.getToken, undefined, studioMessageId),
    }).chat(modelToUse);
  }
  if (provider === 'chatgpt' && isLocalBuild()) {
    const { createOpenAI } = await import('@ai-sdk/openai');
    // The SDK insists on an apiKey; this is a placeholder, the local server adds the real token.
    return createOpenAI({
      apiKey: 'chatgpt',
      baseURL: `${window.location.origin}/api/chatgpt/v1`,
      fetch: createChatgptFetch(),
    }).responses(modelToUse);
  }
  if (provider === 'deepseek' || provider === 'router') {
    const { createOpenAI } = await import('@ai-sdk/openai');
    if (provider === 'deepseek') {
      // Chat completions only; the default provider call would hit /v1/responses.
      return createOpenAI({
        apiKey,
        baseURL: 'https://api.deepseek.com/v1',
        fetch: withoutThinking,
      }).chat(modelToUse);
    }
    if (!routerBaseUrl)
      throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse)
      throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl }).chat(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}
