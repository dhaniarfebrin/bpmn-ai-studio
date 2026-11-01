import type { ZodError } from 'zod';
import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { repairRichGraphJson } from './richGraphRepair';
import { dropOpaque } from './richGraphStrip';
import { isNCName } from './extFormat';

type SchemaIssue = ZodError['issues'][number];

/** The model's answer was not JSON or did not fit the schema. `message` keeps the raw details. */
export class ModelFormatError extends Error {
  issues: SchemaIssue[];
  /** The answer held no JSON object at all: empty, or prose such as a refusal. */
  noJson: boolean;
  constructor(message: string, options?: { cause?: unknown; issues?: SchemaIssue[]; noJson?: boolean }) {
    super(message, { cause: options?.cause });
    this.name = 'ModelFormatError';
    this.issues = options?.issues ?? [];
    this.noJson = options?.noJson ?? false;
  }
}

const TIMER_SHAPE = '{"type":"duration"|"date"|"cycle","value":"PT30M"}';
const MAX_ISSUE_LINES = 5;
const MAX_LISTED_VALUES = 10;

function describeIssue(issue: SchemaIssue): string {
  const path = issue.path
    .map((key) => (typeof key === 'number' ? `[${key}]` : `.${String(key)}`))
    .join('')
    .replace(/^\./, '');
  let expected = issue.message.replace(/^Invalid input: /, '');
  if (issue.code === 'invalid_value') {
    expected =
      issue.values.length <= MAX_LISTED_VALUES
        ? `one of ${issue.values.map((value) => JSON.stringify(value)).join('|')}`
        : 'one of the allowed values from the schema';
  }
  const shape = issue.path.at(-1) === 'timer' ? `; use ${TIMER_SHAPE}` : '';
  return `- ${path}: ${expected}${shape}`;
}

/** Failing paths with the expected type or shape, for the retry hint. Empty when there are none to name. */
export function schemaIssueLines(error: unknown): string[] {
  if (!(error instanceof ModelFormatError)) return [];
  const lines = [...new Set(error.issues.map(describeIssue))];
  if (lines.length <= MAX_ISSUE_LINES) return lines;
  return [...lines.slice(0, MAX_ISSUE_LINES), `- (+${lines.length - MAX_ISSUE_LINES} more)`];
}

