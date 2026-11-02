import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import reqdocJson from './reqdoc.json';
import {
  allowedSections,
  emptyView,
  factsOf,
  inputOf,
  inventedNumbers,
  languageOf,
  languageShare,
  renderReqDoc,
  scoreReqDoc,
  validateReqDocCases,
  type NarrativeView,
  type ReqDocCase,
  type ReqDocRow,
} from './reqdoc';
import { appendRaw, healthOf, resultBase, runDate, runTag, watchHealth, writeReport } from './runLog';
import type { Reply } from './runLog';
import { getAdapter } from '@/lib/providers';
import type { ProviderId } from '@/lib/providers';
import { buildNarrativePayload, REQDOC_SYSTEM_PROMPT } from '@/lib/reqdoc/ai/reqdocSkill';
import { generateNarrative } from '@/lib/reqdoc/ai/reqdocTransport';
import { useAppStore } from '@/store/useAppStore';

// Live requirements document evaluation: the AI narrative call of the Export > Requirements document workspace, for
// each case of `reqdoc.json`. Opt-in like the other suites: no key, no live run. Metric misses are reported in
// eval/results, not failed; only a provider or transport error fails a case.

const streamTap = vi.hoisted(() => ({ replies: [] as Reply[] }));
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  const { tapStreamText: tap } = await import('./runLog');
  return { ...actual, streamText: tap(actual.streamText, streamTap.replies) };
});

const key = process.env.LIVE_EVAL_KEY;
const provider = (process.env.LIVE_EVAL_PROVIDER || 'deepseek') as ProviderId;
const model = process.env.LIVE_EVAL_MODEL || undefined;

function configureStore() {
  useAppStore.setState({
    provider,
    apiKey: key,
    isConfigured: true,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    sessionTokens: 0,
    lastUsage: null,
  });
}

// Fails at load on a malformed case, with or without a key.
const cases = validateReqDocCases(reqdocJson);

const promptHash = createHash('sha1').update(REQDOC_SYSTEM_PROMPT).digest('hex').slice(0, 8);

function openRun(suffix: string) {
  const name = model ?? getAdapter(provider).defaultModel;
  const base = resultBase(name, suffix);
  const head = { provider, model: name, date: runDate, tag: runTag || undefined };
  const health = watchHealth();
  const first = streamTap.replies.length;
  return {
    base,
    head,
    first,
    finish(render: (head: typeof head, health: ReturnType<typeof healthOf>) => string) {
      health.stop();
      const file = writeReport(base, render(head, healthOf(health.counts, streamTap.replies.slice(first))));
      console.log(`eval results: ${file}`);
    },
  };
}

// ---- the call -----------------------------------------------------------------------------------------

// The app's own transport: JSON mode, one schema retry, then the check (refs, number guard, scrub, caps). What it
// returns is what the user could Apply.
async function runCase(c: ReqDocCase): Promise<{ view: NarrativeView; raw: unknown }> {
  const first = streamTap.replies.length;
  const started = Date.now();
  let view: NarrativeView;
  let diagnostics: { code: string; section?: string; detail?: string }[] = [];
  try {
    const result = await generateNarrative(inputOf(c), { template: c.template, lang: c.lang, model });
    diagnostics = result.diagnostics;
    const count = (...codes: string[]) => diagnostics.filter((d) => codes.includes(d.code)).length;
    view = {
      ...emptyView(),
      sections: result.sections.map((section) => ({
        id: section.id,
        items: section.items.map((item) => ({ text: item.text, refs: item.refs, confirm: item.status === 'confirm' })),
      })),
      firstValid: count('reqdoc-schema-retry', 'reqdoc-schema-failed') === 0,
      forced: count('reqdoc-confirm-forced', 'reqdoc-number-guarded'),
      refsDropped: count('reqdoc-ref-dropped'),
    };
  } catch (error) {
    view = emptyView(error instanceof Error ? error.message : String(error));
  }
  view = { ...view, calls: streamTap.replies.length - first, ms: Date.now() - started };
  return { view, raw: { id: c.id, replies: streamTap.replies.slice(first), diagnostics, sections: view.sections } };
}

