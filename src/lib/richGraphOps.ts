import {
  RichGraph,
  type RichGraph as RichGraphType,
  type RichGraphLane,
  type RichGraphPool,
} from './richGraphSchema';
import { blackBoxBlocker, withProcessPool } from './richGraphBlackBox';
import { normalizeRichGraph } from './richGraphNormalize';
import { validateGraphSemantics } from './semanticValidate';
import { extractJson } from './richGraphParse';
import { dropOpaqueFromOp } from './richGraphStrip';
import { reservedIds } from './containerIds';
import { isNCName } from './extFormat';
import { flat } from './promptText';
import { mergeOpaque } from './extMerge';
import { recordDiagnostic } from './diagnostics';
import type { GraphOp } from './graphDiff';
import type { EditScope } from './editScope';

// Model-facing container ops. GraphOp (graphDiff) stays element/flow only.
export type ContainerOp =
  | { kind: 'create-pool'; pool: RichGraphPool }
  | { kind: 'update-pool'; id: string; patch: { name?: string; blackBox?: boolean } }
  | { kind: 'remove-pool'; id: string }
  | { kind: 'create-lane'; lane: RichGraphLane }
  | {
      kind: 'update-lane';
      id: string;
      patch: { name?: string; order?: number; poolId?: string; parentLaneId?: string };
    }
  | { kind: 'remove-lane'; id: string }
  | { kind: 'update-process'; patch: { name?: string } };

export type EditPlanOp = GraphOp | ContainerOp;

export interface GraphEditPlan {
  description?: string;
  ops?: EditPlanOp[];
  needsFullGraph?: boolean;
  scope?: EditScope;
  // Set only when the request is genuinely ambiguous; the caller asks instead of editing.
  clarify?: { question: string; options: string[] };
  // The request asks for an opinion, review or explanation and names no change: the caller answers, nothing is applied.
  talk?: true;
}

// The reply is not an edit plan: unparseable, the wrong shape, or empty.
export class PlanFormatError extends Error {}

// A well-formed plan the graph cannot take. `issues` holds the messages of the semantic
// errors that blocked it, so a caller can tell new problems from ones the base graph already had.
export class PlanApplyError extends Error {
  kind: 'unsupported' | 'semantic';
  issues: string[];

  constructor(message: string, kind: 'unsupported' | 'semantic', issues: string[] = []) {
    super(message);
    this.kind = kind;
    this.issues = issues;
  }
}

function fail(message: string): never {
  throw new PlanApplyError(message, 'unsupported');
}

function failFormat(message: string, options?: ErrorOptions): never {
  throw new PlanFormatError(message, options);
}

// A malformed scope is dropped: no scope means no freezing.
function parseScope(value: unknown): EditScope | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { elements, containers } = value as Record<string, unknown>;
  if (!Array.isArray(elements) || !elements.every((id) => typeof id === 'string')) return undefined;
  if (typeof containers !== 'boolean') return undefined;
  return { elements, containers };
}

// An id the model invents is written into XML: it must be an XML name.
function checkNewId(kind: string, id: unknown): void {
  if (typeof id !== 'string' || !isNCName(id)) fail(`${kind}: id "${String(id).slice(0, 40)}" is not a valid XML name.`);
}

function checkPatch(kind: string, patch: unknown, allowed: readonly string[]): void {
  if (!patch || typeof patch !== 'object') fail(`${kind}: patch must be an object.`);
  const extra = Object.keys(patch).filter((key) => !allowed.includes(key));
  if (extra.length > 0) fail(`${kind}: cannot change ${extra.join(', ')}.`);
}

const CLARIFY_QUESTION_MAX = 300;
const CLARIFY_OPTION_MAX = 120;

