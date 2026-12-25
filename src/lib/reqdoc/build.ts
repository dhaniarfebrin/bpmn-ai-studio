import { PLACEHOLDER } from '../enginePlaceholders';
import { graphTarget } from '../graphTarget';
import type { RichGraph, RichGraphElement } from '../richGraphSchema';
import { BUILD_EN, BUILD_ID, type BuildTextKey } from './build.text';
import { digestHash, sectionHash, type ReqDocInput, type ReqDocIssues } from './digest';
import { applyNfrValues, applyStepNotes } from './derive/notes';
import { deriveForms } from './derive/forms';
import { deriveGraphSections, type StepRef } from './derive/graph';
import { groupSteps, journeyOrder } from './derive/journey';
import { GRAPH_TEXT, type GraphTextKey } from './derive/graph.text';
import { derivePaths } from './derive/paths';
import { deriveRaci } from './derive/raci';
import { deriveNfr, deriveQuestions, type SourcedItem } from './derive/questions';
import { deriveRules } from './derive/rules';
import { RULES_TEXT } from './derive/rules.text';
import { assignIds, emptyRegistry, type IdRegistry } from './ids';
import type { NfrValues, RaciFills, StepNotes } from './reqdocRecord';
import type {
  DocItem,
  DocLang,
  DocMeta,
  DocModel,
  DocSection,
  DocTable,
  DocTemplate,
  SectionId,
} from './model';
import { placeTables, uniqueText } from './tables';
import { templateSections } from './templates';
import { fill, textTable } from './templates/text';
import type { FormSpec } from '../forms/formSpec';
import type { DmnProjection } from '../dmn/dmnProject';

/**
 * Assembles the requirements document: runs the derivers in a fixed order over one id registry,
 * puts each result into the section of the chosen template, removes what two derivers both say,
 * and stamps every section with the hash of its input. Pure and synchronous; the checks (form,
 * link, DMN, engine lint) are run by the caller and come in as `issues`.
 *
 * The derivers always run in the same order whatever the template, so PRD and SRS share every
 * requirement id and the registry that comes back is the same for both.
 */

export interface BuildOptions {
  /** Document date (`YYYY-MM-DD`). Default: today. */
  date?: string;
  /** User-edited document fields; `title` defaults to the template title with the process name. */
  meta?: Partial<DocMeta>;
  /** Analyst notes per element id; they turn to-confirm lines of the step into facts. */
  notes?: StepNotes;
  /** Analyst targets for the non-functional checklist, keyed by item source key. */
  nfrValues?: NfrValues;
  /** Accountable, Consulted and Informed per task element id, for the RACI matrix. */
  raci?: RaciFills;
}

export interface BuildResult {
  doc: DocModel;
  /** The registry after this build: store it, so the next build keeps every number. */
  registry: IdRegistry;
}

