import type { Output } from 'ai';
import { errorStatus } from '../providerErrors';

// The AI SDK turns an `output` spec's responseFormat into each provider's native JSON mode
// (OpenAI response_format/text.format json_object, Gemini responseMimeType application/json).
// Output.json() would also re-parse the growing text on every delta and hold back text until it
// parses; this spec keeps the stream identical to plain text and leaves parsing to richGraphParse.
export const jsonOutput: Output.Output<string, string, never> = {
  name: 'json',
  responseFormat: Promise.resolve({ type: 'json' }),
  parseCompleteOutput: async ({ text }) => text,
  parsePartialOutput: async ({ text }) => ({ partial: text }),
  createElementStreamTransform: () => undefined,
};

const OPTION_NAMED = /response_?format|response_?mime_?type|json_object|text\.format/i;

function namesOption(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false;
  const e = error as { message?: unknown; responseBody?: unknown; cause?: unknown };
  const named = [e.message, e.responseBody].some((v) => typeof v === 'string' && OPTION_NAMED.test(v));
  return named || namesOption(e.cause, depth + 1);
}

/** True when a 400/422 (or a status-less) provider error names the JSON option, e.g. "Unsupported parameter: 'response_format'". */
export function isJsonModeError(error: unknown): boolean {
  const status = errorStatus(error);
  if (status !== undefined && status !== 400 && status !== 422) return false;
  return namesOption(error);
}