export function parseGraphEditPlan(text: string): GraphEditPlan {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(text));
  } catch (error) {
    failFormat('Model returned malformed edit-plan JSON.', { cause: error });
  }
  if (!raw || typeof raw !== 'object') failFormat('Edit plan must be an object.');
  const record = raw as Record<string, unknown>;
  // null counts as absent: JSON modes often emit null for unused keys.
  if (record.talk === true) {
    if (record.clarify != null || record.needsFullGraph === true || (Array.isArray(record.ops) && record.ops.length > 0)) {
      failFormat('Edit plan "talk" cannot come with ops, clarify or needsFullGraph.');
    }
    return { talk: true };
  }
  if (record.clarify != null) {
    const { question, options } = record.clarify as Record<string, unknown>;
    const choices = Array.isArray(options)
      ? [...new Set(options.map((option) => (typeof option === 'string' ? flat(option) : '')))]
      : [];
    // One line each, and no tag in them: an option comes back as part of the next request.
    const asked = typeof question === 'string' ? flat(question) : '';
    const valid =
      asked !== '' &&
      choices.length >= 2 && choices.length <= 4 && !choices.includes('');
    if (!valid) failFormat('Edit plan "clarify" needs a question and 2-4 distinct options.');
    // The options come back as the next request, so they stay short.
    if (asked.length > CLARIFY_QUESTION_MAX || choices.some((choice) => choice.length > CLARIFY_OPTION_MAX)) {
      failFormat(`Edit plan "clarify" is too long: question up to ${CLARIFY_QUESTION_MAX}, options up to ${CLARIFY_OPTION_MAX} characters.`);
    }
    return { clarify: { question: asked, options: choices } };
  }
  if (record.needsFullGraph === true) {
    const scope = parseScope(record.scope);
    return scope ? { needsFullGraph: true, scope } : { needsFullGraph: true };
  }
  if (!Array.isArray(record.ops)) failFormat('Edit plan needs an "ops" array.');
  return {
    ...(typeof record.description === 'string' ? { description: record.description } : {}),
    // Engine data in an op is dropped: the base graph keeps its own.
    ops: (record.ops as EditPlanOp[]).map(dropOpaqueFromOp),
  };
}

// Siblings share a pool and a parent. The lane takes the requested slot and
// the others keep their relative order, so a taken order shifts, never ties.
function placeLane(lanes: RichGraphLane[], lane: RichGraphLane, order: number): void {
  const siblings = lanes
    .filter((other) => other !== lane && other.poolId === lane.poolId && other.parentLaneId === lane.parentLaneId)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const slot = Number.isInteger(order) ? Math.max(0, Math.min(order, siblings.length)) : siblings.length;
  siblings.splice(slot, 0, lane);
  siblings.forEach((sibling, index) => {
    sibling.order = index;
  });
}

function checkLaneParent(kind: string, lanes: RichGraphLane[], lane: RichGraphLane): void {
  const seen = new Set<string>();
  let id = lane.parentLaneId;
  while (id !== undefined) {
    if (id === lane.id || seen.has(id)) fail(`${kind}: lane ${lane.id} would form a parent cycle`);
    seen.add(id);
    const parentId: string = id;
    id = lanes.find((candidate) => candidate.id === parentId)?.parentLaneId;
  }
}

function descendants(lanes: RichGraphLane[], lane: RichGraphLane): RichGraphLane[] {
  const children = lanes.filter((child) => child.parentLaneId === lane.id);
  return [...children, ...children.flatMap((child) => descendants(lanes, child))];
}

/**
 * Applies a model-proposed op list to a copy of the graph. This is deliberately
 * strict: any unknown op, duplicate id, missing endpoint or semantic error is a
 * hard failure so the caller can fall back to the full-graph edit path.
 */
