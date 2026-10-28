export interface UsageTotals {
  /** All input tokens of the call, cached ones included. */
  input: number;
  output: number;
  total: number;
  /** Input tokens read from the provider's prompt cache (a part of `input`). */
  cachedInput?: number;
  /** Input tokens written to the prompt cache (a part of `input`); Anthropic reports them, billed above base input. */
  cacheWrite?: number;
}

// AI SDK v5+ reports input/output tokens; older providers report prompt/completion.
// AI SDK v6 adds inputTokenDetails.cacheReadTokens/cacheWriteTokens (and the deprecated cachedInputTokens).
// DeepSeek's prompt_cache_hit_tokens reaches cacheReadTokens through prompt_tokens_details.cached_tokens.
export function normalizeUsage(raw: unknown): UsageTotals | null {
  if (!raw || typeof raw !== 'object') return null;
  const values = raw as Record<string, unknown>;
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;

  const input = num(values.inputTokens) ?? num(values.promptTokens);
  const output = num(values.outputTokens) ?? num(values.completionTokens);
  const total =
    num(values.totalTokens) ?? (input !== undefined && output !== undefined ? input + output : undefined);

  if (input === undefined && output === undefined && total === undefined) return null;
  const usage: UsageTotals = {
    input: input ?? 0,
    output: output ?? 0,
    total: total ?? (input ?? 0) + (output ?? 0),
  };

  const details = (values.inputTokenDetails ?? {}) as Record<string, unknown>;
  const cachedInput = Math.min(
    Math.max(num(details.cacheReadTokens) ?? num(values.cachedInputTokens) ?? 0, 0),
    usage.input,
  );
  const cacheWrite = Math.min(Math.max(num(details.cacheWriteTokens) ?? 0, 0), usage.input - cachedInput);
  if (cachedInput > 0) usage.cachedInput = cachedInput;
  if (cacheWrite > 0) usage.cacheWrite = cacheWrite;
  return usage;
}

/** One line for the diagnostics log: input, cached input, hit ratio, output. */
export function describeUsage(usage: UsageTotals): string {
  const cached = usage.cachedInput ?? 0;
  const hit = usage.input > 0 ? Math.round((cached / usage.input) * 100) : 0;
  const written = usage.cacheWrite ? `, cache write ${usage.cacheWrite}` : '';
  return `input ${usage.input} (cached ${cached}, hit ${hit}%${written}), output ${usage.output}`;
}

export function formatUsage(usage: UsageTotals | null | undefined): string | null {
  if (!usage || usage.total <= 0) return null;
  return `${usage.total.toLocaleString()} tok`;
}