describe.skipIf(!key)('live reqdoc', () => {
  const rows: ReqDocRow[] = [];
  let run: ReturnType<typeof openRun>;

  beforeAll(() => {
    run = openRun('-reqdoc');
  });

  afterAll(() => {
    if (rows.length) run.finish((head, health) => renderReqDoc({ ...head, promptHash }, rows, health));
  });

  it.each(cases)('$id', async (c) => {
    configureStore();
    const { view, raw } = await runCase(c);
    const row = scoreReqDoc(c, view, inputOf(c));
    rows.push(row);
    appendRaw(run.base, raw);
    console.log(JSON.stringify({ id: c.id, pass: row.pass, firstValid: row.firstValid, items: row.items, confirm: row.confirmRatio, calls: row.calls, problems: row.problems }));
    expect(view.error, 'provider or transport failure').toBeUndefined();
  });
});

// ---- no key: load and score against canned results ----------------------------------------------------

const HEAD = { provider, model: 'dry-run', date: 'dry' };

const TEXT = {
  en: ['The process starts when an employee submits a request, and the manager must review it.', 'The team will confirm the rules for this step with the owner.'],
  id: ['Proses dimulai ketika karyawan mengajukan permintaan, dan atasan harus memeriksanya.', 'Tim akan mengonfirmasi aturan untuk langkah ini dengan pemilik proses.'],
};

// A result that meets every check: allowed sections only, refs that exist, nothing invented, the case's language.
function goodView(c: ReqDocCase): NarrativeView {
  const facts = factsOf(inputOf(c), c.lang, c.template);
  const ref = [...facts.refs].find((candidate) => /^[A-Za-z]/.test(candidate)) ?? '';
  const [plain, ask] = TEXT[c.lang];
  return {
    ...emptyView(),
    firstValid: true,
    calls: 1,
    ms: 1,
    sections: allowedSections(c.template).map((id) => ({
      id,
      items: [
        { text: plain, refs: ref ? [ref] : [], confirm: false },
        { text: ask, refs: [], confirm: true },
      ],
    })),
  };
}

describe.skipIf(!!key)('reqdoc cases (dry run, no key)', () => {
  it('ships 4 to 6 cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(4);
    expect(cases.length).toBeLessThanOrEqual(6);
    expect(new Set(cases.map((c) => c.lang))).toEqual(new Set(['en', 'id']));
    expect(cases.some((c) => c.source.kind === 'rich')).toBe(true);
    expect(cases.some((c) => c.source.kind === 'template')).toBe(true);
  });

  it.each(cases)('$id: scores nothing as a fail', (c) => {
    const row = scoreReqDoc(c, emptyView('dry run'), inputOf(c));
    expect(row.pass).toBe(false);
    expect(renderReqDoc(HEAD, [row])).toContain(c.id);
  });

  it.each(cases)('$id: a clean result passes', (c) => {
    const row = scoreReqDoc(c, goodView(c), inputOf(c));
    expect(row.problems).toEqual([]);
    expect(row.pass).toBe(true);
    expect(row.confirmRatio).toBe(0.5);
  });
});

