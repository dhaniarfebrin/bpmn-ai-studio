import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { useAppStore } from '@/store/useAppStore';
import type { ProviderId } from '../providers';
import { FORMS_SYSTEM_PROMPT } from './formSkill';
import { generateForms, regenerateForm } from './formTransport';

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

let current: ProviderId = 'deepseek';

function useProvider(provider: ProviderId) {
  current = provider;
  useAppStore.setState({ provider, apiKey: 'test-key', isConfigured: true });
}

const graph = getTemplate('leave-request', 'en');

async function callBoth() {
  await generateForms(graph, { provider: current }).catch(() => undefined);
  await regenerateForm(graph, 't_review', { provider: current }).catch(() => undefined);
}

beforeEach(() => stubFetch());
afterEach(() => vi.unstubAllGlobals());

describe('form calls and the prompt cache', () => {
  it('sends the same system prompt, marked for the Anthropic cache, on generate and regenerate', async () => {
    useProvider('anthropic');
    await callBoth();
    expect(sent).toHaveLength(2);
    for (const call of sent)
      expect(call.body.system).toEqual([
        { type: 'text', text: FORMS_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      ]);
  });

  it.each(['openai', 'deepseek', 'gemini'] as const)(
    'shares the system prompt and the outline prefix on %s, with no Anthropic cache option',
    async (provider) => {
      useProvider(provider);
      await callBoth();
      expect(sent).toHaveLength(2);
      const [a, b] = sent.map((s) => JSON.stringify(s.body));
      expect(a).toContain(FORMS_SYSTEM_PROMPT.slice(0, 60));
      expect(a).not.toMatch(/cache_control|cacheControl|cachedContent/);
      const prefix = (a.match(/\[PROCESS\][^]*?\[TASKS in flow order\]/) ?? [''])[0];
      expect(prefix.length).toBeGreaterThan(20);
      expect(b).toContain(prefix);
    }
  );

  it('puts the outline first in the user message and everything that varies after it', async () => {
    useProvider('deepseek');
    await callBoth();
    const content = (i: number) => {
      const messages = sent[i].body.messages as { role: string; content: string }[];
      return messages.find((m) => m.role === 'user')!.content;
    };
    expect(content(0).startsWith('[PROCESS]')).toBe(true);
    expect(content(1).startsWith('[PROCESS]')).toBe(true);
    const outline = content(0);
    expect(content(1).startsWith(outline)).toBe(true);
    expect(content(1)).toContain('[WRITE] t_review');
  });
});
