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

// A model without image input rejects a request that carries one with a 400 or 422 naming the image, in the
// error message or the raw response body (wording differs per provider).
function mentionsImages(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as Record<string, unknown>;
  const text = [e.message, e.responseBody].filter((v): v is string => typeof v === 'string').join(' ');
  return /\b(images?|image_url|vision|multimodal|modalit(y|ies))\b/i.test(text) || mentionsImages(e.cause ?? e.lastError, depth + 1);
}

/** Plain-language text for common provider failures; any other error keeps its own message. */
export function friendlyProviderError(error: unknown, providerName: string): string {
  // An empty answer or a refusal is not a format problem; "one change at a time" would mislead.
  if (error instanceof ModelFormatError) return t(error.noJson ? 'errors.noDiagram' : 'errors.badFormat');
  const status = errorStatus(error);
  if (status === 401 || status === 403) return t('errors.keyRejected', { provider: providerName });
  if (status === 402) return t('errors.insufficientBalance', { provider: providerName });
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