describe('reqdoc scoring', () => {
  const c = cases.find((item) => item.id === 'rich-leave-prd-en') as ReqDocCase;
  const input = inputOf(c);
  const withItem = (item: { text: string; refs?: string[]; confirm?: boolean }, section = allowedSections(c.template)[0]): NarrativeView => ({
    ...goodView(c),
    sections: [{ id: section, items: [{ refs: [], confirm: false, ...item }] }],
  });
  const score = (view: NarrativeView) => scoreReqDoc(c, view, input);

  it('fails an invented number that is not marked to confirm', () => {
    const row = score(withItem({ text: 'The manager must answer the request within 37 hours.' }));
    expect(row.inventedSurvived).toBe(1);
    expect(row.pass).toBe(false);
  });

  it('accepts an invented number once the item is marked to confirm', () => {
    const row = score(withItem({ text: 'The manager must answer the request within 37 hours.', confirm: true }));
    expect(row.inventedSurvived).toBe(0);
    expect(row.pass).toBe(true);
    expect(row.ratioFlag).toBe(true);
  });

  it('knows the numbers the input holds', () => {
    const facts = factsOf(input, c.lang, c.template);
    expect(inventedNumbers('Costs 91,250 and 37 hours', facts)).toEqual(['91250', '37']);
    expect(inventedNumbers('See FR-03 and the 1st step', facts).length).toBeLessThanOrEqual(1);
  });

  it('fails a ref that points at nothing', () => {
    const row = score(withItem({ text: 'The manager must review the request.', refs: ['ref_does_not_exist_1'] }));
    expect(row.badRefs).toBe(1);
    expect(row.pass).toBe(false);
  });

  it('fails an internal tag, a type name and an element id in the text', () => {
    const facts = factsOf(input, c.lang, c.template);
    const id = [...facts.refs].find((ref) => /^[a-z]+_[a-z_]+$/.test(ref) && ref.length > 8);
    for (const text of ['See [FORMS] for the fields of the step.', 'The step is a bpmn:UserTask in the process.', ...(id ? [`The task ${id} must run first.`] : [])]) {
      const row = score(withItem({ text }));
      expect(row.internal, text).toBe(1);
      expect(row.pass, text).toBe(false);
    }
  });

  it('fails the wrong language', () => {
    const row = score(withItem({ text: TEXT.id[0] }));
    expect(row.langShare).toBe(0);
    expect(row.pass).toBe(false);
  });

  it('fails a section the template does not let the model write, and a malformed item', () => {
    expect(score(withItem({ text: TEXT.en[0] }, 'flow')).schemaValid).toBe(false);
    expect(score(withItem({ text: '' })).schemaValid).toBe(false);
    expect(score({ ...goodView(c), sections: [{ id: 'summary', items: [] }] }).schemaValid).toBe(false);
  });

  it('flags a confirm ratio of zero without failing the case', () => {
    const row = score(withItem({ text: TEXT.en[0] }));
    expect(row.confirmRatio).toBe(0);
    expect(row.ratioFlag).toBe(true);
    expect(row.pass).toBe(true);
  });

  it('only lets the model write the sections the templates mark as ai or mixed', () => {
    expect(allowedSections('prd')).toEqual(['summary', 'goals', 'scope', 'metrics', 'assumptions']);
    expect(allowedSections('srs')).toEqual(['introduction', 'overall', 'nfr']);
  });

  it('reads the language from function words', () => {
    expect(languageOf(TEXT.en[0])).toBe('en');
    expect(languageOf(TEXT.id[0])).toBe('id');
    expect(languageOf('Leave request')).toBeNull();
    expect(languageShare(['Leave request'], 'id')).toBe(1);
  });

  it('renders a report with the summary lines', () => {
    const text = renderReqDoc({ ...HEAD, promptHash: 'abc12345' }, [score(goodView(c)), score(withItem({ text: 'Costs 91,250 in total.' }))]);
    expect(text).toContain('cases passing: 1/2 (50%)');
    expect(text).toContain('invented numbers that survive the guard (must be 0): 1');
    expect(text).toContain('prompt abc12345');
  });
});

// e2e/mock-llm-server.mjs picks the narrative call by a phrase of the system prompt and reads its sections, language,
// process name and refs from the payload. These checks keep the mock and the real prompt in step.
describe('mock server contract', () => {
  it('finds the narrative call and reads the payload', () => {
    expect(REQDOC_SYSTEM_PROMPT).toContain('narrative parts of a requirements document');
    const c = cases.find((item) => item.id === 'leave-srs-id') as ReqDocCase;
    const payload = buildNarrativePayload(inputOf(c), { template: c.template, lang: c.lang });
    expect(payload.text).toMatch(/^\[DOCUMENT\] .*language: Indonesian.* \| write: introduction, overall, nfr$/m);
    expect(payload.text).toMatch(/^\[PROCESS\] ref=\S+ ".*?"/m);
  });
});
