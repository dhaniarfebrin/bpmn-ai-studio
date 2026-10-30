import type { ProviderId } from './providers';
import type { ModelOption } from './providerModels';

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
};

/** Swaps retired ids in a saved model list for their replacements, without duplicates. */
export function migrateRetiredModels(provider: ProviderId, models: ModelOption[]): ModelOption[] {
  const table = RETIRED[provider] ?? [];
  const out: ModelOption[] = [];
  for (const model of models) {
    const next = table.find(([pattern]) => pattern.test(model.id))?.[1] ?? model;
    if (!out.some((m) => m.id === next.id)) out.push(next);
  }
  return out;
}
