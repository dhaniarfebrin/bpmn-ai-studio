import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ProviderId } from '../providers';
import type { EditTarget } from './formEditApply';
import { FORM_EDIT_PROMPT } from './formEditSkill';
import { changeForms } from './formEditTransport';
import { field, form } from './testUtils';

// Real transport and SDK, fake fetch: the assertions are on what the provider receives.
let sent: { url: string; body: Record<string, unknown> }[] = [];

function stubFetch() {
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) => {
      sent.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response('{"error":{"message":"stop"}}', {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    })
  );
}

function useProvider(provider: ProviderId) {
  useAppStore.setState({
    provider,
    apiKey: 'test-key',
    isConfigured: true,
    routerBaseUrl: 'http://router.test/v1',
  });
}

const targets: EditTarget[] = [
  {
    taskId: 't1',
    task: 'Review',
    form: form([field('a', { label: 'A' }), field('b', { label: 'B' })], 't1'),
  },
];

async function callTwice() {
  await changeForms({
    targets,
    request: 'first request',
    model: 'some-model',
    selection: ['id_a'],
  }).catch(() => undefined);
  await changeForms({ targets, request: 'second request', model: 'some-model' }).catch(
    () => undefined
  );
}

const userContent = (index: number) => {
  const messages = sent[index]!.body.messages as { role: string; content: string }[];
  return messages.find((message) => message.role === 'user')!.content;
};

beforeEach(() => stubFetch());
afterEach(() => vi.unstubAllGlobals());

describe('form change calls and the prompt cache', () => {
  it('marks the Anthropic system prompt with an ephemeral cache_control', async () => {
    useProvider('anthropic');
    await callTwice();
    expect(sent).toHaveLength(2);
    for (const call of sent) {
      expect(call.body.system).toEqual([
        { type: 'text', text: FORM_EDIT_PROMPT, cache_control: { type: 'ephemeral' } },
      ]);
      expect(JSON.stringify(call.body.messages)).not.toContain('cache_control');
    }
  });

  it.each(['openai', 'gemini', 'deepseek', 'router'] as const)(
    'sends no Anthropic cache option to %s',
    async (provider) => {
      useProvider(provider);
      await callTwice();
      expect(sent).toHaveLength(2);
      const raw = JSON.stringify(sent[0]!.body);
      expect(raw).toContain(FORM_EDIT_PROMPT.slice(0, 40));
      expect(raw).not.toMatch(/cache_control|cacheControl|cachedContent/);
    }
  );

  it('puts the forms first in the user message and what varies per request after them', async () => {
    useProvider('deepseek');
    await callTwice();
    const [a, b] = [userContent(0), userContent(1)];
    expect(a.startsWith('[FORM]\n{')).toBe(true);
    const shared = a.slice(0, a.indexOf('\n\n[SELECTION]'));
    expect(b.startsWith(shared)).toBe(true);
    expect(b.slice(0, b.indexOf('\n\n[REQ]'))).toBe(shared);
    expect(a.endsWith('[REQ]\nfirst request')).toBe(true);
    expect(b.endsWith('[REQ]\nsecond request')).toBe(true);
  });

  it('asks for JSON mode on the first call', async () => {
    useProvider('openai');
    await callTwice();
    expect(JSON.stringify(sent[0]!.body)).toMatch(/response_format|json_object|json_schema/);
  });
});

describe('the prompt', () => {
  it('has the marker sentence the mock server routes by, and no per-call text', () => {
    expect(FORM_EDIT_PROMPT).toContain('You change the data-entry forms of User Tasks');
    expect(FORM_EDIT_PROMPT).not.toMatch(/\$\{|new Date|Date\.now/);
  });
});
