export function errorStatus(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== 'object' || depth > 3) return undefined;
  const e = error as Record<string, unknown>;
  const direct = e.statusCode ?? e.status;
  if (typeof direct === 'number') return direct;
  return errorStatus(e.cause ?? e.lastError, depth + 1);
}

function isFetchFailure(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  if (error instanceof TypeError && /fetch/i.test(error.message)) return true;
  const e = error as Record<string, unknown>;
  return isFetchFailure(e.cause ?? e.lastError, depth + 1);
}

/** Plain-language text for common provider failures; any other error keeps its own message. */
export function friendlyProviderError(error: unknown, providerName: string): string {
  const status = errorStatus(error);
  if (status === 401 || status === 403) return `${providerName} rejected the API key. Check it in Settings.`;
  if (status === 402) return `${providerName} reports an insufficient balance. Top up your account, then retry.`;
  if (status === 429) return `${providerName} is limiting requests right now. Wait a minute, then retry.`;
  if (status === 404) return 'The selected model is not available for this key. Choose another model.';
  if (status !== undefined && status >= 500) return `${providerName} is having problems. Retry in a few minutes.`;
  if (status === undefined && isFetchFailure(error)) {
    return `Could not reach ${providerName}. Check your internet connection or the router URL.`;
  }
  return error instanceof Error ? error.message : String(error);
}
