export const MAX_TOKENS = 8192;
// The idle timer resets on every streamed delta; the cap bounds the whole request.
export const REQUEST_IDLE_TIMEOUT_MS = 60_000;
export const REQUEST_MAX_MS = 300_000;
export const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
