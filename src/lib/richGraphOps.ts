import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import { normalizeRichGraph } from './richGraphNormalize';
import { validateGraphSemantics } from './semanticValidate';
import { extractJson } from './richGraphParse';
import type { GraphOp } from './graphDiff';

export interface GraphEditPlan {
  description?: string;
  ops?: GraphOp[];
  needsFullGraph?: boolean;
}

function fail(message: string): never {
  throw new Error(message);
}

export function parseGraphEditPlan(text: string): GraphEditPlan {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(text));
  } catch (error) {
    throw new Error('Model returned malformed edit-plan JSON.', { cause: error });
  }
  if (!raw || typeof raw !== 'object') fail('Edit plan must be an object.');
  const record = raw as Record<string, unknown>;
  if (record.needsFullGraph === true) return { needsFullGraph: true };
  if (!Array.isArray(record.ops)) fail('Edit plan needs an "ops" array.');
  return {
    ...(typeof record.description === 'string' ? { description: record.description } : {}),
    ops: record.ops as GraphOp[],
  };
}

/**
 * Applies a model-proposed op list to a copy of the graph. This is deliberately
 * strict: any unknown op, duplicate id, missing endpoint or semantic error is a
 * hard failure so the caller can fall back to the full-graph edit path.
 */
export function applyGraphEditPlan(current: RichGraphType, plan: GraphEditPlan): RichGraphType {
  if (plan.needsFullGraph) fail('Edit plan requested the full-graph path.');
  if (!plan.ops?.length) fail('Edit plan contains no operations.');

  const next = structuredClone(current);
  const elements = next.elements;
  const flows = next.flows;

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
        if (elements.some((item) => item.id === op.element.id)) {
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
        if (flows.some((item) => item.id === op.flow.id)) {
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
      default:
        fail(`Unsupported operation ${(op as { kind?: string }).kind ?? '?'}.`);
    }
  }

  const elementIds = new Set(elements.map((element) => element.id));
  const participantIds = new Set((next.pools ?? []).map((pool) => pool.id));
  for (const flow of flows) {
    const known = (id: string) => elementIds.has(id) || participantIds.has(id);
    if (!known(flow.from) || !known(flow.to)) {
      fail(`flow ${flow.id} has a dangling endpoint.`);
    }
  }

  if (plan.description?.trim()) next.description = plan.description.trim();
  next.meta.updatedAt = new Date().toISOString();

  let parsed: RichGraphType;
  try {
    parsed = RichGraph.parse(next);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(`Edit plan produced an invalid graph: ${message}`);
  }
  const normalized = normalizeRichGraph(parsed).graph;
  const errors = validateGraphSemantics(normalized).filter((issue) => issue.severity === 'error');
  if (errors.length > 0) {
    fail(`Edit plan produced semantic errors: ${errors.map((issue) => issue.message).join('; ')}`);
  }
  return normalized;
}
