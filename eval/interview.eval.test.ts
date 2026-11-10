import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resultBase } from './runLog';
import corpus from './interview.json';
import { digestOf } from '@/features/chat/interview';
import { analyzeRichGraph, interviewQuestion } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import { useAppStore } from '@/store/useAppStore';

// Interview mode, live: for two Indonesian scripts the first draw (topic + start answer) has no semantic errors, and the worded
// question of every slot has 2-3 picks in the user's language. Opt-in: no key, no live run.
// Run: LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=deepseek bunx vitest run --config eval/vitest.config.ts eval/interview.eval.test.ts

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || getAdapter(provider).defaultModel;
const SLOTS = ['start', 'first', 'next', 'decider', 'no', 'end'] as const;
const INDONESIAN = /\b(apa|siapa|yang|dan|atau|setelah|kapan|langkah|proses|dimulai|berikutnya|selesai|keputusan|ditolak|bagaimana)\b/i;

describe('interview corpus', () => {
  it('has unique ids and every field per script', () => {
    expect(new Set(corpus.scripts.map((s) => s.id)).size).toBe(corpus.scripts.length);
    expect(corpus.scripts.length).toBeGreaterThanOrEqual(2);
    for (const s of corpus.scripts) {
      for (const field of ['topic', 'start', 'first', 'decider', 'no', 'end'] as const) expect(s[field].length).toBeGreaterThan(0);
      expect(s.next.length).toBeGreaterThan(0);
    }
  });
});

describe.skipIf(!key)('live interview', () => {
  useAppStore.setState({ provider, apiKey: key, isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], sessionTokens: 0, lastUsage: null });

  it('draws a first diagram without semantic errors and words every question with 2-3 picks in the user language', async () => {
    const lines: string[] = [`# Interview (${model})`, ''];
    const problems: string[] = [];
    for (const s of corpus.scripts) {
      const richGraph = normalizeRichGraph(await analyzeRichGraph(`Process: ${s.topic}. Starts when: ${s.start}`, model)).graph;
      const errors = validateGraphSemantics(richGraph).filter((issue) => issue.severity === 'error');
      if (errors.length) problems.push(`${s.id}: ${errors.map((e) => e.message).join('; ')}`);
      const digest = digestOf(richGraph);
      for (const slot of SLOTS) {
        const last = slot === 'next' ? s.next[0] : s.first;
        const asked = await interviewQuestion(slot, digest, last, model);
        lines.push(`- ${s.id}/${slot}: ${asked ? `${asked.question} | ${asked.picks.join(' / ')}` : 'NULL'}`);
        if (!asked) problems.push(`${s.id}/${slot}: no question`);
        else if (asked.picks.length < 2 || asked.picks.length > 3) problems.push(`${s.id}/${slot}: ${asked.picks.length} picks`);
        else if (!INDONESIAN.test(asked.question)) problems.push(`${s.id}/${slot}: not Indonesian: ${asked.question}`);
      }
    }
    writeFileSync(`${resultBase(model, '-interview')}.md`, `${lines.join('\n')}\n\nProblems: ${problems.length}\n${problems.join('\n')}\n`);
    expect(problems).toEqual([]);
  });
});
