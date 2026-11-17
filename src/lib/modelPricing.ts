import type { ProviderId } from './providers';

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
  /** USD per 1M cached input tokens (cache hits); unset means unverified, priced at `input`. */
  cachedInput?: number;
  /** USD per 1M tokens written to the prompt cache (Anthropic 5-minute writes); unset means priced at `input`. */
  cacheWrite?: number;
}

// Standard (non-batch) list prices in USD per 1M tokens, checked 2026-10-29 on:
//   openai    https://developers.openai.com/api/docs/pricing (redirect of platform.openai.com/docs/pricing; cached input)
//   anthropic https://platform.claude.com/docs/en/about-claude/pricing (cache hits and 5-minute cache writes)
//   gemini    https://ai.google.dev/gemini-api/docs/pricing (Pro: prompts <= 200k tokens; output includes thinking;
//             context caching rate, which implicit cache hits get too)
//   deepseek  https://api-docs.deepseek.com/quick_start/pricing (PEAK rates for cache-miss input, cache-hit input and output:
//             off-peak is half of peak, so this is an upper estimate)
// Added 2026-10-30 (same pages): gpt-6-luna, claude-sonnet-5-5 (cache hits are 0.05x base input) and
// gemini-3.5-flash-lite. gemini-3.8-flash is priced at its 2027-01-01 rates ($0.75/$3.75 until 2026-12-31, then double),
// so it stays an upper estimate. claude-haiku-5-5 is left out: its price depends on prompt size (100k tokens).
// Left out on purpose: the retired deepseek-chat and deepseek-reasoner, the custom router (unknown backend) and any
// model not verified. Unlisted means tokens only.
const PRICES: Partial<Record<ProviderId, Record<string, ModelPrice>>> = {
  openai: {
    'gpt-4.1': { input: 2, output: 8, cachedInput: 0.5 },
    'gpt-4.1-mini': { input: 0.4, output: 1.6, cachedInput: 0.1 },
    'gpt-6-luna': { input: 0.1, output: 0.5, cachedInput: 0.01 },
  },
  anthropic: {
    'claude-sonnet-5-5': { input: 2, output: 10, cachedInput: 0.1, cacheWrite: 2.5 },
    'claude-sonnet-4-5': { input: 3, output: 15, cachedInput: 0.3, cacheWrite: 3.75 },
    'claude-haiku-4-5': { input: 1, output: 5, cachedInput: 0.1, cacheWrite: 1.25 },
  },
  gemini: {
    'gemini-3.5-flash-lite': { input: 0.3, output: 2.5, cachedInput: 0.03 },
    'gemini-3.8-flash': { input: 1.5, output: 7.5, cachedInput: 0.15 },
    'gemini-2.5-flash': { input: 0.3, output: 2.5, cachedInput: 0.03 },
    'gemini-2.5-pro': { input: 1.25, output: 10, cachedInput: 0.125 },
  },
  deepseek: {
    'deepseek-flash': { input: 0.3, output: 1.2, cachedInput: 0.006 },
    'deepseek-v4-pro': { input: 1.32, output: 3.96, cachedInput: 0.044 },
  },
};

/** Exact id, or a dated snapshot of it ("claude-sonnet-4-5-20250929"); never a sibling like "gpt-4.1-nano". */
export function getModelPrice(provider: ProviderId, model: string): ModelPrice | null {
  // Studio serves deepseek-flash, so it is priced from the deepseek table.
  const table = PRICES[provider === 'studio' ? 'deepseek' : provider];
  if (!table) return null;
  if (Object.hasOwn(table, model)) return table[model];
  const key = Object.keys(table).find((id) => model.startsWith(`${id}-`) && /^\d/.test(model.slice(id.length + 1)));
  return key ? table[key] : null;
}

/**
 * USD for one call, or null when the model has no verified price or nothing was used. `input` includes the cached
 * tokens; a cache rate that is not verified falls back to the full input rate, so the figure stays an upper estimate.
 */
export function estimateCost(
  provider: ProviderId,
  model: string,
  tokens: { input: number; output: number; cachedInput?: number; cacheWrite?: number },
): number | null {
  const price = getModelPrice(provider, model);
  if (!price || tokens.input + tokens.output <= 0) return null;
  const cached = Math.min(tokens.cachedInput ?? 0, tokens.input);
  const written = Math.min(tokens.cacheWrite ?? 0, tokens.input - cached);
  const fresh = tokens.input - cached - written;
  const usd =
    fresh * price.input +
    cached * (price.cachedInput ?? price.input) +
    written * (price.cacheWrite ?? price.input) +
    tokens.output * price.output;
  return usd / 1_000_000;
}

export function formatCost(usd: number): string {
  return usd < 0.01 ? '< $0.01' : `≈ $${usd.toFixed(2)}`;
}
