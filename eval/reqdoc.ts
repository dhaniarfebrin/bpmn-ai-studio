import { z } from 'zod';
import { build } from '../src/lib/reqdoc/build';
import type { ReqDocInput } from '../src/lib/reqdoc/digest';
import { richLeaveInput, templateInput } from '../src/lib/reqdoc/fixtures';
import type { DocLang, DocTemplate } from '../src/lib/reqdoc/model';
import { renderMarkdown } from '../src/lib/reqdoc/render/markdown';
import { PRD_SECTIONS } from '../src/lib/reqdoc/templates/prd';
import { SRS_SECTIONS } from '../src/lib/reqdoc/templates/srs';
import { scrubInternal } from '../src/lib/disclosure';
import { renderHealth, type RunHead, type RunHealth } from './precision';

// Pure scoring for the live requirements document eval. No provider, no I/O: the dry run in
// reqdoc.eval.test.ts scores canned results without a key. Metrics are rule based (no model as judge):
// see eval/README.md, section Requirements document.

const Source = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('template'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('rich') }),
]);

export const Case = z.strictObject({
  id: z.string().min(1),
  source: Source,
  template: z.enum(['prd', 'srs']),
  lang: z.enum(['en', 'id']),
});
export type ReqDocCase = z.infer<typeof Case>;

const File = z.strictObject({ description: z.string().optional(), cases: z.array(Case).min(1) });

/** Fails at load on a malformed case or a duplicate id. */
export function validateReqDocCases(json: unknown): ReqDocCase[] {
  const file = File.parse(json);
  const ids = new Set<string>();
  for (const item of file.cases) {
    if (ids.has(item.id)) throw new Error(`duplicate reqdoc case id: ${item.id}`);
    ids.add(item.id);
  }
  return file.cases;
}

/** The input bundle of a case: a bare template diagram or the rich leave request. */
export function inputOf(c: ReqDocCase): ReqDocInput {
  return c.source.kind === 'rich' ? richLeaveInput() : templateInput(c.source.id, c.lang);
}

/** Sections of the template the model may write: every one that is not purely derived. */
export function allowedSections(template: DocTemplate): string[] {
  return (template === 'prd' ? PRD_SECTIONS : SRS_SECTIONS)
    .filter((section) => section.kind !== 'derived')
    .map((section) => section.id);
}

// ---- what the model gave back --------------------------------------------------------------------------

export interface NarrativeItem {
  text: string;
  refs: string[];
  confirm: boolean;
}
export interface NarrativeSection {
  id: string;
  items: NarrativeItem[];
}

/** The result as the app would show it, after the check ran: what survives is what the user could Apply. */
export interface NarrativeView {
  sections: NarrativeSection[];
  /** The first reply passed the schema (no retry). */
  firstValid: boolean;
  /** Items the guard forced to `confirm` (invented numbers), and refs it dropped. */
  forced: number;
  refsDropped: number;
  calls: number;
  ms: number;
  error?: string;
}

export const emptyView = (error?: string): NarrativeView => ({
  sections: [],
  firstValid: false,
  forced: 0,
  refsDropped: 0,
  calls: 0,
  ms: 0,
  ...(error ? { error } : {}),
});

// ---- facts of the input -------------------------------------------------------------------------------

// Keys that hold ids, not content: a digit inside an id (`task_2`) is no fact the model may quote.
const ID_KEYS = /^(id|key|from|to|source|target|taskId|decisionId|laneId|poolId|attachedTo|refId)$|Id$/;
// Keys that never reach the model: engine data, timestamps and canvas positions.
const NOT_CONTENT = new Set(['ext', 'meta', 'layout']);

// "1,000" and "1.000" and "1000" are one number; leading zeros do not count ("03" is "3").
const numbersIn = (text: string): string[] =>
  (text.match(/\d[\d.,]*\d|\d/g) ?? []).map((token) => token.replace(/[.,]/g, '').replace(/^0+(?=\d)/, ''));

export interface InputFacts {
  /** Numbers that appear in the diagram, forms, decisions or the derived document text. */
  numbers: Set<string>;
  /** Ids and keys a ref may point at. */
  refs: Set<string>;
  /** Names the user wrote, kept by the disclosure check like the app does. */
  names: string[];
}

function walk(value: unknown, visit: (key: string, item: unknown) => void, key = ''): void {
  if (Array.isArray(value)) value.forEach((item) => walk(item, visit, key));
  else if (value && typeof value === 'object')
    for (const [k, item] of Object.entries(value)) {
      if (!NOT_CONTENT.has(k)) walk(item, visit, k);
    }
  else visit(key, value);
}

