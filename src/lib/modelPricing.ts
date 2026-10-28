import type { ProviderId } from './providers';

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
}

// Standard (non-batch, non-cached) list prices in USD per 1M tokens, checked 2026-10-29 on:
//   openai    https://developers.openai.com/api/docs/pricing (redirect of platform.openai.com/docs/pricing)
//   anthropic https://platform.claude.com/docs/en/about-claude/pricing
//   gemini    https://ai.google.dev/gemini-api/docs/pricing (Pro: prompts <= 200k tokens; output includes thinking)
//   deepseek  https://api-docs.deepseek.com/quick_start/pricing (cache-miss input; PEAK rates: off-peak and cache hits are
//             cheaper, so this is an upper estimate)
// Left out on purpose: the retired deepseek-chat and deepseek-reasoner, the custom router (unknown backend) and any
// model not verified. Unlisted means tokens only.
const PRICES: Partial<Record<ProviderId, Record<string, ModelPrice>>> = {
  openai: {
    'gpt-4.1': { input: 2, output: 8 },
    'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  },
  anthropic: {
    'claude-sonnet-4-5': { input: 3, output: 15 },
    'claude-haiku-4-5': { input: 1, output: 5 },
  },
  gemini: {
    'gemini-2.5-flash': { input: 0.3, output: 2.5 },
    'gemini-2.5-pro': { input: 1.25, output: 10 },
  },
  deepseek: {
    'deepseek-flash': { input: 0.3, output: 1.2 },
    'deepseek-v4-pro': { input: 1.32, output: 3.96 },
  },
};

/** Exact id, or a dated snapshot of it ("claude-sonnet-4-5-20250929"); never a sibling like "gpt-4.1-nano". */
export function getModelPrice(provider: ProviderId, model: string): ModelPrice | null {
  const table = PRICES[provider];
  if (!table) return null;
  if (Object.hasOwn(table, model)) return table[model];
  const key = Object.keys(table).find((id) => model.startsWith(`${id}-`) && /^\d/.test(model.slice(id.length + 1)));
  return key ? table[key] : null;
}

/** USD for the given tokens, or null when the model has no verified price or nothing was used. */
export function estimateCost(
  provider: ProviderId,
  model: string,
  tokens: { input: number; output: number },
): number | null {
  const price = getModelPrice(provider, model);
  if (!price || tokens.input + tokens.output <= 0) return null;
  return (tokens.input * price.input + tokens.output * price.output) / 1_000_000;
}

export function formatCost(usd: number): string {
  return usd < 0.01 ? '< $0.01' : `≈ $${usd.toFixed(2)}`;
}
