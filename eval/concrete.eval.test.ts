import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resultBase } from './runLog';
import corpus from './concrete.json';
import { isShortPrompt } from '@/features/chat/bareRequest';
import { isConcreteRequest } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { useAppStore } from '@/store/useAppStore';

// The concrete check of a short prompt on a diagram with content (isConcreteRequest). Labeled prompts: vague vs naming a change, a target, a question or a follow-up.
// Precision matters most: a concrete prompt must never be answered false. Opt-in: no key, no live run.
// Run: LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=deepseek bunx vitest run --config eval/vitest.config.ts eval/concrete.eval.test.ts

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || getAdapter(provider).defaultModel;

describe('concrete corpus', () => {
  it('has both labels, unique ids, and only prompts that reach the check', () => {
    const ids = new Set(corpus.cases.map((c) => c.id));
    expect(ids.size).toBe(corpus.cases.length);
    expect(corpus.cases.length).toBeGreaterThanOrEqual(24);
    expect(corpus.cases.some((c) => c.concrete)).toBe(true);
    expect(corpus.cases.some((c) => !c.concrete)).toBe(true);
    for (const c of corpus.cases) expect(isShortPrompt(c.prompt)).toBe(true);
  });
});

describe.skipIf(!key)('live concrete check', () => {
  useAppStore.setState({ provider, apiKey: key, isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], sessionTokens: 0, lastUsage: null });

  it('never answers false for a concrete prompt', async () => {
    const rows: { id: string; prompt: string; concrete: boolean; got: boolean }[] = [];
    for (const c of corpus.cases) rows.push({ ...c, got: await isConcreteRequest(c.prompt, model, { history: 'history' in c ? c.history : undefined }) });
    const wrong = rows.filter((r) => r.concrete && !r.got);
    const caught = rows.filter((r) => !r.concrete && !r.got);
    const vagueCount = rows.filter((r) => !r.concrete).length;
    const lines = [
      `# Concrete check (${model})`,
      '',
      `Wrongly blocked (concrete, got false): ${wrong.length} of ${rows.length - vagueCount}`,
      `Caught (vague, got false): ${caught.length} of ${vagueCount}`,
      '',
      ...rows.map((r) => `- ${r.id} "${r.prompt}": expected ${r.concrete}, got ${r.got}${r.concrete !== r.got ? ' MISMATCH' : ''}`),
    ];
    writeFileSync(`${resultBase(model, '-concrete')}.md`, `${lines.join('\n')}\n`);
    console.log(lines.slice(0, 4).join('\n'));
    expect(wrong.map((r) => r.prompt)).toEqual([]);
  });
});
