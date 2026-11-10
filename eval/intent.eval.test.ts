import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resultBase } from './runLog';
import corpus from './intent.json';
import basesJson from './bases.json';
import { loadBases } from './precision';
import { looksLikeQuestion, needsIntentCheck } from '@/features/chat/submit/questionShape';
import { determineIntent, proposeGraphOps } from '@/lib/llmTransport';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { useAppStore } from '@/store/useAppStore';

// The final route of chat prompts on a diagram: advice, review and analysis must answer, edits must edit.
// Three routing configurations are scored from the same two calls per prompt, so they see identical model replies:
//   A (old gate): a question-shaped prompt goes to the classifier (determineIntent); any other prompt goes straight to the edit call.
//   B (exit only): no classifier; every prompt goes to the edit call, whose `{"talk": true}` reply is the only way out.
//   C (classifier always): every prompt goes to the classifier first.
//   A' (inverted gate, needsIntentCheck): a clear edit command goes straight to the edit call; every other prompt goes to the classifier first.
//   A'' (shipped): as A', but when the classifier said modify the edit call gets `confirmedEdit`, which closes its `{"talk": true}` exit.
//     The confirmed call is made only when the open edit call answered talk after a classifier modify. If it still answers talk, the app runs the full edit, so a classifier
//     modify is final: A'' = the classifier's verdict, then the edit. The confirmed call is logged to show how often the full-edit fallback is needed.
// In A and C, a classifier "modify" still reaches the edit call, which can answer `talk` too. Route = talk when either says talk.
// The edit call is `proposeGraphOps`; nothing is applied. An unreadable edit reply counts as modify (the app retries or falls back to a full edit).
// Precision matters most: an advice, review or analysis prompt must never end as modify. Opt-in: no key, no live run.
// Cost: 2 calls per prompt, plus one confirmed call for each edit the open exit hid (about 170 for the 80-prompt corpus). Run:
// LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=deepseek bunx vitest run --config eval/vitest.config.ts eval/intent.eval.test.ts

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || getAdapter(provider).defaultModel;
const graph = loadBases(basesJson).en;

type Route = 'talk' | 'modify';
type Row = {
  id: string;
  prompt: string;
  route: Route;
  oov: boolean;
  shaped: boolean;
  classifier: Route | 'error';
  exit: Route | 'error';
  A: Route;
  B: Route;
  C: Route;
  Ap: Route;
  Apc: Route;
  confirmed: Route | 'error' | 'skipped';
  sloppy: boolean;
};

describe('intent corpus', () => {
  it('has both routes, unique ids, and in-vocabulary talk prompts reach the classifier', () => {
    const ids = new Set(corpus.cases.map((c) => c.id));
    expect(ids.size).toBe(corpus.cases.length);
    expect(corpus.cases.length).toBeGreaterThanOrEqual(50);
    expect(corpus.cases.some((c) => c.route === 'talk')).toBe(true);
    expect(corpus.cases.some((c) => c.route === 'modify')).toBe(true);
    for (const c of corpus.cases.filter((x) => x.route === 'talk' && !('oov' in x) && !('sloppy' in x))) expect(looksLikeQuestion(c.prompt, true)).toBe(true);
  });

  it('keeps the out-of-vocabulary prompts outside the question shape, or they measure nothing', () => {
    const oov = corpus.cases.filter((c) => 'oov' in c);
    expect(oov.length).toBeGreaterThanOrEqual(20);
    for (const c of oov) expect({ id: c.id, shaped: looksLikeQuestion(c.prompt, true) }).toEqual({ id: c.id, shaped: false });
  });
});

type Config = 'A' | 'B' | 'C' | 'Ap' | 'Apc';
const CONFIGS: Config[] = ['A', 'B', 'C', 'Ap', 'Apc'];
const rate = (rows: Row[], config: Config) => {
  const talk = rows.filter((r) => r.route === 'talk');
  const edit = rows.filter((r) => r.route === 'modify');
  return {
    wrongModify: talk.filter((r) => r[config] === 'modify'),
    missedEdit: edit.filter((r) => r[config] === 'talk'),
    talkTotal: talk.length,
    editTotal: edit.length,
  };
};

