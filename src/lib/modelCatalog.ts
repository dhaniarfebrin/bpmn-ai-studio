import type { ProviderId } from './providers';
import type { ModelOption } from './providerModels';
import { getModelPrice } from './modelPricing';

/** `unknown` means the provider and the id rules cannot tell; the UI lets the user try. */
export type Vision = boolean | 'unknown';

export interface ModelClass {
  /** A text chat model this app can send a prompt to. */
  chat: boolean;
  vision: Vision;
  /** Still callable, but the provider announced a shutdown. */
  deprecated: boolean;
  /** Unix seconds, when the provider reports it. */
  created?: number;
}

/** One entry of a provider's model list, as the provider returns it (`name` is Gemini's id). */
export type RawModel = { id?: string; name?: string } & Record<string, unknown>;

// Model ids a provider has retired, with the replacement a saved list moves onto.
// Anthropic (checked 2026-10-30): https://platform.claude.com/docs/en/about-claude/model-deprecations
//   claude-sonnet-4-5 retires 2026-11-30 (replacement claude-sonnet-5-5); claude-opus-4-1 retired 2026-08-05
//   (replacement claude-opus-4-8, Anthropic's recommendation); Claude 3 models are long retired.
// DeepSeek (checked 2026-10-30): https://api-docs.deepseek.com/updates (deepseek-chat and deepseek-reasoner retired 2026-07-24).
// OpenAI and Gemini have nothing retired yet that a saved list could still hold.
const RETIRED: Record<ProviderId, Array<[RegExp, ModelOption]>> = {
  openai: [],
  gemini: [],
  router: [],
  studio: [],
  deepseek: [
    [/^deepseek-chat$/, { id: 'deepseek-flash', label: 'DeepSeek Flash' }],
    [/^deepseek-reasoner$/, { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' }],
  ],
  anthropic: [
    [/^claude-sonnet-4(-0|-5)?(-\d{8})?$/, { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }],
    [/^claude-opus-4(-0|-1)?(-\d{8})?$/, { id: 'claude-opus-4-8', label: 'Claude Opus 4.8' }],
    [/^claude-3(-\d)?-sonnet(-\d{8})?$/, { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }],
    [/^claude-3(-\d)?-opus(-\d{8})?$/, { id: 'claude-opus-4-8', label: 'Claude Opus 4.8' }],
    [/^claude-3(-\d)?-haiku(-\d{8})?$/, { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' }],
  ],
  chatgpt: [],
};

const replacementFor = (provider: ProviderId, id: string): ModelOption | undefined =>
  RETIRED[provider]?.find(([pattern]) => pattern.test(id))?.[1];

// Default tier per provider, best first (mid-tier, owner decision 2026-10-30; all priced in modelPricing.ts).
const PREFERRED: Record<ProviderId, string[]> = {
  anthropic: ['claude-sonnet-5-5'],
  openai: ['gpt-6-luna'],
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  deepseek: ['deepseek-flash'],
  router: [],
  studio: ['deepseek-flash'],
  chatgpt: [],
};

// Ids that are not text chat, matched as whole segments of the id ("gpt-4o-mini-tts", "gemini-2.5-flash-image").
// Checked 2026-10-30 against the model lists in:
//   https://developers.openai.com/api/docs/models, https://ai.google.dev/gemini-api/docs/models,
//   https://platform.claude.com/docs/en/about-claude/models/overview
const NON_CHAT_TOKENS = [
  'embedding', 'embeddings', 'embed', 'tts', 'audio', 'realtime', 'live', 'transcribe', 'transcription', 'whisper',
  'translate', 'image', 'imagen', 'dall-e', 'sora', 'veo', 'lyria', 'moderation', 'search', 'computer-use',
  'robotics', 'deep-research', 'native-audio', 'aqa', 'instruct', 'babbage', 'davinci', 'curie', 'ada',
];
const NON_CHAT = new RegExp(`(^|[-_.:/])(${NON_CHAT_TOKENS.join('|')})(?=$|[-_.:/\\d])`);

// Chat families. OpenAI also lists ft:, whisper-1, tts-1 and the like; Gemini lists embeddings and AQA.
const CHAT_FAMILY: Partial<Record<ProviderId, RegExp>> = {
  openai: /^(gpt-\d|o\d|chatgpt-)/,
  gemini: /^(gemini|gemma)-/,
};

// Image input by id, for providers whose list says nothing about it. First match wins; no match means 'unknown'.
// Anthropic: every Claude 3 and later model takes images. Gemini: every Gemini chat model is multimodal; Gemma varies.
// OpenAI: GPT-4o, 4.1 and later, the o1/o3/o4 line except the mini/preview text models (docs-derived 2026-10-30).
// DeepSeek: flash takes images and v4-pro does not (owner decision 2026-10-30; confirm with a live image run).
const VISION_BY_ID: Partial<Record<ProviderId, Array<[RegExp, boolean]>>> = {
  anthropic: [
    [/^claude-(2|instant)/, false],
    [/^claude-(\d|[a-z]+-\d)/, true],
  ],
  openai: [
    [/^(gpt-3|gpt-4$|gpt-4-\d|o1-(mini|preview)|o3-mini)/, false],
    [/^(gpt-(4o|4\.\d|4-turbo|4-vision|[5-9]|\d{2,})|o[134](-|$)|chatgpt-4o)/, true],
  ],
  gemini: [[/^gemini-/, true]],
  deepseek: [
    [/^deepseek-flash/, true],
    [/^deepseek-v4-pro/, false],
  ],
};

interface Metadata {
  chat?: false;
  vision?: Vision;
  deprecated?: boolean;
  created?: number;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
const asStrings = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;

// DeepSeek and OpenRouter-style lists: input_modalities / output_modalities, top level or under `architecture`.
function modalityMetadata(raw: RawModel): Metadata {
  const arch = asRecord(raw.architecture);
  const input = asStrings(raw.input_modalities) ?? asStrings(arch?.input_modalities);
  const output = asStrings(raw.output_modalities) ?? asStrings(arch?.output_modalities);
  const meta: Metadata = {};
  if (input) meta.vision = input.includes('image');
  if (output && !output.includes('text')) meta.chat = false;
  return meta;
}

// Each field is optional: a list that lacks one falls through to the id rules.
function metadataOf(provider: ProviderId, raw: RawModel, now: number): Metadata {
  if (provider === 'anthropic') {
    const lifecycle = raw.lifecycle;
    const status = typeof lifecycle === 'string' ? lifecycle : asRecord(lifecycle)?.status;
    const image = asRecord(asRecord(raw.capabilities)?.image_input)?.supported;
    const created = typeof raw.created_at === 'string' ? Date.parse(raw.created_at) : NaN;
    return {
      ...(status === 'retired' ? { chat: false as const } : {}),
      ...(status === 'deprecated' ? { deprecated: true } : {}),
      ...(typeof image === 'boolean' ? { vision: image } : {}),
      ...(Number.isNaN(created) ? {} : { created: Math.floor(created / 1000) }),
    };
  }
  if (provider === 'openai') {
    const shutdown = typeof raw.shutdown_date === 'string' ? Date.parse(raw.shutdown_date) : NaN;
    return {
      ...(typeof raw.created === 'number' ? { created: raw.created } : {}),
      ...(Number.isNaN(shutdown) ? {} : shutdown <= now ? { chat: false as const } : { deprecated: true }),
    };
  }
  if (provider === 'gemini') {
    const methods = asStrings(raw.supportedGenerationMethods);
    return methods && !methods.includes('generateContent') ? { chat: false } : {};
  }
  return modalityMetadata(raw);
}

function rawId(provider: ProviderId, raw: RawModel): string {
  const id = String(raw.id ?? raw.name ?? '');
  return provider === 'gemini' ? id.replace(/^models\//, '') : id;
}

/**
 * Sorts one entry of a provider's list: chat or not, image input, deprecation. Provider metadata wins; then the
 * non-chat id tokens and the chat family allowlist; then the id patterns above. An id nothing recognises stays
 * listed with vision 'unknown' (pickDefaultModel never makes it the default). `now` is injectable for tests.
 */
export function classifyModel(provider: ProviderId, raw: RawModel, now = Date.now()): ModelClass {
  const id = rawId(provider, raw);
  const meta = metadataOf(provider, raw, now);
  const family = CHAT_FAMILY[provider];
  const chat = meta.chat !== false && !NON_CHAT.test(id) && (!family || family.test(id));
  const vision = meta.vision ?? VISION_BY_ID[provider]?.find(([pattern]) => pattern.test(id))?.[1] ?? 'unknown';
  return {
    chat,
    vision,
    deprecated: meta.deprecated ?? !!replacementFor(provider, id),
    ...(meta.created === undefined ? {} : { created: meta.created }),
  };
}

/** A list entry as the dropdown and the store keep it; `created` is only for sorting a fetched list. */
export function toModelOption(
  provider: ProviderId,
  raw: RawModel,
  label: string,
  description?: string,
  now?: number,
): ModelOption & { created?: number } {
  const { vision, deprecated, created } = classifyModel(provider, raw, now);
  return {
    id: rawId(provider, raw),
    label,
    description,
    vision,
    ...(deprecated ? { deprecated } : {}),
    ...(created === undefined ? {} : { created }),
  };
}

const matchesDated = (id: string, preferred: string) => id === preferred || new RegExp(`^${preferred}-\\d{8}$`).test(id);

/**
 * The model to use when the user picks none. Only a chat model that is not deprecated and has a verified price in
 * modelPricing.ts can be it, so nobody silently lands on an expensive or unknown model. The provider's preferred
 * mid-tier model wins; else the cheapest priced one. Undefined means the caller falls back to the adapter default.
 * The custom router has no prices, so it takes its first (manually entered) model.
 */
export function pickDefaultModel(provider: ProviderId, models: ModelOption[]): string | undefined {
  // The ChatGPT sign-in lists its own models, unpriced, in its own order.
  if (provider === 'router' || provider === 'chatgpt') return models[0]?.id;
  const candidates = models.filter((m) => {
    const c = classifyModel(provider, { id: m.id });
    return c.chat && !(m.deprecated ?? c.deprecated) && getModelPrice(provider, m.id) !== null;
  });
  for (const preferred of PREFERRED[provider]) {
    const hit = candidates.find((m) => m.id === preferred) ?? candidates.find((m) => matchesDated(m.id, preferred));
    if (hit) return hit.id;
  }
  const outputPrice = (m: ModelOption) => getModelPrice(provider, m.id)?.output ?? Infinity;
  return candidates.reduce<ModelOption | undefined>(
    (best, m) => (!best || outputPrice(m) < outputPrice(best) ? m : best),
    undefined,
  )?.id;
}

/** Swaps retired ids in a saved model list for their replacements, without duplicates. */
export function migrateRetiredModels(provider: ProviderId, models: ModelOption[]): ModelOption[] {
  const out: ModelOption[] = [];
  for (const model of models) {
    const next = replacementFor(provider, model.id) ?? model;
    if (!out.some((m) => m.id === next.id)) out.push(next);
  }
  return out;
}

/**
 * A saved list on rehydrate: retired ids move to their replacements, ids that are not chat models (saved by an
 * older, looser filter) go, and entries saved before vision existed get it from the id rules. The custom router's
 * manual list is left alone.
 */
export function normalizeSavedModels(provider: ProviderId, models: ModelOption[]): ModelOption[] {
  if (provider === 'router' || provider === 'chatgpt') return models;
  return migrateRetiredModels(provider, models)
    .filter((m) => classifyModel(provider, { id: m.id }).chat)
    .map((m) => (m.vision === undefined ? { ...m, vision: classifyModel(provider, { id: m.id }).vision } : m));
}
