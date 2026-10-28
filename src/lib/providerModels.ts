import { getProviderDisplayName } from './providers';
import type { ProviderId } from './providers';
import { friendlyProviderError } from './providerErrors';

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
}

// Carries the HTTP status so friendlyProviderError can read it, even through wrapping errors.
function httpError(message: string, response: Response): Error {
  return Object.assign(new Error(message), { status: response.status });
}

async function fetchOpenAIModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      throw httpError(`OpenAI API error: ${response.statusText}`, response);
    }

    const data = (await response.json()) as { data: Array<{ id: string; owned_by: string }> };

    // Filter for GPT models and sort by newest first
    const gptModels = data.data
      .filter((m) => m.id.includes('gpt'))
      .sort((a, b) => b.id.localeCompare(a.id))
      .map((m) => ({
        id: m.id,
        label: m.id,
        description: `Owned by ${m.owned_by}`,
      }));

    return gptModels;
  } catch (error) {
    throw new Error(
      `Failed to fetch OpenAI models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

async function fetchAnthropicModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const response = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });

    if (!response.ok) {
      throw httpError(`Anthropic API error: ${response.statusText}`, response);
    }

    const data = (await response.json()) as { data: Array<{ id: string; display_name?: string }> };

    const models = data.data.map((m) => ({
      id: m.id,
      label: m.display_name || m.id,
      description: undefined,
    }));

    return models;
  } catch (error) {
    throw new Error(
      `Failed to fetch Anthropic models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

async function fetchGeminiModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );

    if (!response.ok) {
      throw httpError(`Gemini API error: ${response.statusText}`, response);
    }

    const data = (await response.json()) as {
      models: Array<{
        name: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    // Filter for models that support generateContent
    const models = data.models
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => ({
        id: m.name.replace('models/', ''),
        label: m.displayName || m.name.replace('models/', ''),
        description: m.description,
      }));

    return models;
  } catch (error) {
    throw new Error(
      `Failed to fetch Gemini models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

// DeepSeek retired deepseek-chat and deepseek-reasoner on 2026-07-24 (https://api-docs.deepseek.com/updates).
const deepseekFlash: ModelOption = { id: 'deepseek-flash', label: 'DeepSeek Flash', description: 'Fast, low cost' };
const deepseekPro: ModelOption = { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', description: 'Slower, stronger' };
export const deepseekModelPresets: ModelOption[] = [deepseekFlash, deepseekPro];

const RETIRED_DEEPSEEK: Record<string, ModelOption> = {
  'deepseek-chat': deepseekFlash,
  'deepseek-reasoner': deepseekPro,
};

/** Swaps retired DeepSeek ids in a saved model list for their replacements, without duplicates. */
export function migrateDeepseekModels(models: ModelOption[]): ModelOption[] {
  const out: ModelOption[] = [];
  for (const model of models) {
    const next = Object.hasOwn(RETIRED_DEEPSEEK, model.id) ? RETIRED_DEEPSEEK[model.id] : model;
    if (!out.some((m) => m.id === next.id)) out.push(next);
  }
  return out;
}

export async function fetchAvailableModels(
  provider: ProviderId,
  apiKey: string
): Promise<ModelOption[]> {
  if (!apiKey) {
    throw new Error('API Key is required');
  }

  switch (provider) {
    case 'openai':
      return fetchOpenAIModels(apiKey);
    case 'anthropic':
      return fetchAnthropicModels(apiKey);
    case 'gemini':
      return fetchGeminiModels(apiKey);
    case 'deepseek':
      return deepseekModelPresets;
    case 'router':
      throw new Error('Enter Custom Router models manually in Settings.');
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

export type ConnectionTestResult = { ok: true } | { ok: false; error: string };

function statusError(label: string, response: Response): Error {
  return httpError(
    `${label} API error: ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`,
    response,
  );
}

async function checkDeepseekConnection(apiKey: string): Promise<void> {
  const response = await fetch('https://api.deepseek.com/models', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw statusError('DeepSeek', response);
}

async function checkRouterConnection(baseUrl: string, apiKey: string): Promise<void> {
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw statusError('Router', response);
}

/**
 * Validates a key without storing it. Never throws; `error` is plain-language text the caller renders inline.
 */
export async function testProviderConnection(
  provider: ProviderId,
  apiKey: string,
  routerBaseUrl?: string
): Promise<ConnectionTestResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) return { ok: false, error: 'API Key is required' };

  try {
    if (provider === 'router') {
      const baseUrl = routerBaseUrl?.trim() ?? '';
      if (!baseUrl) return { ok: false, error: 'Base URL is required' };
      await checkRouterConnection(baseUrl, trimmedKey);
    } else if (provider === 'deepseek') {
      await checkDeepseekConnection(trimmedKey);
    } else {
      await fetchAvailableModels(provider, trimmedKey);
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: friendlyProviderError(error, getProviderDisplayName(provider)) };
  }
}

// Last-resort presets when the provider model list cannot be fetched. The
// fetched list always wins; these IDs may be retired, so the UI marks them.
export const fallbackModels: Record<ProviderId, ModelOption[]> = {
  router: [],
  deepseek: deepseekModelPresets,
  openai: [
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', description: 'Fast & efficient' },
    { id: 'gpt-4.1', label: 'GPT-4.1', description: 'More capable' },
  ],
  anthropic: [
    { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', description: 'Latest' },
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', description: 'Fast' },
  ],
  gemini: [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Fast & efficient' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'High performance' },
  ],
};
