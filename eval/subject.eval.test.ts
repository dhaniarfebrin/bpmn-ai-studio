import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resultBase } from './runLog';
import corpus from './subject.json';
import { isShortPrompt } from '@/features/chat/bareRequest';
import { hasProcessSubject } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { useAppStore } from '@/store/useAppStore';

// The subject check of a short first prompt (hasProcessSubject). Labeled prompts: casual without a subject vs short with one.
// Precision matters most: a prompt with a subject must never be answered false. Opt-in: no key, no live run.
// Run: LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=deepseek bunx vitest run --config eval/vitest.config.ts eval/subject.eval.test.ts

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || getAdapter(provider).defaultModel;

describe('subject corpus', () => {
  it('has both labels, unique ids, and only prompts that reach the check', () => {
    const ids = new Set(corpus.cases.map((c) => c.id));
    expect(ids.size).toBe(corpus.cases.length);
    expect(corpus.cases.length).toBeGreaterThanOrEqual(20);
    expect(corpus.cases.some((c) => c.subject)).toBe(true);
    expect(corpus.cases.some((c) => !c.subject)).toBe(true);
    for (const c of corpus.cases) expect(isShortPrompt(c.prompt)).toBe(true);
  });
});

describe.skipIf(!key)('live subject check', () => {
  useAppStore.setState({ provider, apiKey: key, isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], sessionTokens: 0, lastUsage: null });

  it('never answers false for a prompt with a subject', async () => {
    const rows: { id: string; prompt: string; subject: boolean; got: boolean }[] = [];
    for (const c of corpus.cases) rows.push({ ...c, got: await hasProcessSubject(c.prompt, model) });
    const wrong = rows.filter((r) => r.subject && !r.got);
    const caught = rows.filter((r) => !r.subject && !r.got);
    const noSubject = rows.filter((r) => !r.subject).length;
    const lines = [
      `# Subject check (${model})`,
      '',
      `Wrongly blocked (subject, got false): ${wrong.length} of ${rows.length - noSubject}`,
      `Caught (no subject, got false): ${caught.length} of ${noSubject}`,
      '',
      ...rows.map((r) => `- ${r.id} "${r.prompt}": expected ${r.subject}, got ${r.got}${r.subject !== r.got ? ' MISMATCH' : ''}`),
    ];
    writeFileSync(`${resultBase(model, '-subject')}.md`, `${lines.join('\n')}\n`);
    console.log(lines.slice(0, 4).join('\n'));
    expect(wrong.map((r) => r.prompt)).toEqual([]);
  });
});