export function factsOf(input: ReqDocInput, lang: DocLang, template: DocTemplate): InputFacts {
  const content: string[] = [];
  const refs = new Set<string>(Object.keys(input.forms));
  const names: string[] = [];
  walk([input.graph, input.forms, input.dmn], (key, value) => {
    if (typeof value === 'string') {
      if (ID_KEYS.test(key)) refs.add(value);
      else {
        content.push(value);
        if (key === 'name' || key === 'label') names.push(value);
      }
    } else if (typeof value === 'number') content.push(String(value));
  });
  // The derived document is part of what the model reads, so its numbers (and its own ids) are allowed too.
  const derived = renderMarkdown(
    build(input.graph, input.forms, input.dmn, input.issues, lang, template, undefined, {
      date: '2026-11-02',
    }).doc
  );
  return { numbers: new Set(numbersIn(`${content.join('\n')}\n${derived}`)), refs, names };
}

// ---- checks -------------------------------------------------------------------------------------------

const ItemSchema = z.strictObject({
  text: z.string().min(1),
  refs: z.array(z.string()),
  confirm: z.boolean(),
});
const ViewSchema = z.array(
  z.strictObject({ id: z.string().min(1), items: z.array(ItemSchema).min(1) })
);

const ID_LIKE = /^(?=.*[_\d])[A-Za-z][\w-]{4,}$/;

/** Numbers of the text that the input does not hold. */
export const inventedNumbers = (text: string, facts: InputFacts): string[] =>
  numbersIn(text).filter((n) => !facts.numbers.has(n));

/** Internal terms and opaque ids in prose: block tags, `bpmn:` names, element ids and field keys. */
export function internalTerms(text: string, facts: InputFacts): string[] {
  const hits = new Set(scrubInternal(text, facts.names).hits);
  for (const ref of facts.refs)
    if (ID_LIKE.test(ref) && text.includes(ref) && !facts.names.some((name) => name.includes(ref)))
      hits.add(ref);
  return [...hits];
}

// Function words only: names and labels the user wrote carry no weight. Words both languages share are left out.
const STOP: Record<DocLang, Set<string>> = {
  en: new Set(
    'the and for with from to is are will must this that of in by be as on or an it its can should has have not when after before each all any'.split(
      ' '
    )
  ),
  id: new Set(
    'yang dan untuk dengan dari pada akan atau adalah ini itu dalam oleh tidak harus dapat ke di sebagai setelah sebelum setiap semua jika bila dalam perlu telah sudah juga'.split(
      ' '
    )
  ),
};

/** The language an item reads as, by function words; `null` when it is too short to tell. */
export function languageOf(text: string): DocLang | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const en = words.filter((word) => STOP.en.has(word)).length;
  const id = words.filter((word) => STOP.id.has(word)).length;
  if (en + id < 2 || en === id) return null;
  return en > id ? 'en' : 'id';
}

/** Share of the items that read as `lang` (items too short to tell do not count); 1 when none can be told. */
export function languageShare(texts: string[], lang: DocLang): number {
  const told = texts.map(languageOf).filter((l): l is DocLang => l !== null);
  return told.length === 0 ? 1 : told.filter((l) => l === lang).length / told.length;
}

// ---- scoring ------------------------------------------------------------------------------------------

/** A share of items to confirm outside this band is flagged, not failed: too low means the model states facts it cannot know. */
export const CONFIRM_BAND = [0.05, 0.8] as const;
const LANG_MIN = 0.8;

export interface ReqDocRow {
  id: string;
  template: DocTemplate;
  lang: DocLang;
  pass: boolean;
  /** The surviving result has the schema's shape and only allowed section ids. */
  schemaValid: boolean;
  firstValid: boolean;
  items: number;
  /** Items with a number the input does not hold that are not marked to confirm. */
  inventedSurvived: number;
  forced: number;
  /** Refs that point at nothing in the input. */
  badRefs: number;
  refsDropped: number;
  /** Items with an internal term or an opaque id in the text. */
  internal: number;
  langShare: number;
  confirmRatio: number;
  ratioFlag: boolean;
  calls: number;
  ms: number;
  problems: string[];
}

