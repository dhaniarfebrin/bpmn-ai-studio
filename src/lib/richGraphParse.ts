import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';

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

export function parseRichGraph(text: string): RichGraphType {
  const json = extractJson(text);
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (error) {
    throw new Error('Model returned malformed JSON. Please retry or rephrase the prompt.', {
      cause: error,
    });
  }
  const normalized = preprocessRichGraph(raw);
  return RichGraph.parse(normalized);
}
