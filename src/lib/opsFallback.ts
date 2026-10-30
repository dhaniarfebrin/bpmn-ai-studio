import { PlanApplyError, PlanFormatError } from './richGraphOps';

// Why the ops route handed an edit to the full-graph path. Diagnostics only: nothing branches on it.
export const OPS_FALLBACK_CLASSES = [
  'format',
  'apply-unsupported',
  'apply-semantic-new',
  'apply-semantic-preexisting',
  'provider',
  'full-edit',
] as const;

export type OpsFallbackClass = (typeof OPS_FALLBACK_CLASSES)[number];

// Where the ops route failed: asking the model, applying its plan, or the full edit it asked for.
export type OpsPhase = 'propose' | 'apply' | 'full';

/**
 * `baseIssues`: semantic error messages the base graph already had. A semantic failure is
 * `preexisting` when every issue it names is one of them, otherwise `new`.
 */
export function classifyOpsFallback(
  error: unknown,
  phase: OpsPhase,
  baseIssues: readonly string[],
): OpsFallbackClass {
  if (phase === 'full') return 'full-edit';
  if (error instanceof PlanFormatError) return 'format';
  if (error instanceof PlanApplyError) {
    if (error.kind === 'unsupported') return 'apply-unsupported';
    const known = new Set(baseIssues);
    return error.issues.every((issue) => known.has(issue))
      ? 'apply-semantic-preexisting'
      : 'apply-semantic-new';
  }
  // Applying a plan only throws on a plan the graph cannot take; asking the model throws on the provider.
  return phase === 'apply' ? 'apply-unsupported' : 'provider';
}

export function describeOpsFallback(cls: OpsFallbackClass, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${cls}: ${message.replace(/\s+/g, ' ').slice(0, 200)}`;
}

/** The class a `describeOpsFallback` detail starts with, or undefined for any other text. */
export function parseOpsFallback(detail: string | undefined): OpsFallbackClass | undefined {
  const head = detail?.split(':', 1)[0];
  return OPS_FALLBACK_CLASSES.find((cls) => cls === head);
}
