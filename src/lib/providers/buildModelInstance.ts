import type { ProviderId } from './types';

// Provider SDKs are loaded on demand so the initial bundle does not carry every
// vendor client. The adapter metadata (default model, token cap) stays static.
export async function buildModelInstance(
  provider: ProviderId,
  apiKey: string,
  modelToUse: string,
  routerBaseUrl?: string,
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
  if (provider === 'deepseek' || provider === 'router') {
    const { createOpenAI } = await import('@ai-sdk/openai');
    if (provider === 'deepseek') {
      // Chat completions only; the default provider call would hit /v1/responses.
      return createOpenAI({ apiKey, baseURL: 'https://api.deepseek.com/v1' }).chat(modelToUse);
    }
    if (!routerBaseUrl)
      throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse)
      throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl }).chat(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}
