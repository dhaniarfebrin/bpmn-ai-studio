import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { ProviderId } from './types';

export function buildModelInstance(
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
  } else if (provider === 'deepseek') {
    // Chat completions only; the default provider call would hit /v1/responses.
    return createOpenAI({ apiKey, baseURL: 'https://api.deepseek.com/v1' }).chat(modelToUse);
  } else if (provider === 'router') {
    if (!routerBaseUrl)
      throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse)
      throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl }).chat(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}