// Strip ```json ... ``` fences and find outermost JSON object.
// Shared by llmTransport (production) and selfcheck (no store dependency).
export function extractJson(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

type Bag = Record<string, unknown>;

// Normalize model output shape to the flat schema.
// Handles the natural BPMN nesting (pools[].lanes[].elementRefs) some models emit.
// Idempotent: running on already-flat input produces the same output.
export function preprocessRichGraph(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj: Bag = { ...(raw as Bag) };

  const pools = Array.isArray(obj.pools) ? (obj.pools as Bag[]).map((p) => ({ ...p })) : [];
  const existingLanes = Array.isArray(obj.lanes) ? (obj.lanes as Bag[]).map((l) => ({ ...l })) : [];
  const elements = Array.isArray(obj.elements) ? (obj.elements as Bag[]).map((e) => ({ ...e })) : [];

  // 1. Hoist nested lanes from pools[].lanes → top-level lanes with poolId + order.
  const hoisted: Bag[] = [];
  for (const pool of pools) {
    const nested = Array.isArray(pool.lanes) ? (pool.lanes as Bag[]) : [];
    if (!nested.length) continue;
    nested.forEach((lane, idx) => {
      const hoistedLane: Bag = { ...lane, poolId: pool.id };
      if (typeof hoistedLane.order !== 'number') hoistedLane.order = idx;

      // 2. elementRefs → element.laneId.
      const refs = Array.isArray(lane.elementRefs) ? (lane.elementRefs as unknown[]) : [];
      for (const ref of refs) {
        const target = elements.find((e) => e.id === ref);
        if (target && target.laneId === undefined) target.laneId = lane.id;
      }
      delete hoistedLane.elementRefs;
      hoisted.push(hoistedLane);
    });
    delete pool.lanes;
  }

  // Merge hoisted lanes with any pre-existing flat lanes (dedupe by id).
  const laneById = new Map<string, Bag>();
  for (const l of [...existingLanes, ...hoisted]) {
    if (typeof l.id !== 'string') continue;
    if (!laneById.has(l.id)) laneById.set(l.id, l);
  }
  const lanes = [...laneById.values()];

  // Backfill missing "order" from array index.
  lanes.forEach((lane, idx) => {
    if (typeof lane.order !== 'number') lane.order = idx;
  });

  // 3. Synthesize default pool if lanes exist but no pools.
  if (lanes.length > 0 && pools.length === 0) {
    const processName =
      typeof (obj.process as Bag | undefined)?.name === 'string'
        ? ((obj.process as Bag).name as string)
        : 'Process';
    pools.push({ id: 'pool_default', name: processName });
    for (const lane of lanes) {
      if (lane.poolId === undefined) lane.poolId = 'pool_default';
    }
  }

  // 4. Force process.kind=collaboration when pools exist.
  if (pools.length > 0 && obj.process && typeof obj.process === 'object') {
    const proc = { ...(obj.process as Bag) };
    if (proc.kind !== 'collaboration') proc.kind = 'collaboration';
    obj.process = proc;
  }

  // Write back only if there is content to preserve.
  if (pools.length > 0) obj.pools = pools;
  else delete obj.pools;
  if (lanes.length > 0) obj.lanes = lanes;
  if (elements.length > 0) obj.elements = elements;

  return obj;
}

const ID_RULE = 'must be a valid XML name: letters, digits, "_", "." and "-" only, starting with a letter or "_"';

/**
 * Ids the model chose that cannot be written into XML: element, flow, lane, pool and root-element
 * (message, signal, error, escalation) ids that are not XML names. Ids in `known` (the graph being edited) are exempt, so an older diagram keeps loading.
 */
export function invalidIdIssues(graph: RichGraphType, known?: ReadonlySet<string>): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const lists = {
    elements: graph.elements,
    flows: graph.flows,
    lanes: graph.lanes ?? [],
    pools: graph.pools ?? [],
    messages: graph.messages ?? [],
    signals: graph.signals ?? [],
    errors: graph.errors ?? [],
    escalations: graph.escalations ?? [],
  };
  for (const [key, list] of Object.entries(lists)) {
    list.forEach((item, index) => {
      if (isNCName(item.id) || known?.has(item.id)) return;
      issues.push({ code: 'custom', path: [key, index, 'id'], message: ID_RULE, input: item.id });
    });
  }
  return issues;
}

/**
 * `onRepair` hears the near-misses fixed before validation (see richGraphRepair).
 * `strictIds` is for the model's own output: ids it invents must be XML names (see invalidIdIssues).
 */
export function parseRichGraph(
  text: string,
  onRepair?: (repairs: string[]) => void,
  strictIds?: { known?: ReadonlySet<string> },
): RichGraphType {
  const json = extractJson(text);
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (error) {
    throw new ModelFormatError('Model returned malformed JSON. Please retry or rephrase the prompt.', {
      cause: error,
      noJson: !json.includes('{'),
    });
  }
  // Engine data is never the model's to write: dropped before validation, so it cannot fail the parse.
  const dropped = dropOpaque(raw);
  const { value, repairs: fixed } = repairRichGraphJson(raw);
  const repairs = dropped ? [...fixed, 'dropped engine data (ext, definitions, docAttrs, target) from the model output'] : fixed;
  if (repairs.length > 0) onRepair?.(repairs);
  const result = RichGraph.safeParse(preprocessRichGraph(value));
  if (!result.success) {
    throw new ModelFormatError(result.error.message, {
      cause: result.error,
      issues: result.error.issues,
    });
  }
  const badIds = strictIds ? invalidIdIssues(result.data, strictIds.known) : [];
  if (badIds.length > 0) {
    throw new ModelFormatError(`Invalid ids: ${badIds.map((issue) => String(issue.input)).slice(0, 5).join(', ')}`, {
      issues: badIds,
    });
  }
  return result.data;
}
