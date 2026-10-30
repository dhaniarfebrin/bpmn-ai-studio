import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import openaiFixture from './fixtures/models/openai.json';
import anthropicFixture from './fixtures/models/anthropic.json';
import geminiFixture from './fixtures/models/gemini.json';
import deepseekFixture from './fixtures/models/deepseek.json';
import { classifyModel, normalizeSavedModels, pickDefaultModel } from './modelCatalog';
import { fetchAvailableModels, type ModelOption } from './providerModels';
import type { ProviderId } from './providers';

// The fixtures are docs-derived (2026-10-30), not live captures. Their shutdown dates are read against a fixed clock.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-30T12:00:00Z') }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

async function fetchList(provider: ProviderId, fixture: unknown): Promise<ModelOption[]> {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(fixture)));
  return fetchAvailableModels(provider, 'key');
}

const ids = (models: ModelOption[]) => models.map((m) => m.id);
const find = (models: ModelOption[], id: string) => models.find((m) => m.id === id);

describe('OpenAI list', () => {
  it('drops audio, realtime, transcribe, image, search, embedding and legacy ids', async () => {
    const models = await fetchList('openai', openaiFixture);
    expect(ids(models)).toEqual(['gpt-6-sol', 'gpt-6-luna', 'o4-mini', 'gpt-4.1-mini', 'gpt-4.1']);
    for (const dropped of ['gpt-transcribe', 'gpt-realtime', 'gpt-realtime-mini', 'gpt-image-1', 'gpt-audio']) {
      expect(find(models, dropped)).toBeUndefined();
    }
  });

  it('defaults to gpt-6-luna, not the first or the highest id', async () => {
    const models = await fetchList('openai', openaiFixture);
    expect(models[0]?.id).not.toBe('gpt-6-luna');
    expect(pickDefaultModel('openai', models)).toBe('gpt-6-luna');
  });

  it('marks a model with a future shutdown date deprecated and drops one already shut down', async () => {
    const models = await fetchList('openai', openaiFixture);
    expect(find(models, 'gpt-4.1')?.deprecated).toBe(true);
    expect(find(models, 'gpt-6-luna')?.deprecated).toBeUndefined();
    expect(find(models, 'gpt-4.5-preview')).toBeUndefined();
  });

  it('reads vision from the id', async () => {
    const models = await fetchList('openai', openaiFixture);
    expect(find(models, 'gpt-6-luna')?.vision).toBe(true);
    expect(find(models, 'o4-mini')?.vision).toBe(true);
    expect(classifyModel('openai', { id: 'o3-mini' }).vision).toBe(false);
    expect(classifyModel('openai', { id: 'gpt-3.5-turbo' }).vision).toBe(false);
  });
});

describe('Anthropic list', () => {
  it('drops retired models and flags deprecated ones', async () => {
    const models = await fetchList('anthropic', anthropicFixture);
    expect(ids(models)).toEqual([
      'claude-haiku-5-5',
      'claude-sonnet-5-5',
      'claude-opus-4-8',
      'claude-haiku-4-5-20251001',
      'claude-sonnet-4-5-20250929',
    ]);
    expect(find(models, 'claude-sonnet-4-5-20250929')?.deprecated).toBe(true);
    expect(find(models, 'claude-sonnet-5-5')?.deprecated).toBeUndefined();
  });

  it('defaults to Sonnet 5.5, and to a priced active model when it is missing', async () => {
    const models = await fetchList('anthropic', anthropicFixture);
    expect(pickDefaultModel('anthropic', models)).toBe('claude-sonnet-5-5');
    expect(pickDefaultModel('anthropic', models.filter((m) => m.id !== 'claude-sonnet-5-5'))).toBe(
      'claude-haiku-4-5-20251001',
    );
  });

  it('takes vision from capabilities when present and from the id when absent', async () => {
    const models = await fetchList('anthropic', anthropicFixture);
    expect(find(models, 'claude-sonnet-5-5')?.vision).toBe(true);
    expect(find(models, 'claude-haiku-5-5')?.vision).toBe(true);
    const noImage = { id: 'claude-x', capabilities: { image_input: { supported: false } } };
    expect(classifyModel('anthropic', noImage).vision).toBe(false);
  });

  it('asks for up to 1000 models and follows has_more', async () => {
    const first = { data: [{ id: 'claude-sonnet-5-5' }], has_more: true, last_id: 'claude-sonnet-5-5' };
    const second = { data: [{ id: 'claude-opus-4-8' }], has_more: false, last_id: 'claude-opus-4-8' };
    const fetchMock = vi.fn().mockResolvedValueOnce(json(first)).mockResolvedValueOnce(json(second));
    vi.stubGlobal('fetch', fetchMock);
    const models = await fetchAvailableModels('anthropic', 'key');
    expect(ids(models).sort()).toEqual(['claude-opus-4-8', 'claude-sonnet-5-5']);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.anthropic.com/v1/models?limit=1000');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.anthropic.com/v1/models?limit=1000&after_id=claude-sonnet-5-5');
  });
});

