import { getProviderDisplayName } from './providers';
import type { ProviderId } from './providers';
import { errorStatus, friendlyProviderError } from './providerErrors';
import { classifyModel, toModelOption, type RawModel, type Vision } from './modelCatalog';

export interface ModelOption {
  id: string;
  label: string;
  description?: string;
  /** Image input. Absent on lists saved before it existed; 'unknown' when nothing says. */
  vision?: Vision;
  /** The provider announced a shutdown; the model still answers. */
  deprecated?: boolean;
}

// Carries the HTTP status so friendlyProviderError can read it, even through wrapping errors.
function httpError(message: string, response: Response): Error {
  return Object.assign(new Error(message), { status: response.status });
}

// Newest first when the provider reports a creation time; otherwise the provider's own order stays.
function newestFirst(models: Array<ModelOption & { created?: number }>): ModelOption[] {
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => (b.model.created ?? 0) - (a.model.created ?? 0) || a.index - b.index)
    .map(({ model }) => {
      const option = { ...model };
      delete option.created;
      return option;
    });
}

// Pagination guard: Anthropic and Gemini return up to 1000 per page, so a second page is already unusual.
const MAX_PAGES = 10;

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

    const data = (await response.json()) as { data: RawModel[] };

    // The list has no capability fields, so audio, image and embedding ids are cut by id (see modelCatalog).
    return newestFirst(
      data.data
        .filter((m) => classifyModel('openai', m).chat)
        .map((m) => toModelOption('openai', m, String(m.id), `Owned by ${String(m.owned_by)}`)),
    );
  } catch (error) {
    throw new Error(
      `Failed to fetch OpenAI models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

async function fetchAnthropicModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const raw: RawModel[] = [];
    let afterId = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      const response = await fetch(
        `https://api.anthropic.com/v1/models?limit=1000${afterId ? `&after_id=${encodeURIComponent(afterId)}` : ''}`,
        {
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
        },
      );

      if (!response.ok) {
        throw httpError(`Anthropic API error: ${response.statusText}`, response);
      }

      const data = (await response.json()) as { data: RawModel[]; has_more?: boolean; last_id?: string };
      raw.push(...data.data);
      if (!data.has_more || !data.last_id) break;
      afterId = data.last_id;
    }

    return newestFirst(
      raw
        .filter((m) => classifyModel('anthropic', m).chat)
        .map((m) => toModelOption('anthropic', m, String(m.display_name || m.id))),
    );
  } catch (error) {
    throw new Error(
      `Failed to fetch Anthropic models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

async function fetchGeminiModels(apiKey: string): Promise<ModelOption[]> {
  try {
    const raw: RawModel[] = [];
    let pageToken = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=1000${
          pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
        }`,
      );

      if (!response.ok) {
        throw httpError(`Gemini API error: ${response.statusText}`, response);
      }

      const data = (await response.json()) as { models?: RawModel[]; nextPageToken?: string };
      raw.push(...(data.models ?? []));
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    // generateContent alone also lets TTS, image and live models through; classifyModel cuts those.
    return raw
      .filter((m) => classifyModel('gemini', m).chat)
      .map((m) => {
        const id = String(m.name).replace('models/', '');
        return toModelOption('gemini', m, String(m.displayName || id), m.description as string | undefined);
      });
  } catch (error) {
    throw new Error(
      `Failed to fetch Gemini models: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

// DeepSeek retired deepseek-chat and deepseek-reasoner on 2026-07-24 (https://api-docs.deepseek.com/updates).
const deepseekFlash: ModelOption = {
  id: 'deepseek-flash',
  label: 'DeepSeek Flash',
  description: 'Fast, low cost',
  vision: true,
};
const deepseekPro: ModelOption = {
  id: 'deepseek-v4-pro',
  label: 'DeepSeek V4 Pro',
  description: 'Slower, stronger',
  vision: false,
};
export const deepseekModelPresets: ModelOption[] = [deepseekFlash, deepseekPro];

// GET /models lists what the key can use, with modalities when the API reports them. A rejected key (401/403)
// throws, so Settings does not save it. Network failures, 5xx and an empty result keep the presets, so a
// /models outage does not block saving a working key.
async function fetchDeepseekModels(apiKey: string, onUnverified?: (reason: unknown) => void): Promise<ModelOption[]> {
  try {
    const response = await fetch('https://api.deepseek.com/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (response.status === 401 || response.status === 403) throw statusError('DeepSeek', response);
    if (!response.ok) {
      onUnverified?.(statusError('DeepSeek', response));
      return deepseekModelPresets;
    }
    const data = (await response.json()) as { data?: RawModel[] };
    const models = newestFirst(
      (data.data ?? [])
        .filter((m) => classifyModel('deepseek', m).chat)
        .map((m) => toModelOption('deepseek', m, deepseekModelPresets.find((p) => p.id === m.id)?.label ?? String(m.id))),
    );
    return models.length > 0 ? models : deepseekModelPresets;
  } catch (error) {
    const status = errorStatus(error);
    if (status === 401 || status === 403) {
      throw new Error(
        `Failed to fetch DeepSeek models: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }
    onUnverified?.(error);
    return deepseekModelPresets;
  }
}

/** `onUnverified` fires when DeepSeek could not check the key (outage or no connection) and the presets stand in. */
export async function fetchAvailableModels(
  provider: ProviderId,
  apiKey: string,
  onUnverified?: (reason: unknown) => void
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
      return fetchDeepseekModels(apiKey, onUnverified);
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
  chatgpt: [],
  studio: [deepseekFlash],
  deepseek: deepseekModelPresets,
  openai: [{ id: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Fast & efficient', vision: true }],
  anthropic: [
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', description: 'Latest', vision: true },
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', description: 'Fast', vision: true },
  ],
  gemini: [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'Fast & efficient', vision: true },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'More capable', vision: true },
  ],
};