describe.skipIf(!key)('live intent check', () => {
  useAppStore.setState({ provider, apiKey: key, isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], sessionTokens: 0, lastUsage: null });

  it('scores the routing configurations', async () => {
    const rows: Row[] = [];
    for (const c of corpus.cases) {
      const history = 'history' in c ? c.history : undefined;
      const shaped = looksLikeQuestion(c.prompt, true);
      let classifier: Row['classifier'];
      try {
        classifier = await determineIntent(c.prompt, graph, model, { history });
      } catch {
        classifier = 'error';
      }
      let exit: Row['exit'];
      try {
        exit = (await proposeGraphOps(graph, c.prompt, model, { history })).talk ? 'talk' : 'modify';
      } catch {
        exit = 'error';
      }
      // The app answers on a classifier failure and edits on an unreadable edit reply.
      const cls: Route = classifier === 'modify' ? 'modify' : 'talk';
      const ex: Route = exit === 'talk' ? 'talk' : 'modify';
      const gated = needsIntentCheck(c.prompt, true);
      let confirmed: Row['confirmed'] = 'skipped';
      if (gated && cls === 'modify' && ex === 'talk') {
        try {
          confirmed = (await proposeGraphOps(graph, c.prompt, model, { history, confirmedEdit: true })).talk ? 'talk' : 'modify';
        } catch {
          confirmed = 'error';
        }
      }
      rows.push({
        id: c.id,
        prompt: c.prompt,
        route: c.route as Route,
        oov: 'oov' in c,
        shaped,
        classifier,
        exit,
        A: (shaped ? cls : 'modify') === 'talk' ? 'talk' : ex,
        B: ex,
        C: cls === 'talk' ? 'talk' : ex,
        Ap: (gated ? cls : 'modify') === 'talk' ? 'talk' : ex,
        Apc: gated ? cls : ex,
        confirmed,
        sloppy: 'sloppy' in c,
      });
    }
    const stats = { A: rate(rows, 'A'), B: rate(rows, 'B'), C: rate(rows, 'C'), Ap: rate(rows, 'Ap'), Apc: rate(rows, 'Apc') };
    const calls = { A: rows.filter((r) => r.shaped).length, B: 0, C: rows.length, Ap: rows.filter((r) => needsIntentCheck(r.prompt, true)).length, Apc: rows.filter((r) => needsIntentCheck(r.prompt, true)).length };
    const oovRows = rows.filter((r) => r.oov);
    const sloppyRows = rows.filter((r) => r.sloppy);
    const lines = [
      `# Intent routing, five configurations (${model})`,
      '',
      'Wrong modify = advice, review or analysis that ends as an edit (must be 0). Missed edit = an edit that ends as an answer (costs a retry).',
      '',
      `| config | wrong modify | missed edit | classifier calls (of ${rows.length}) | wrong modify, out-of-vocabulary | wrong modify, sloppy | missed edit, sloppy |`,
      '|---|---|---|---|---|---|---|',
      ...CONFIGS.map((k) => {
        const s = stats[k];
        const oovWrong = oovRows.filter((r) => r.route === 'talk' && r[k] === 'modify').length;
        const oovTalk = oovRows.filter((r) => r.route === 'talk').length;
        const slWrong = sloppyRows.filter((r) => r.route === 'talk' && r[k] === 'modify').length;
        const slTalk = sloppyRows.filter((r) => r.route === 'talk').length;
        const slMissed = sloppyRows.filter((r) => r.route === 'modify' && r[k] === 'talk').length;
        const slEdit = sloppyRows.filter((r) => r.route === 'modify').length;
        return `| ${k === 'Ap' ? "A'" : k === 'Apc' ? "A'' (shipped)" : k} | ${s.wrongModify.length} of ${s.talkTotal} | ${s.missedEdit.length} of ${s.editTotal} | ${calls[k]} | ${oovWrong} of ${oovTalk} | ${slWrong} of ${slTalk} | ${slMissed} of ${slEdit} |`;
      }),
      '',
      `Classifier errors: ${rows.filter((r) => r.classifier === 'error').length}. Edit-call errors: ${rows.filter((r) => r.exit === 'error').length}.`,
      '',
      ...rows.map(
        (r) =>
          `- ${r.id}${r.oov ? ' (oov)' : ''}${r.sloppy ? ' (sloppy)' : ''}${r.shaped ? ' (shaped)' : ''} "${r.prompt}": expected ${r.route}; classifier ${r.classifier}, edit call ${r.exit}; A ${r.A}, B ${r.B}, C ${r.C}, A' ${r.Ap}, A'' ${r.Apc} (confirmed ${r.confirmed})${CONFIGS.filter((k) => r[k] !== r.route).map((k) => ` ${k}-MISMATCH`).join('')}`,
      ),
    ];
    writeFileSync(`${resultBase(model, '-intent')}.md`, `${lines.join('\n')}\n`);
    console.log(lines.slice(0, 14).join('\n'));
    // The shipped route (A'') must never turn advice into an edit; the others are reported for comparison, not asserted.
    expect(stats.Apc.wrongModify.map((r) => r.prompt)).toEqual([]);
  }, 900_000);
});
