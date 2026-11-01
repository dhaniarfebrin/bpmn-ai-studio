import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ProviderId } from '../providers';
import { dmnSystemPrompt } from './dmnSkill';
import { changeDecisions } from './dmnTransport';
import { readFixture } from './testUtils';

// Real transport and SDK, fake fetch: the assertions are on what the provider receives.
let sent: { url: string; body: Record<string, unknown> }[] = [];

function stubFetch() {
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response('{"error":{"message":"stop"}}', { status: 400, headers: { 'content-type': 'application/json' } });
    }),
  );
}

function useProvider(provider: ProviderId) {
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true, routerBaseUrl: 'http://router.test/v1' });
}

const xml = readFixture('dmn/c7.dmn');

async function callTwice() {
  await changeDecisions({ xml, target: 'c7', request: 'first request', model: 'some-model', selection: ['Rule_1'] }).catch(() => undefined);
  await changeDecisions({ xml, target: 'c7', request: 'second request', model: 'some-model' }).catch(() => undefined);
}

const userContent = (index: number) => {
  const messages = sent[index]!.body.messages as { role: string; content: string }[];
  return messages.find((message) => message.role === 'user')!.content;
};

beforeEach(() => stubFetch());
afterEach(() => vi.unstubAllGlobals());

describe('decision calls and the prompt cache', () => {
  it('marks the Anthropic system prompt, the one of the document target, with an ephemeral cache_control', async () => {
    useProvider('anthropic');
    await callTwice();
    expect(sent).toHaveLength(2);
    for (const call of sent) {
      expect(call.body.system).toEqual([{ type: 'text', text: dmnSystemPrompt('c7'), cache_control: { type: 'ephemeral' } }]);
      expect(JSON.stringify(call.body.messages)).not.toContain('cache_control');
    }
  });

  it.each(['openai', 'gemini', 'deepseek', 'router'] as const)('sends no Anthropic cache option to %s', async (provider) => {
    useProvider(provider);
    await callTwice();
    expect(sent).toHaveLength(2);
    const raw = JSON.stringify(sent[0]!.body);
    expect(raw).toContain(dmnSystemPrompt('c7').slice(0, 40));
    expect(raw).not.toMatch(/cache_control|cacheControl|cachedContent/);
  });

  it('puts the decisions first in the user message and what varies per request after them', async () => {
    useProvider('deepseek');
    await callTwice();
    const [a, b] = [userContent(0), userContent(1)];
    const view = (text: string) => text.slice(0, text.indexOf('\n\n[REQ]'));
    expect(a.startsWith('[DMN]\n{')).toBe(true);
    expect(b.startsWith('[DMN]\n{')).toBe(true);
    // The same decisions give the same bytes in front; the selection and the request come after.
    const shared = a.slice(0, a.indexOf('\n\n[SELECTION]'));
    expect(b.startsWith(shared)).toBe(true);
    expect(view(b)).toBe(shared);
    expect(a).toContain('[SELECTION]\n- rule Rule_1');
    expect(a.endsWith('[REQ]\nfirst request')).toBe(true);
    expect(b.endsWith('[REQ]\nsecond request')).toBe(true);
  });

  it('asks for JSON mode on the first call', async () => {
    useProvider('openai');
    await callTwice();
    expect(JSON.stringify(sent[0]!.body)).toMatch(/response_format|json_object|json_schema/);
  });
});