describe('Gemini list', () => {
  it('drops TTS, image, live, embedding, AQA and Imagen, keeps chat and Gemma', async () => {
    const models = await fetchList('gemini', geminiFixture);
    expect(ids(models)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemma-3-27b-it']);
  });

  it('defaults to gemini-3.5-flash-lite and marks Gemma vision unknown', async () => {
    const models = await fetchList('gemini', geminiFixture);
    expect(pickDefaultModel('gemini', models)).toBe('gemini-3.5-flash-lite');
    expect(find(models, 'gemini-3.5-flash-lite')?.vision).toBe(true);
    expect(find(models, 'gemma-3-27b-it')?.vision).toBe('unknown');
  });

  it('asks for 1000 per page and follows nextPageToken', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }], nextPageToken: 'next' }))
      .mockResolvedValueOnce(json({ models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] }));
    vi.stubGlobal('fetch', fetchMock);
    const models = await fetchAvailableModels('gemini', 'k');
    expect(ids(models)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('pageSize=1000');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('pageToken=next');
  });
});

describe('DeepSeek list', () => {
  it('reads vision from modalities: flash yes, v4-pro no', async () => {
    const models = await fetchList('deepseek', deepseekFixture);
    expect(find(models, 'deepseek-flash')?.vision).toBe(true);
    expect(find(models, 'deepseek-v4-pro')?.vision).toBe(false);
  });

  it('uses the id rule when the list has no modalities', () => {
    expect(classifyModel('deepseek', { id: 'deepseek-flash' }).vision).toBe(true);
    expect(classifyModel('deepseek', { id: 'deepseek-v4-pro' }).vision).toBe(false);
  });

  it('keeps an unknown id listed with vision unknown, and never as the default', async () => {
    const models = await fetchList('deepseek', deepseekFixture);
    expect(find(models, 'deepseek-future-x')?.vision).toBe('unknown');
    expect(pickDefaultModel('deepseek', models)).toBe('deepseek-flash');
    expect(pickDefaultModel('deepseek', [{ id: 'deepseek-future-x', label: 'x' }])).toBeUndefined();
  });

  it('falls back to the presets when /models fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    const models = await fetchAvailableModels('deepseek', 'key');
    expect(ids(models)).toEqual(['deepseek-flash', 'deepseek-v4-pro']);
  });
});

describe('pickDefaultModel', () => {
  it('never picks an unpriced, deprecated or non-chat model', () => {
    const list: ModelOption[] = [
      { id: 'gpt-realtime', label: 'a' },
      { id: 'gpt-9-future', label: 'b' },
      { id: 'gpt-4.1', label: 'c', deprecated: true },
    ];
    expect(pickDefaultModel('openai', list)).toBeUndefined();
  });

  it('takes the cheapest priced model when the preferred one is absent', () => {
    const list: ModelOption[] = [
      { id: 'gpt-4.1', label: 'a' },
      { id: 'gpt-4.1-mini', label: 'b' },
    ];
    expect(pickDefaultModel('openai', list)).toBe('gpt-4.1-mini');
  });

  it('takes the first model of the custom router', () => {
    expect(pickDefaultModel('router', [{ id: 'mine', label: 'Mine' }])).toBe('mine');
    expect(pickDefaultModel('router', [])).toBeUndefined();
  });
});

describe('classifyModel', () => {
  it('leaves an unrecognised id as chat with unknown vision', () => {
    expect(classifyModel('anthropic', { id: 'brand-new-model' })).toMatchObject({ chat: true, vision: 'unknown' });
    expect(classifyModel('router', { id: 'anything' })).toMatchObject({ chat: true, vision: 'unknown' });
  });

  it('reads router modalities when the list gives them', () => {
    const raw = { id: 'x', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } };
    expect(classifyModel('router', raw).vision).toBe(true);
    expect(classifyModel('router', { id: 'y', output_modalities: ['image'] }).chat).toBe(false);
  });

  it('tolerates Anthropic metadata that is missing or oddly shaped', () => {
    expect(classifyModel('anthropic', { id: 'claude-sonnet-5-5', capabilities: null, lifecycle: null }).vision).toBe(true);
    expect(classifyModel('anthropic', { id: 'claude-x', lifecycle: { status: 'retired' } }).chat).toBe(false);
  });

  it('cuts non-chat ids by whole segment only', () => {
    expect(classifyModel('openai', { id: 'gpt-4o-mini-tts' }).chat).toBe(false);
    expect(classifyModel('openai', { id: 'gpt-5-chat-latest' }).chat).toBe(true);
    expect(classifyModel('gemini', { name: 'models/gemini-2.5-flash-preview-native-audio-dialog' }).chat).toBe(false);
    expect(classifyModel('gemini', { name: 'models/gemini-flash-latest' }).chat).toBe(true);
  });
});

describe('normalizeSavedModels', () => {
  it('drops saved non-chat ids and fills in vision for older lists', () => {
    const saved: ModelOption[] = [
      { id: 'gpt-transcribe', label: 'gpt-transcribe' },
      { id: 'gpt-6-luna', label: 'gpt-6-luna' },
    ];
    expect(normalizeSavedModels('openai', saved)).toEqual([{ id: 'gpt-6-luna', label: 'gpt-6-luna', vision: true }]);
  });

  it('leaves the router list as typed', () => {
    const saved: ModelOption[] = [{ id: 'gpt-transcribe', label: 'mine' }];
    expect(normalizeSavedModels('router', saved)).toBe(saved);
  });
});
