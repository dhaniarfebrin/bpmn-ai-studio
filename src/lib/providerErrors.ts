import { t } from '../i18n';
import { scrubReply } from './disclosure';
import { ModelFormatError } from './richGraphParse';

export function errorStatus(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== 'object' || depth > 3) return undefined;
  const e = error as Record<string, unknown>;
  const direct = e.statusCode ?? e.status;
  if (typeof direct === 'number') return direct;
  return errorStatus(e.cause ?? e.lastError, depth + 1);
}

function isFetchFailure(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  if (error instanceof TypeError && /fetch|load failed/i.test(error.message)) return true;
  const e = error as Record<string, unknown>;
  return isFetchFailure(e.cause ?? e.lastError, depth + 1);
}

// Provider wording lives in the error message and, often, only in the raw response body.
function errorTextMatches(error: unknown, pattern: RegExp, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as Record<string, unknown>;
  const text = [e.message, e.responseBody].filter((v): v is string => typeof v === 'string').join(' ');
  return pattern.test(text) || errorTextMatches(e.cause ?? e.lastError, pattern, depth + 1);
}

// A model without image input rejects a request that carries one with a 400 or 422 naming the image, in the
// error message or the raw response body (wording differs per provider).
const mentionsImages = (error: unknown) =>
  errorTextMatches(error, /\b(images?|image_url|vision|multimodal|modalit(y|ies))\b/i);

// A 429 that means "out of money or out of daily quota" will not clear in seconds, so retrying it is wasted calls.
// OpenAI sends code insufficient_quota; Gemini sends RESOURCE_EXHAUSTED for both per-minute and per-day limits and
// only the per-day quota id names the day.
const QUOTA_RE = /insufficient_quota|PerDay/i;
const GEMINI_KEY_RE = /API key not valid|API_KEY_INVALID/i;
const CREDIT_RE = /credit balance is too low/i;

export function isQuotaExhausted(error: unknown): boolean {
  return errorStatus(error) === 429 && errorTextMatches(error, QUOTA_RE);
}

// The Studio proxy answers 429 and 503 with a code in the body. They are limits that will not clear in seconds,
// so they are never retried (both statuses are in RETRYABLE_STATUS) and get their own text.
export function studioLimitCode(error: unknown): 'quota_exceeded' | 'message_call_cap' | 'budget_exhausted' | null {
  const status = errorStatus(error);
  if (status !== 429 && status !== 503) return null;
  const codes = ['quota_exceeded', 'message_call_cap', 'budget_exhausted'] as const;
  return codes.find((code) => errorTextMatches(error, new RegExp(code))) ?? null;
}

/** A Studio AI limit (daily quota, call cap, budget); the chat offers the own-key wizard next to it. */
export class StudioLimitError extends Error {}

export const isStudioLimit = (error: unknown): boolean => studioLimitCode(error) !== null;

const CHATGPT_LIMIT_RE = /subscription_sharing_usage_limit_exceeded/;

/** The ChatGPT plan's usage limit; it will not clear in seconds, so it is never retried. */
export const isChatgptLimit = (error: unknown): boolean => errorTextMatches(error, CHATGPT_LIMIT_RE);

/** A ChatGPT plan limit; the chat offers "Manage usage" next to it. */
export class ChatgptLimitError extends Error {}

/**
 * The failure inside a ChatGPT stream chunk (`response.failed` or `error`). The SDK reports `response.failed` only
 * as a finish reason and drops the code and message, so the transport reads the raw chunk.
 */
export function chatgptStreamFailure(chunk: unknown): Error | null {
  const c = chunk as { type?: unknown; error?: unknown; response?: { error?: unknown } } | null;
  if (c?.type !== 'response.failed' && c?.type !== 'error') return null;
  const detail = (c.type === 'error' ? c.error : c.response?.error) as { code?: string; message?: string } | undefined;
  const code = detail?.code ?? 'response_failed';
  // The statuses let the retry rules treat it like the same failure sent as an HTTP response.
  const status = CHATGPT_LIMIT_RE.test(code) ? 429 : code === 'subscription_sharing_usage_unavailable' ? 503 : undefined;
  return Object.assign(new Error(`${code}: ${detail?.message ?? ''}`), { status });
}

function chatgptMessage(error: unknown, status: number | undefined): string | null {
  if (isChatgptLimit(error)) return t('errors.chatgpt.limit');
  if (errorTextMatches(error, /subscription_sharing_user_not_eligible/)) return t('errors.chatgpt.notEligible');
  if (errorTextMatches(error, /chatgpt_plan_disabled/)) return t('errors.chatgpt.planDisabled');
  if (status === 401 || errorTextMatches(error, /chatgpt_signed_out/)) return t('errors.chatgpt.signedOut');
  if (status === 403) return t('errors.chatgpt.planDisabled');
  return null;
}

/** Plain-language text for common provider failures; any other error keeps its own message. */
export function friendlyProviderError(error: unknown, providerName: string): string {
  // An empty answer or a refusal is not a format problem; "one change at a time" would mislead.
  if (error instanceof ModelFormatError) return t(error.noJson ? 'errors.noDiagram' : 'errors.badFormat');
  const limit = studioLimitCode(error);
  if (limit) return t(`errors.studio.${limit}`);
  const status = errorStatus(error);
  // A sign-in, not a key: never "API key rejected".
  const plan = providerName === 'ChatGPT' ? chatgptMessage(error, status) : null;
  if (plan) return plan;
  if (status === 401 || status === 403) return t('errors.keyRejected', { provider: providerName });
  if (status === 402) return t('errors.insufficientBalance', { provider: providerName });
  if (isQuotaExhausted(error) || (status === 400 && errorTextMatches(error, CREDIT_RE))) {
    return t('errors.insufficientBalance', { provider: providerName });
  }
  if (status === 400 && errorTextMatches(error, GEMINI_KEY_RE)) {
    return t('errors.keyRejected', { provider: providerName });
  }
  if (status === 429) return t('errors.rateLimited', { provider: providerName });
  if (status === 404) return t('errors.modelUnavailable');
  if ((status === 400 || status === 422) && mentionsImages(error)) {
    return t('errors.imageRejected', { provider: providerName });
  }
  if (status !== undefined && status >= 500) return t('errors.providerDown', { provider: providerName });
  if (status === undefined && isFetchFailure(error)) {
    return t('errors.unreachable', { provider: providerName });
  }
  // An unknown error keeps its own words, minus any internal term in them.
  return scrubReply(error instanceof Error ? error.message : String(error));
}
