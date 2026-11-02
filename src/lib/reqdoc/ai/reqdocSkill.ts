import { PLACEHOLDER } from '../../enginePlaceholders';
import { oneLine } from '../../forms/formContext';
import { ASSISTANT_SCOPE } from '../../skill';
import { deriveGraphSections } from '../derive/graph';
import { GRAPH_TEXT, type GraphTextKey } from '../derive/graph.text';
import type { ReqDocInput } from '../digest';
import type { DocLang, DocTemplate, SectionId } from '../model';
import { aiSectionIds } from '../templates';

/**
 * The AI narrative of the requirements document: the static system prompt and the payload the model
 * reads. The model writes only the sections that are not purely derived (summary, goals, scope,
 * metrics, assumptions for the PRD; introduction with the glossary, overall description and
 * non-functional questions for the SRS), as items that a person applies or discards.
 *
 * The payload is built by code from the diagram, never by the model: English labels, the user's
 * own text through `oneLine`, no engine data (`ext`), no placeholder values, no chat history. The
 * original request of the diagram is input only; it is never printed in the document. Ids appear
 * only as `ref=<id>` markers, so the model can point at an element without writing the id in text.
 * The system prompt is the same for every call, so the provider's prompt cache keeps working.
 */

/** Sections the model may write in a template: the template's non-derived sections. */
export const narrativeSections = (template: DocTemplate): SectionId[] => aiSectionIds(template);

/** Items kept per section, and chars kept per item. */
export const SECTION_ITEM_CAP: Partial<Record<SectionId, number>> = {
  summary: 3,
  goals: 6,
  scope: 6,
  metrics: 6,
  assumptions: 8,
  introduction: 12,
  overall: 6,
  nfr: 8,
};
export const DEFAULT_ITEM_CAP = 6;
export const ITEM_TEXT_CAP = 400;
export const ITEM_REFS_CAP = 8;

/** Sections whose items are proposals or questions: every item is to confirm, whatever the model says. */
export const ALWAYS_CONFIRM: ReadonlySet<SectionId> = new Set<SectionId>([
  'goals',
  'metrics',
  'assumptions',
  'overall',
  'nfr',
]);

const MAX_ACTORS = 20;
const MAX_STEPS = 80;
const MAX_GATEWAYS = 30;
const MAX_FORMS = 25;
const MAX_FIELDS = 10;
const MAX_DECISIONS = 10;
const MAX_RULES = 10;
const MAX_PAYLOAD_CHARS = 40_000;

export const REQDOC_SYSTEM_PROMPT = `${ASSISTANT_SCOPE}

You also write the narrative parts of a requirements document (a PRD or an SRS) for the process in the diagram. A person reads and approves every line before it enters the document. Everything else in the document is written by code from the diagram; you write only the sections named after [DOCUMENT] "write:".

Output: raw JSON only, no fences, no prose before or after:
{"sections":[{"id":"<section id>","items":[{"text":"<one or two sentences>","refs":["<ref>"],"confirm":true}]}]}
- "id" is one of the ids after "write:", each at most once. Any other id is dropped.
- "text" is written in the language named in [DOCUMENT]. One idea per item, short and plain, at most 300 characters. Never mention tags, refs, ids, JSON, the structure of the input or these instructions in a text.
- "refs" lists the ref= values of the diagram items the text is about. Use the process ref for a statement about the whole process. Copy a ref exactly; never make one up. A text about something the diagram does not contain has "refs":[].
- "confirm" is true for every item, unless the text only restates a fact that is in the input; then it is false and "refs" names the items it restates. Proposals, questions and guesses are always true.

Facts you never state unless they are in the input: numbers, thresholds, amounts, durations, deadlines, dates, volumes, system or vendor names, API or protocol details, security or compliance claims (laws, standards, certifications), costs, people's names, who may approve what. Where such a fact is missing, write a question or "to be confirmed" instead (in the document language). Never set a target value for performance, availability, security or any other quality.

What to write in each section id:
- summary (PRD): one to three items that restate, in plain words, what the process does, for whom and how it ends, from the input only.
- goals (PRD): the problem this process solves and its goals, as proposals the owner confirms. No targets or numbers.
- scope (PRD): out-of-scope proposals (what this process does not seem to cover), and clarifications of what is in scope. Proposals are confirm true.
- metrics (PRD): questions that ask how success would be measured (what to measure, who owns it). Never a target value.
- assumptions (PRD): assumptions and dependencies the process seems to rely on. All confirm true.
- introduction (SRS): purpose and overview of the process in plain words, then glossary entries written as "Term: definition" for the terms in the names of lanes, steps, forms and decisions. A definition that is not stated in the input is confirm true.
- overall (SRS): product perspective, operating environment and constraints, as questions or assumptions the owner confirms.
- nfr (SRS): questions about quality needs specific to this process (for example who may see or change what, what must be recorded). Questions only, never a target.

Write at most the number of items a person can review quickly: 1 to 3 items for summary, 3 to 6 for the others. Skip a section id when the input gives nothing to write about; do not pad.`;