const clean = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** `clean` text of an item without the sentence `drop`. */
const withoutSentence = (text: string, drop: string) =>
  text
    .replace(drop, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** A multi-instance loop with an engine collection of its own: the diagram need not state a cardinality. */
function hasEngineLoopEntry(graph: RichGraph, element: RichGraphElement): boolean {
  const body = element.ext?.nested?.loopCharacteristics;
  if (!body) return false;
  const filled = (value: unknown, placeholder: string) =>
    typeof value === 'string' && value.trim() !== '' && value !== placeholder;
  if (graphTarget(graph) === 'c8') {
    const entry = body.extensions?.find((e) => e.$type === 'zeebe:LoopCharacteristics');
    return filled(entry?.inputCollection, PLACEHOLDER.c8.inputCollection);
  }
  const prop = (name: string) => body.props?.[name] ?? body.attrs?.[name];
  return (
    filled(prop('camunda:collection'), PLACEHOLDER.c7.collection) ||
    filled(prop('loopDataInputRef'), '')
  );
}

/**
 * Business rules without what other sections or the engine data already settle: the single "none
 * modelled" item goes when the section has other content, and a multi-instance loop whose
 * collection lives in the engine data is no longer asked for a cardinality.
 */
export function tidyRules(graph: RichGraph, lang: DocLang, items: DocItem[]): DocItem[] {
  const table = RULES_TEXT[lang];
  const none = table.none;
  const noCardinality = table['loop.noCardinality'];
  const byId = new Map(graph.elements.map((e) => [e.id, e]));
  const kept = items.length > 1 ? items.filter((i) => i.reqId || i.text !== none) : items;
  return kept.map((item) => {
    if (item.status !== 'confirm' || !item.text.includes(noCardinality) || item.refs.length !== 1)
      return item;
    const element = byId.get(item.refs[0]);
    if (!element?.loop || element.loop.type === 'standard' || !hasEngineLoopEntry(graph, element))
      return item;
    return { ...item, text: withoutSentence(item.text, noCardinality), status: 'ok' };
  });
}

const TRACE_KINDS = ['FR', 'BR', 'UI', 'INT', 'EVT', 'EXC'] as const;

/** One row per requirement that points at a step of the diagram: what it traces to, its lane and element id. */
function traceTable(lang: DocLang, lists: DocItem[], steps: StepRef[]): DocTable | undefined {
  const text = textTable(lang);
  const types = GRAPH_TEXT[lang];
  const byId = new Map(steps.map((s) => [s.id, s]));
  const rank = (reqId: string) => TRACE_KINDS.findIndex((k) => reqId.startsWith(`${k}-`));
  const rows: { reqId: string; step: StepRef }[] = [];
  const seen = new Set<string>();
  for (const item of lists) {
    if (!item.reqId || rank(item.reqId) < 0 || seen.has(item.reqId)) continue;
    const step = item.refs.map((ref) => byId.get(ref)).find((s) => s !== undefined);
    if (!step) continue;
    seen.add(item.reqId);
    rows.push({ reqId: item.reqId, step });
  }
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => rank(a.reqId) - rank(b.reqId));
  return {
    after: 0,
    head: [
      text['trace.reqId'],
      text['trace.element'],
      text['trace.type'],
      text['trace.lane'],
      text['trace.elementId'],
    ],
    code: [4],
    rows: rows.map(({ reqId, step }) => {
      const typeKey = `type.${step.type}` as GraphTextKey;
      return {
        cells: [
          reqId,
          clean(step.name) || types['text.unnamed'],
          typeKey in types ? types[typeKey] : step.type,
          step.lane ?? '',
          step.id,
        ],
        status: 'ok',
        refs: [step.id],
      };
    }),
  };
}

