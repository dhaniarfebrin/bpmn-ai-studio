import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { streamLLMResponse } from '@/lib/llmTransport';
import { friendlyProviderError, isChatgptLimit } from '@/lib/providerErrors';
import { resetJsonModeRejections } from '@/lib/providers/jsonMode';
import { applyChatgptStatus } from '@/store/applyChatgptStatus';
import { useAppStore } from '@/store/useAppStore';
import { getChatgptStatus, loadChatgptStatus, logout, takeChatgptReturn } from './status';

const SIGNED_IN = { signedIn: true, planEnabled: true, email: 'a@example.com', models: [{ id: 'gpt-x', label: 'GPT X' }] };

const sse = (...events: object[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });

const delta = { type: 'response.output_text.delta', item_id: 'm1', delta: 'hi' };
const completed = { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } };

async function run(opts?: { json?: boolean }): Promise<string> {
  let text = '';
  const messages = [{ role: 'user' as const, content: 'draw it' }];
  for await (const event of streamLLMResponse(messages, 'rules', 'gpt-x', opts)) {
    if (event.type === 'text_delta') text += event.text;
  }
  return text;
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  vi.stubEnv('VITE_LOCAL_SERVER', '1');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockResolvedValueOnce(Response.json(SIGNED_IN));
  await loadChatgptStatus();
  useAppStore.getState().setProvider('chatgpt');
  resetJsonModeRejections();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('ChatGPT plan requests', () => {
  it('sends only what plan usage accepts, with no token from the browser', async () => {
    fetchMock.mockResolvedValueOnce(sse(delta, completed));
    expect(await run({ json: true })).toBe('hi');

    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toBe(`${window.location.origin}/api/chatgpt/v1/responses`);
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('x-bpmn-studio')).toBe('1');
    const body = JSON.parse(String(init?.body));
    expect(Object.keys(body).sort()).toEqual(['input', 'model', 'store', 'stream', 'text']);
    expect(body).toMatchObject({ model: 'gpt-x', store: false, stream: true, text: { format: { type: 'json_object' } } });
    expect(body.input[0]).toEqual({ role: 'developer', content: 'rules' });
  });

  it('reports a usage limit inside response.failed, without a retry', async () => {
    fetchMock.mockResolvedValueOnce(
      sse({
        type: 'response.failed',
        sequence_number: 1,
        response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } },
      }),
    );
    const error = await run().catch((e: unknown) => e);
    expect(isChatgptLimit(error)).toBe(true);
    expect(friendlyProviderError(error, 'ChatGPT')).toMatch(/usage limit/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries without JSON mode when the plan refuses the text option', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { error: { code: 'subscription_sharing_unsupported_capability', param: 'text.format', message: 'no' } },
        { status: 400 },
      ),
    );
    fetchMock.mockResolvedValueOnce(sse(delta, completed));
    expect(await run({ json: true })).toBe('hi');
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).text).toBeUndefined();
  });

  it('asks to sign in again, never says an API key was rejected', () => {
    expect(friendlyProviderError({ status: 401 }, 'ChatGPT')).toMatch(/Sign in again/);
  });
});

describe('stored provider', () => {
  const rehydrate = async () => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({ state: { provider: 'chatgpt', apiKey: '', isConfigured: true, availableModels: [] }, version: 0 }),
    );
    await useAppStore.persist.rehydrate();
    return useAppStore.getState();
  };

  it('stays on ChatGPT in the local build, with the sign-in model list', async () => {
    expect(await rehydrate()).toMatchObject({ provider: 'chatgpt', isConfigured: true, availableModels: SIGNED_IN.models });
  });

  it('falls back in a hosted build', async () => {
    vi.stubEnv('VITE_LOCAL_SERVER', '');
    expect(await rehydrate()).toMatchObject({ provider: 'deepseek', isConfigured: false, availableModels: [] });
  });

  it('keeps ChatGPT when a key is cleared', () => {
    useAppStore.getState().setApiKey('');
    expect(useAppStore.getState()).toMatchObject({ provider: 'chatgpt', isConfigured: true });
  });
});

describe('sign-in return', () => {
  it('ignores a result the app did not ask for', () => {
    window.history.replaceState(null, '', '/?chatgpt=connected');
    expect(takeChatgptReturn()).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('switches to ChatGPT only when the plan is usable', async () => {
    useAppStore.getState().setProvider('deepseek');
    fetchMock.mockResolvedValueOnce(Response.json({ ...SIGNED_IN, planEnabled: false }));
    await loadChatgptStatus();
    applyChatgptStatus(true);
    expect(useAppStore.getState().provider).toBe('deepseek');

    fetchMock.mockResolvedValueOnce(Response.json(SIGNED_IN));
    await loadChatgptStatus();
    applyChatgptStatus();
    expect(useAppStore.getState().provider).toBe('deepseek');
    applyChatgptStatus(true);
    expect(useAppStore.getState()).toMatchObject({ provider: 'chatgpt', isConfigured: true, availableModels: SIGNED_IN.models });
  });

  it('a slow status answer does not undo a sign-out', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const slow = loadChatgptStatus();
    fetchMock.mockResolvedValueOnce(Response.json({ revoked: true }));
    await logout();
    answer(Response.json(SIGNED_IN));
    await slow;
    expect(getChatgptStatus().signedIn).toBe(false);
  });

  it('reads the result once and cleans the address', () => {
    sessionStorage.setItem('bpmn-ai-chatgpt-login', '1');
    window.history.replaceState(null, '', '/?chatgpt=denied&x=1');
    expect(takeChatgptReturn()).toBe('denied');
    expect(window.location.search).toBe('?x=1');
    expect(takeChatgptReturn()).toBeNull();
  });
});