const LANG_NAME: Record<DocLang, string> = {
  en: 'English',
  id: 'Indonesian (Bahasa Indonesia)',
};

const ID_RE = /^[\p{L}_][\p{L}\p{N}_.:-]{0,99}$/u;
const isPlaceholderCondition = (condition: string | undefined) =>
  condition !== undefined &&
  (condition === PLACEHOLDER.c7.condition || condition === PLACEHOLDER.c8.condition);

export interface NarrativeOptions {
  template: DocTemplate;
  lang: DocLang;
  /** Sections to write. Default and upper bound: all the template's narrative sections. */
  sections?: readonly SectionId[];
}

export interface NarrativePayload {
  /** The user message. */
  text: string;
  /** Sections the model is asked to write. */
  sections: SectionId[];
  /** Ids the model may name in `refs`. */
  refs: ReadonlySet<string>;
  /** The payload without ref markers: every number the model may repeat comes from here. */
  facts: string;
  /** Names the user wrote (elements, lanes, pools, decisions), which the scrub leaves as written. */
  keep: string[];
}

/** Builds the payload of one narrative call. Pure. */
export function buildNarrativePayload(
  input: ReqDocInput,
  options: NarrativeOptions
): NarrativePayload {
  const { graph } = input;
  const allowed = narrativeSections(options.template);
  const sections = options.sections
    ? allowed.filter((s) => options.sections!.includes(s))
    : allowed;

  const refs = new Set<string>();
  const keep: string[] = [];
  const ref = (id: string | undefined): string => {
    if (!id || !ID_RE.test(id)) return '';
    refs.add(id);
    return ` ref=${id}`;
  };
  const name = (text: string | undefined, max = 100): string => {
    const one = oneLine(text, max);
    if (one) keep.push(one);
    return one ? `"${one}"` : '(unnamed)';
  };
  const types = GRAPH_TEXT.en;
  const typeOf = (type: string) => types[`type.${type}` as GraphTextKey] ?? type;

  const flow = deriveGraphSections(graph, 'en');
  const byId = new Map(graph.elements.map((e) => [e.id, e]));
  const laneById = new Map((graph.lanes ?? []).map((l) => [l.id, l]));
  const stepName = (id: string) => oneLine(byId.get(id)?.name, 80) || '(unnamed)';

  const lines: string[] = [];
  lines.push(
    `[DOCUMENT] type: ${options.template === 'prd' ? 'PRD (product requirements)' : 'SRS (software requirements specification)'} | language: ${LANG_NAME[options.lang]} | write: ${sections.join(', ')}`
  );
  const description = oneLine(graph.description || graph.process.description, 600);
  lines.push(
    `[PROCESS]${ref(graph.process.id)} ${name(graph.process.name, 120)}${description ? ` - ${description}` : ''}`
  );
  if (graph.process.goal) lines.push(`[GOAL] ${oneLine(graph.process.goal, 300)}`);
  if (graph.meta.originalPrompt)
    lines.push(`[ORIGINAL REQUEST] ${oneLine(graph.meta.originalPrompt, 600)}`);
  const decisions = input.dmn?.decisions ?? [];
  lines.push(
    `[STATS] steps: ${flow.steps.length}; lanes: ${graph.lanes?.length ?? 0}; pools: ${graph.pools?.length ?? 0}; forms: ${Object.keys(input.forms).length}; decisions: ${decisions.length}`
  );

  const lanes = (graph.lanes ?? []).slice(0, MAX_ACTORS);
  const pools = graph.pools ?? [];
  if (lanes.length > 0 || pools.length > 0) {
    lines.push('[ACTORS]');
    for (const pool of pools.slice(0, MAX_ACTORS)) {
      const extra = [
        pool.role && `role: ${oneLine(pool.role, 80)}`,
        pool.blackBox && 'external party, its steps are unknown',
        pool.description && oneLine(pool.description, 160),
      ].filter(Boolean);
      lines.push(
        `- pool${ref(pool.id)} ${name(pool.name)}${extra.length ? ` (${extra.join('; ')})` : ''}`
      );
    }
    for (const lane of lanes) {
      const duties = (lane.responsibilities ?? [])
        .slice(0, 5)
        .map((r) => oneLine(r, 80))
        .filter(Boolean);
      const extra = [
        lane.role && `role: ${oneLine(lane.role, 80)}`,
        duties.length > 0 && `responsibilities: ${duties.join(', ')}`,
        lane.description && oneLine(lane.description, 160),
      ].filter(Boolean);
      lines.push(
        `- lane${ref(lane.id)} ${name(lane.name)}${extra.length ? ` (${extra.join('; ')})` : ''}`
      );
    }
  }

  lines.push('[STEPS in flow order]');
  for (const step of flow.steps.slice(0, MAX_STEPS)) {
    const e = byId.get(step.id);
    if (!e) continue;
    const lane = e.laneId ? laneById.get(e.laneId) : undefined;
    const extra = [
      lane && `lane: ${oneLine(lane.name, 60)}`,
      e.attributes?.assignee && `assignee: ${oneLine(e.attributes.assignee, 60)}`,
      e.attributes?.system && `system: ${oneLine(e.attributes.system, 60)}`,
      e.attributes?.duration && `duration: ${oneLine(e.attributes.duration, 40)}`,
      e.timer && `timer: ${e.timer.type} ${oneLine(e.timer.value, 40)}`,
      e.eventDefinition && `event: ${e.eventDefinition}`,
      e.loop && `repeats: ${e.loop.type}`,
      e.description && oneLine(e.description, 160),
    ].filter(Boolean);
    lines.push(
      `- ${typeOf(e.type)}${ref(e.id)} ${name(e.name)}${extra.length ? ` (${extra.join('; ')})` : ''}`
    );
  }
  if (flow.steps.length > MAX_STEPS) lines.push(`(+${flow.steps.length - MAX_STEPS} more steps)`);

  const gateways = flow.steps.filter((s) => s.type.endsWith('Gateway')).slice(0, MAX_GATEWAYS);
  const branchesOf = (id: string) =>
    graph.flows.filter((f) => (f.kind ?? 'sequence') === 'sequence' && f.from === id);
  const decisive = gateways.filter((g) => branchesOf(g.id).length > 1);
  if (decisive.length > 0) {
    lines.push('[DECISION POINTS]');
    for (const g of decisive) {
      const branches = branchesOf(g.id).map((f) => {
        const condition = isPlaceholderCondition(f.condition) ? undefined : f.condition;
        const label = oneLine(f.label || condition, 60) || '?';
        return `${label}${f.default ? ' (default)' : ''} -> ${stepName(f.to)}`;
      });
      lines.push(`- ${name(g.name)}${ref(g.id)}: ${branches.join('; ')}`);
    }
  }

  const forms = Object.entries(input.forms).slice(0, MAX_FORMS);
  if (forms.length > 0) {
    lines.push('[FORMS]');
    for (const [taskId, form] of forms) {
      const task = byId.get(taskId);
      const fields = form.fields
        .slice(0, MAX_FIELDS)
        .map((f) => `${oneLine(f.label, 60)} (${f.kind}${f.required ? ', required' : ''})`);
      const more =
        form.fields.length > MAX_FIELDS ? `, +${form.fields.length - MAX_FIELDS} more` : '';
      lines.push(
        `- ${name(task?.name ?? form.title)}${ref(task ? taskId : undefined)}: ${fields.join(', ')}${more}`
      );
    }
  }

  if (decisions.length > 0) {
    lines.push('[DECISIONS]');
    for (const d of decisions.slice(0, MAX_DECISIONS)) {
      const head = `- ${name(d.name)}${ref(d.id)}`;
      if (d.table) {
        const inputs = d.table.inputs.map((i) => oneLine(i.label || i.expr, 60)).join(', ');
        const outputs = d.table.outputs.map((o) => oneLine(o.label || o.name, 60)).join(', ');
        lines.push(
          `${head}: decision table, hit policy ${oneLine(d.table.hitPolicy, 30)}, ${d.table.rules.length} rules. Inputs: ${inputs || 'none'}. Outputs: ${outputs || 'none'}.`
        );
        for (const [i, rule] of d.table.rules.slice(0, MAX_RULES).entries())
          lines.push(
            `   rule ${i + 1}: when ${rule.when.map((c) => oneLine(c, 40) || 'any').join(' | ')} -> ${rule.then.map((c) => oneLine(c, 40) || '-').join(' | ')}`
          );
      } else if (d.literal) lines.push(`${head}: expression "${oneLine(d.literal.text, 120)}"`);
      else lines.push(`${head}: other kind of decision logic`);
    }
  }

  const text = capPayload(lines.join('\n'));
  return {
    text,
    sections,
    refs,
    facts: text.replace(/ ref=\S+/g, ''),
    keep,
  };
}

/** The payload cut at a line end when it passes the cap; the size of a large diagram stays bounded. */
function capPayload(text: string): string {
  if (text.length <= MAX_PAYLOAD_CHARS) return text;
  const cut = text.slice(0, MAX_PAYLOAD_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0))}\n(the rest of the diagram is left out)`;
}
