import type { ProviderId } from './providers';

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
}

async function fetchOpenAIModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.statusText}`);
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
      throw new Error(`Anthropic API error: ${response.statusText}`);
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
      throw new Error(`Gemini API error: ${response.statusText}`);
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

export const deepseekModelPresets: ModelOption[] = [
  { id: 'deepseek-chat', label: 'DeepSeek-V3 Chat', description: 'Fast general-purpose' },
  { id: 'deepseek-reasoner', label: 'DeepSeek-Reasoner', description: 'Slower, deeper reasoning' },
];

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

function statusError(label: string, response: Response): string {
  return `${label} API error: ${response.status}${
    response.statusText ? ` ${response.statusText}` : ''
  }`;
}

async function checkDeepseekConnection(apiKey: string): Promise<void> {
  const response = await fetch('https://api.deepseek.com/models', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw new Error(statusError('DeepSeek', response));
}

async function checkRouterConnection(baseUrl: string, apiKey: string): Promise<void> {
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw new Error(statusError('Router', response));
}

/**
 * Validates a key without storing it. Never throws; the caller renders the error inline.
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
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// Fallback hardcoded models if API fetch fails
export const fallbackModels: Record<ProviderId, ModelOption[]> = {
  router: [],
  deepseek: deepseekModelPresets,
  openai: [
    { id: 'gpt-4o', label: 'GPT-4o (Latest)', description: 'Most capable' },
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini', description: 'Fast & efficient' },
    { id: 'gpt-4-turbo', label: 'GPT-4 Turbo', description: 'High performance' },
    { id: 'gpt-4', label: 'GPT-4', description: 'Previous version' },
  ],
  anthropic: [
    { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet', description: 'Latest' },
    { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', description: 'Fast' },
    { id: 'claude-3-opus-20250219', label: 'Claude 3 Opus', description: 'Most capable' },
  ],
  gemini: [
    { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro', description: 'High performance' },
    { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash', description: 'Fast & efficient' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', description: 'Latest' },
  ],
};