export function build(
  graph: RichGraph,
  forms: Readonly<Record<string, FormSpec>>,
  dmn: DmnProjection | null,
  issues: ReqDocIssues,
  lang: DocLang,
  template: DocTemplate,
  registry: IdRegistry = emptyRegistry(),
  options: BuildOptions = {}
): BuildResult {
  const input: ReqDocInput = { graph, forms, dmn, issues };
  const words = (lang === 'en' ? BUILD_EN : BUILD_ID) as Record<BuildTextKey, string>;
  const say = (key: BuildTextKey, vars?: Record<string, string | number>) => fill(words[key], vars);
  const note = (text: string, confirm: boolean, refs: string[] = []): DocItem => ({
    text,
    refs,
    status: confirm ? 'confirm' : 'ok',
    origin: 'derived',
  });

  // Fixed order, one registry: graph, questions, forms, rules, paths, checklist. The questions about
  // the diagram and the engine are numbered before the stale-form questions, so they are listed first.
  const g = deriveGraphSections(graph, lang, registry);
  const formTaskIds = graph.elements
    .filter((e) => e.type === 'bpmn:UserTask' && forms[e.id])
    .map((e) => e.id);
  const asked = deriveQuestions({
    graph,
    lang,
    formIssues: issues.form,
    formTaskIds,
    linkIssues: issues.link,
    dmnIssues: issues.dmn,
    engineIssues: issues.engine,
  });
  // Analyst notes come after the derivers: an answered question leaves the numbered list (its number stays retired).
  const noted = applyStepNotes(
    graph,
    lang,
    options.notes,
    { functional: g.functional, integrations: g.integrations, asked },
    g.registry
  );
  const q = assignIds(
    g.registry,
    'Q',
    noted.asked.map((s) => s.sourceKey)
  );
  const f = deriveForms({ graph, forms, lang, registry: q.registry });
  const r = deriveRules({
    graph,
    dmn,
    dmnUnreadable: issues.dmnUnreadable,
    registry: f.registry,
    lang,
  });
  const p = derivePaths(graph, lang, r.registry);

  const checklist = applyNfrValues(deriveNfr(lang), options.nfrValues, lang);
  const n = assignIds(
    p.registry,
    'NFR',
    checklist.map((s) => s.sourceKey)
  );
  const rc = deriveRaci(lang, g.steps, options.raci, n.registry);
  const withId = (list: SourcedItem[], ids: Map<string, string>): DocItem[] =>
    list.map((s) => ({ ...s.item, reqId: ids.get(s.sourceKey) }));

  const processName =
    clean(graph.process.name) || clean(graph.pools?.[0]?.name) || say('doc.untitled');
  const description = clean(graph.description) || clean(graph.process.description);
  const goal = clean(graph.process.goal);
  const summary = [
    description ? note(description, false) : note(say('summary.empty'), true),
    ...(goal ? [note(say('summary.goal', { goal }), false)] : []),
  ];

  const rules = tidyRules(graph, lang, r.items);
  const { functional, integrations } = noted;
  const interfaces = [...f.screens.items, ...integrations];
  const questions = uniqueText([
    ...withId(noted.asked, q.ids),
    ...f.questions.items,
    ...noted.answered,
  ]);
  const requirements = [
    ...functional,
    ...rules,
    ...f.screens.items,
    ...integrations,
    ...g.events,
  ];

  const tableWords = {
    field: words['table.field'],
    type: words['table.type'],
    required: words['table.required'],
    validation: words['table.validation'],
    showWhen: words['table.showWhen'],
    notes: words['table.notes'],
    rule: words['table.rule'],
    note: words['table.note'],
  };
  // SRS: the journey regroups what the derivers made by step; only the rules that point at no step stay in `rules`.
  const journey =
    template === 'srs'
      ? groupSteps(
          graph,
          lang,
          journeyOrder(graph),
          {
            items: [...functional, ...f.screens.items, ...rules, ...integrations, ...g.events],
            rules,
            acceptance: p.items,
            questions,
            data: f.data.items,
            screens: f.screens.tables,
            ruleTables: r.tables,
          },
          tableWords
        )
      : undefined;

  const content: Record<SectionId, DocItem[]> = {
    info: [],
    summary,
    goals: [note(say('goals.empty'), true)],
    users: g.users,
    scope: [note(say('scope.in', { count: g.flow.length }), false), note(say('scope.out'), true)],
    stories: g.stories,
    flow: g.flow,
    rules: journey
      ? journey.restRules.length > 0
        ? journey.restRules
        : journey.steps.length > 0
          ? [note(say('rules.inJourney'), false)]
          : rules
      : rules,
    integrations,
    acceptance: p.items,
    metrics: [note(say('metrics.empty'), true)],
    questions,
    assumptions: [note(say('assumptions.empty'), true)],
    introduction: [
      note(say('intro.purpose', { name: processName }), false),
      ...summary,
      note(say('intro.definitions'), true),
    ],
    overall: [
      note(say('overall.perspective'), true),
      ...g.users.map((u) => ({ ...u, text: say('overall.userClass', { user: u.text }) })),
      note(say('overall.environment'), true),
      note(say('overall.constraints'), true),
      note(say('overall.assumptions'), true),
    ],
    journey: [],
    interfaces,
    functional,
    data: f.data.items,
    events: g.events,
    nfr: withId(checklist, n.ids),
    traceability: [],
    engine: g.engine,
    diagram: [note(say('diagram.note', { name: processName }), false)],
    raci: rc.items,
  };

  const trace = traceTable(lang, requirements, g.steps);
  const digest = digestHash(input);
  const sections: DocSection[] = templateSections(template).map((t) => {
    if (t.id === 'journey') {
      const steps = journey?.steps ?? [];
      return {
        id: t.id,
        titleKey: t.titleKey,
        kind: t.kind,
        enabled: t.enabled,
        items: steps.length > 0 ? [] : [note(say('empty.section'), false)],
        ...(steps.length > 0 ? { steps } : {}),
        hash: sectionHash(t.kind, [], digest, [], steps),
      };
    }
    const placed = placeTables(uniqueText(content[t.id]), f.screens.tables, r.tables, tableWords);
    const tables =
      t.id === 'traceability' && trace
        ? [trace]
        : t.id === 'raci'
          ? rc.table
            ? [rc.table]
            : []
          : placed.tables;
    return {
      id: t.id,
      titleKey: t.titleKey,
      kind: t.kind,
      enabled: t.enabled,
      items:
        placed.items.length > 0 || tables.length > 0
          ? placed.items
          : [note(say('empty.section'), false)],
      ...(tables.length > 0 ? { tables } : {}),
      hash: sectionHash(t.kind, placed.items, digest, tables),
    };
  });

  const text = textTable(lang);
  const doc: DocModel = {
    template,
    lang,
    meta: {
      title: fill(text[`doc.title.${template}`], { name: processName }),
      version: '0.1',
      date: options.date ?? new Date().toISOString().slice(0, 10),
      author: '',
      client: '',
      status: text['meta.statusDraft'],
      sourceUpdatedAt: graph.meta.updatedAt,
      ...options.meta,
    },
    sections,
  };
  return { doc, registry: rc.registry };
}
