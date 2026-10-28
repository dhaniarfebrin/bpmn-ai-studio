import { describe, expect, it } from 'vitest';
import { streamText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAnthropic } from '@ai-sdk/anthropic';
import { isJsonModeError, jsonOutput } from './jsonMode';

type Fetch = typeof globalThis.fetch;
type Model = Parameters<typeof streamText>[0]['model'];

// Real SDK, fake fetch: proves the request body carries each provider's native JSON option.
async function requestBody(model: (fetch: Fetch) => Model, json: boolean) {
  let body: Record<string, unknown> = {};
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response('{"error":{"message":"stop"}}', { status: 400, headers: { 'content-type': 'application/json' } });
  }) as Fetch;
  const result = streamText({
    model: model(fetch),
    prompt: 'Reply in JSON.',
    output: json ? jsonOutput : undefined,
    onError: () => undefined,
  });
  for await (const part of result.fullStream) void part;
  return body;
}

const openai = (fetch: Fetch) => createOpenAI({ apiKey: 'k', fetch });
const gemini = (fetch: Fetch) => createGoogleGenerativeAI({ apiKey: 'k', fetch })('gemini-2.5-flash');

describe('provider JSON option as the SDK sends it', () => {
  it('OpenAI chat (DeepSeek, router) sends response_format json_object', async () => {
    const body = await requestBody((f) => openai(f).chat('m'), true);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('OpenAI responses sends text.format json_object', async () => {
    const body = await requestBody((f) => openai(f)('m'), true);
    expect(body.text).toEqual({ format: { type: 'json_object' } });
  });

  it('Gemini sends responseMimeType application/json', async () => {
    const body = await requestBody(gemini, true);
    expect(body.generationConfig).toMatchObject({ responseMimeType: 'application/json' });
  });

  it('sends no JSON option when it is off', async () => {
    expect((await requestBody((f) => openai(f).chat('m'), false)).response_format).toBeUndefined();
    expect((await requestBody(gemini, false)).generationConfig).not.toHaveProperty('responseMimeType');
  });

  it('streams the text deltas through unchanged', async () => {
    // A fenced first chunk does not parse as partial JSON; Output.json() would hold it back.
    const chunk = (content: string) =>
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { content } }] })}\n\n`;
    const sse = chunk('```json\n{"a":') + chunk('1}\n```') + 'data: [DONE]\n\n';
    const fetch = (async () =>
      new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })) as unknown as Fetch;
    const result = streamText({ model: openai(fetch).chat('m'), prompt: 'x', output: jsonOutput });
    const deltas: string[] = [];
    for await (const part of result.fullStream) if (part.type === 'text-delta') deltas.push(part.text);
    expect(deltas).toEqual(['```json\n{"a":', '1}\n```']);
  });
});

describe('Anthropic', () => {
  it('sends no JSON option, so the adapter leaves JSON mode off', async () => {
    const body = await requestBody((f) => createAnthropic({ apiKey: 'k', fetch: f })('claude-sonnet-4-5'), false);
    expect(body).not.toHaveProperty('response_format');
    expect(body).not.toHaveProperty('output_format');
  });
});

describe('isJsonModeError', () => {
  it.each([
    "Unsupported parameter: 'response_format' is not supported with this model.",
    'Request contains an invalid argument: response_mime_type',
    'Invalid value: responseMimeType',
    'json_object is not supported',
    "Unknown parameter: 'text.format'.",
    'JSON mode is not enabled for models/gemma-3-27b-it',
    'JSON mode is not supported by this model',
    'JSON output is not supported for this model',
    'JSON response format is not supported',
  ])('recognises %s', (message) => {
    expect(isJsonModeError(new Error(message))).toBe(true);
  });

  it.each([400, 422])('recognises a %i that names the option', (statusCode) => {
    expect(isJsonModeError(Object.assign(new Error("Unsupported parameter: 'response_format'"), { statusCode }))).toBe(true);
  });

  it('does not treat the bare word json as the option', () => {
    expect(isJsonModeError(new Error('Invalid JSON mode for this model'))).toBe(false);
    expect(isJsonModeError(Object.assign(new Error('Invalid JSON in request body'), { statusCode: 400 }))).toBe(false);
  });

  it('ignores an option name on a non-400/422 status', () => {
    for (const statusCode of [401, 429, 500]) {
      expect(isJsonModeError(Object.assign(new Error("response_format: server hiccup"), { statusCode }))).toBe(false);
    }
  });

  it('follows lastError like the status lookup does', () => {
    const retry = Object.assign(new Error('Failed after 3 attempts'), {
      lastError: Object.assign(new Error("Unsupported parameter: 'response_format'"), { statusCode: 400 }),
    });
    expect(isJsonModeError(retry)).toBe(true);
  });

  it('looks at the response body and the cause', () => {
    const withBody = Object.assign(new Error('Bad Request'), { responseBody: '{"param":"response_format"}' });
    expect(isJsonModeError(withBody)).toBe(true);
    expect(isJsonModeError(new Error('outer', { cause: new Error('response_format rejected') }))).toBe(true);
  });

  it('ignores unrelated errors', () => {
    expect(isJsonModeError(new Error('Authentication Fails'))).toBe(false);
    expect(isJsonModeError(new Error('context length exceeded'))).toBe(false);
    expect(isJsonModeError(undefined)).toBe(false);
  });
});
