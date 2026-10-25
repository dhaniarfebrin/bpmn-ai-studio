export interface UsageTotals {
  input: number;
  output: number;
  total: number;
}

// AI SDK v5+ reports input/output tokens; older providers report prompt/completion.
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
  return {
    input: input ?? 0,
    output: output ?? 0,
    total: total ?? (input ?? 0) + (output ?? 0),
  };
}

export function formatUsage(usage: UsageTotals | null | undefined): string | null {
  if (!usage || usage.total <= 0) return null;
  return `${usage.total.toLocaleString()} tok`;
}