export function applyGraphEditPlan(
  current: RichGraphType,
  plan: GraphEditPlan,
  // Engine data the plan had to drop while the base graph's data was merged back.
  onLossy?: (lossy: string[]) => void,
): RichGraphType {
  if (plan.needsFullGraph) fail('Edit plan requested the full-graph path.');
  if (!plan.ops?.length) failFormat('Edit plan contains no operations.');

  const next = structuredClone(current);
  const elements = next.elements;
  const flows = next.flows;
  const pools = (next.pools ??= []);
  const lanes = (next.lanes ??= []);
  // Process ids and root element ids (messages, signals...) are ids too; the model never sees them.
  const reserved = reservedIds(current);
  const takenId = (id: string) =>
    reserved.has(id) || [elements, flows, lanes, pools].some((list) => list.some((item) => item.id === id));
  const findPool = (kind: string, id: string) =>
    pools.find((pool) => pool.id === id) ?? fail(`${kind}: missing pool ${id}`);
  const findLane = (kind: string, id: string) =>
    lanes.find((lane) => lane.id === id) ?? fail(`${kind}: missing lane ${id}`);

  for (const op of plan.ops) {
    if (!op || typeof op !== 'object') fail('Invalid operation.');
    switch (op.kind) {
      case 'update-element': {
        const element = elements.find((item) => item.id === op.id);
        if (!element) fail(`update-element: missing element ${op.id}`);
        if (op.patch.id !== undefined && op.patch.id !== op.id) {
          fail('update-element cannot change the id.');
        }
        Object.assign(element, op.patch);
        break;
      }
      case 'create-element': {
        checkNewId(op.kind, op.element.id);
        if (elements.some((item) => item.id === op.element.id) || reserved.has(op.element.id)) {
          fail(`create-element: duplicate element ${op.element.id}`);
        }
        elements.push(structuredClone(op.element));
        break;
      }
      case 'remove-element': {
        const index = elements.findIndex((item) => item.id === op.id);
        if (index < 0) fail(`remove-element: missing element ${op.id}`);
        elements.splice(index, 1);
        break;
      }
      case 'create-flow': {
        checkNewId(op.kind, op.flow.id);
        if (flows.some((item) => item.id === op.flow.id) || reserved.has(op.flow.id)) {
          fail(`create-flow: duplicate flow ${op.flow.id}`);
        }
        flows.push(structuredClone(op.flow));
        break;
      }
      case 'remove-flow': {
        const index = flows.findIndex((item) => item.id === op.id);
        if (index < 0) fail(`remove-flow: missing flow ${op.id}`);
        flows.splice(index, 1);
        break;
      }
      case 'update-flow': {
        const flow = flows.find((item) => item.id === op.id);
        if (!flow) fail(`update-flow: missing flow ${op.id}`);
        if (op.patch.id !== undefined && op.patch.id !== op.id) {
          fail('update-flow cannot change the id.');
        }
        Object.assign(flow, op.patch);
        break;
      }
      case 'create-pool': {
        checkNewId(op.kind, op.pool.id);
        if (takenId(op.pool.id)) fail(`create-pool: duplicate id ${op.pool.id}`);
        pools.push(structuredClone(op.pool));
        next.process.kind = 'collaboration';
        break;
      }
      case 'update-pool': {
        checkPatch(op.kind, op.patch, ['name', 'blackBox']);
        const pool = findPool(op.kind, op.id);
        if (op.patch.blackBox === true && !pool.blackBox) {
          const blocker = blackBoxBlocker(next, pool);
          if (blocker) fail(`${op.kind}: ${blocker}`);
        }
        Object.assign(pool, op.patch);
        break;
      }
      case 'remove-pool': {
        const pool = findPool(op.kind, op.id);
        if (lanes.some((lane) => lane.poolId === pool.id)) {
          fail(`remove-pool: pool ${pool.id} still has lanes`);
        }
        pools.splice(pools.indexOf(pool), 1);
        if (pools.length === 0) next.process.kind = 'process';
        break;
      }
      case 'create-lane': {
        checkNewId(op.kind, op.lane.id);
        if (takenId(op.lane.id)) fail(`create-lane: duplicate id ${op.lane.id}`);
        if (op.lane.poolId !== undefined) findPool(op.kind, op.lane.poolId);
        if (op.lane.parentLaneId !== undefined) findLane(op.kind, op.lane.parentLaneId);
        const lane = structuredClone(op.lane);
        lanes.push(lane);
        placeLane(lanes, lane, lane.order);
        break;
      }
      case 'update-lane': {
        checkPatch(op.kind, op.patch, ['name', 'order', 'poolId', 'parentLaneId']);
        const lane = findLane(op.kind, op.id);
        if (op.patch.poolId !== undefined) findPool(op.kind, op.patch.poolId);
        if (op.patch.parentLaneId !== undefined) findLane(op.kind, op.patch.parentLaneId);
        const { order, ...placement } = op.patch;
        if (order !== undefined && !Number.isInteger(order)) fail(`${op.kind}: order must be an integer`);
        const poolMoved = placement.poolId !== undefined && placement.poolId !== lane.poolId;
        Object.assign(lane, placement);
        checkLaneParent(op.kind, lanes, lane);
        // Child lanes move with their parent.
        if (poolMoved) for (const child of descendants(lanes, lane)) child.poolId = lane.poolId;
        if (order !== undefined || placement.poolId !== undefined || placement.parentLaneId !== undefined) {
          placeLane(lanes, lane, order ?? lane.order);
        }
        break;
      }
      case 'remove-lane': {
        const lane = findLane(op.kind, op.id);
        const user =
          elements.find((element) => element.laneId === lane.id) ??
          lanes.find((child) => child.parentLaneId === lane.id);
        if (user) fail(`remove-lane: lane ${lane.id} is still used by ${user.id}`);
        lanes.splice(lanes.indexOf(lane), 1);
        break;
      }
      case 'update-process': {
        checkPatch(op.kind, op.patch, ['name']);
        Object.assign(next.process, op.patch);
        break;
      }
      default:
        fail(`Unsupported operation ${(op as { kind?: string }).kind ?? '?'}.`);
    }
  }

  // Normalize would put every lane without a pool into the first pool, so a
  // lanes-only graph that gains pools must place each lane explicitly. Black boxes alone are
  // no home for a lane: normalize gives the process its own pool next to them.
  if (!current.pools?.length && pools.some((pool) => !pool.blackBox)) {
    const loose = lanes.find((lane) => lane.poolId === undefined);
    if (loose) fail(`create-pool: lane ${loose.id} needs a poolId once the graph has pools`);
  }

  const elementIds = new Set(elements.map((element) => element.id));
  const participantIds = new Set(pools.map((pool) => pool.id));
  for (const flow of flows) {
    const known = (id: string) => elementIds.has(id) || participantIds.has(id);
    if (!known(flow.from) || !known(flow.to)) {
      fail(`flow ${flow.id} has a dangling endpoint.`);
    }
  }

  // Keep an absent container list absent, so an element-only plan changes nothing else.
  if (pools.length === 0 && current.pools === undefined) delete next.pools;
  if (lanes.length === 0 && current.lanes === undefined) delete next.lanes;

  if (plan.description?.trim()) next.description = plan.description.trim();
  next.meta.updatedAt = new Date().toISOString();

  let parsed: RichGraphType;
  try {
    parsed = RichGraph.parse(next);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(`Edit plan produced an invalid graph: ${message}`);
  }
  // Validate what will render, but return the plan's own result, like the
  // full-edit path: the stored base is unnormalized, so a normalized result
  // would show normalize's repairs as assistant changes.
  const normalized = normalizeRichGraph(parsed).graph;
  const errors = validateGraphSemantics(normalized).filter((issue) => issue.severity === 'error');
  if (errors.length > 0) {
    const issues = errors.map((issue) => issue.message);
    throw new PlanApplyError(`Edit plan produced semantic errors: ${issues.join('; ')}`, 'semantic', issues);
  }
  // Black boxes next to a process with no pool of its own: store that pool, not only render it.
  // The base graph's engine data comes back by id, adapted to a changed type, with the process's own
  // data on the process's pool.
  const { graph, lossy } = mergeOpaque(current, withProcessPool(parsed));
  if (lossy.length > 0) recordDiagnostic('warn', 'Engine data dropped', lossy.slice(0, 5).join('; '));
  onLossy?.(lossy);
  return graph;
}