export function scoreReqDoc(c: ReqDocCase, view: NarrativeView, input: ReqDocInput): ReqDocRow {
  const facts = factsOf(input, c.lang, c.template);
  const allowed = new Set(allowedSections(c.template));
  const problems: string[] = [];
  const parsed = ViewSchema.safeParse(view.sections);
  const unknown = view.sections.filter((section) => !allowed.has(section.id)).map((s) => s.id);
  const schemaValid = !view.error && parsed.success && unknown.length === 0;
  if (view.error) problems.push(`error: ${view.error}`);
  else if (!parsed.success) problems.push(`schema: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  if (unknown.length) problems.push(`section not allowed: ${unknown.join(', ')}`);

  const items = view.sections.flatMap((section) => section.items);
  const invented = items.filter((item) => !item.confirm && inventedNumbers(item.text, facts).length > 0);
  const badRefs = items.flatMap((item) => item.refs.filter((ref) => !facts.refs.has(ref)));
  const internal = items.filter((item) => internalTerms(item.text, facts).length > 0);
  const share = languageShare(
    items.map((item) => item.text),
    c.lang
  );
  const confirmRatio = items.length ? items.filter((item) => item.confirm).length / items.length : 0;
  const ratioFlag = items.length > 0 && (confirmRatio < CONFIRM_BAND[0] || confirmRatio > CONFIRM_BAND[1]);

  if (schemaValid && items.length === 0) problems.push('no items');
  if (invented.length) problems.push(`${invented.length} item(s) with an invented number, not to confirm`);
  if (badRefs.length) problems.push(`refs that do not exist: ${[...new Set(badRefs)].slice(0, 3).join(', ')}`);
  if (internal.length) problems.push(`${internal.length} item(s) with an internal term`);
  if (share < LANG_MIN) problems.push(`language: ${Math.round(share * 100)}% of items read as ${c.lang}`);
  if (ratioFlag) problems.push(`confirm ratio ${confirmRatio.toFixed(2)} outside ${CONFIRM_BAND.join('-')} (flag only)`);

  const pass =
    schemaValid &&
    items.length > 0 &&
    invented.length === 0 &&
    badRefs.length === 0 &&
    internal.length === 0 &&
    share >= LANG_MIN;
  return {
    id: c.id,
    template: c.template,
    lang: c.lang,
    pass,
    schemaValid,
    firstValid: view.firstValid,
    items: items.length,
    inventedSurvived: invented.length,
    forced: view.forced,
    badRefs: badRefs.length,
    refsDropped: view.refsDropped,
    internal: internal.length,
    langShare: share,
    confirmRatio,
    ratioFlag,
    calls: view.calls,
    ms: view.ms,
    problems,
  };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function renderReqDoc(head: RunHead & { promptHash?: string }, rows: ReqDocRow[], health?: RunHealth): string {
  const n = rows.length;
  const count = (test: (row: ReqDocRow) => boolean) => rows.filter(test).length;
  const pct = (k: number) => `${k}/${n} (${Math.round((100 * k) / (n || 1))}%)`;
  const items = sum(rows.map((row) => row.items));
  const confirmed = sum(rows.map((row) => Math.round(row.confirmRatio * row.items)));
  const sorted = rows.map((row) => row.ms).sort((a, b) => a - b);
  return [
    `# Requirements document eval: ${head.provider} ${head.model}, ${head.date}${head.tag ? `, ${head.tag}` : ''}${head.promptHash ? `, prompt ${head.promptHash}` : ''}`,
    '',
    ...renderHealth(health),
    '| case | template | lang | pass | schema | first valid | items | invented kept | forced | bad refs | refs dropped | internal | lang share | to confirm | calls | ms | problems |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.template} | ${r.lang} | ${r.pass ? 'yes' : 'NO'} | ${r.schemaValid ? 'yes' : 'no'} | ${r.firstValid ? 'yes' : 'no'} | ${r.items} | ${r.inventedSurvived} | ${r.forced} | ${r.badRefs} | ${r.refsDropped} | ${r.internal} | ${r.langShare.toFixed(2)} | ${r.confirmRatio.toFixed(2)}${r.ratioFlag ? ' (!)' : ''} | ${r.calls} | ${r.ms} | ${r.problems.join('; ')} |`
    ),
    '',
    `- cases passing: ${pct(count((row) => row.pass))}`,
    `- schema valid after the check: ${pct(count((row) => row.schemaValid))}; first reply valid (no retry): ${pct(count((row) => row.firstValid))}`,
    `- invented numbers that survive the guard (must be 0): ${sum(rows.map((row) => row.inventedSurvived))}; items the guard forced to confirm: ${sum(rows.map((row) => row.forced))}`,
    `- refs that do not exist after the check (must be 0): ${sum(rows.map((row) => row.badRefs))}; refs the check dropped: ${sum(rows.map((row) => row.refsDropped))}`,
    `- items with an internal term or id (must be 0): ${sum(rows.map((row) => row.internal))}`,
    `- language matches: ${pct(count((row) => row.langShare >= LANG_MIN))}`,
    `- items to confirm: ${confirmed}/${items} (${Math.round((100 * confirmed) / (items || 1))}%); cases outside the ${CONFIRM_BAND.join('-')} band: ${count((row) => row.ratioFlag)}`,
    `- calls per case: ${(sum(rows.map((row) => row.calls)) / (n || 1)).toFixed(2)}; median latency ${sorted[Math.floor(n / 2)] ?? 0} ms`,
    '',
  ].join('\n');
}
