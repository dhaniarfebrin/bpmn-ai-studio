import { isNCName } from './extFormat';
import type { RichGraph } from './richGraphSchema';
import { rootEntries } from './rootElements';

// Ids the renderer writes itself, next to the ones RichGraph owns.
export const RENDERER_IDS = ['Definitions_1', 'Collaboration_1', 'BPMNDiagram_1', 'BPMNPlane_1'];

// What the renderer wrote before container ids were kept: the position of the process in the file.
const POSITIONAL_PROCESS_ID = /^Process_\d+$/;

/**
 * Ids that belong to the file's processes and root elements: the id of each process (the key an
 * engine deploys it under) and the id of every root element RichGraph keeps in `definitions`.
 * No element, flow, lane or pool may take one of them.
 */
export function reservedIds(graph: RichGraph): Set<string> {
  const ids = new Set<string>();
  const add = (id: unknown) => {
    if (typeof id === 'string' && id !== '') ids.add(id);
  };
  add(graph.process.processId);
  for (const pool of graph.pools ?? []) add(pool.processId);
  for (const root of graph.definitions?.roots ?? []) add(root.id);
  for (const { root } of rootEntries(graph)) add(root.id);
  return ids;
}

export type ContainerIds = {
  /** Participant id of each pool, in `graph.pools` order. */
  participants: string[];
  /** Process id of each pool, in order; undefined for a black box. */
  processes: (string | undefined)[];
  /** Id of the process the diagram renders alone: the process of a graph without pool, or the one of a single pool. */
  process: string;
  /** What had to be written under another id than the graph's, one line each. */
  notes: string[];
};

const sanitize = (id: string): string => {
  const clean = id.replace(/[^\p{L}\p{N}._-]/gu, '_');
  return /^[\p{L}_]/u.test(clean) ? clean : clean === '' ? '' : `_${clean}`;
};

/**
 * The ids the renderer writes for participants and processes. A participant keeps its pool id and a
 * process its `processId` (or, for a graph without pool, `process.processId`), so what an engine
 * deploys under is what the file had. An id is written under another name only when it is missing,
 * not a valid XML name, or already used by something else (`notes` says which); a process that has
 * no id yet gets one derived from its participant, never from its position, so it does not move
 * when pools are added, removed or reordered. A graph without any process id keeps `Process_1`.
 */
export function resolveContainerIds(graph: RichGraph): ContainerIds {
  const notes: string[] = [];
  const pools = graph.pools ?? [];
  const used = new Set<string>(RENDERER_IDS);
  for (const item of [...graph.elements, ...graph.flows, ...(graph.lanes ?? [])]) used.add(item.id);
  for (const root of graph.definitions?.roots ?? []) if (typeof root.id === 'string') used.add(root.id);
  for (const { root } of rootEntries(graph)) used.add(root.id);

  const claim = (wanted: string | undefined): string | undefined => {
    if (wanted === undefined || wanted === '' || !isNCName(wanted) || used.has(wanted)) return undefined;
    used.add(wanted);
    return wanted;
  };
  const unique = (base: string): string => {
    let id = base;
    for (let n = 2; used.has(id); n += 1) id = `${base}_${n}`;
    used.add(id);
    return id;
  };
  const why = (wanted: string): string =>
    !isNCName(wanted) ? 'is not a valid XML id' : 'is already used by another element';

  // The first process pool holds the process of a graph that had no pool before.
  const home = pools.findIndex((pool) => !pool.blackBox);
  const wantedProcess = (i: number): string | undefined =>
    pools[i].blackBox ? undefined : (pools[i].processId ?? (i === home ? graph.process.processId : undefined));

  // Valid ids first, so a generated id never takes one that a later pool owns. A process id is
  // what an engine deploys under, so it goes before a participant id that happens to be the same.
  const processes = pools.map((_, i) => claim(wantedProcess(i)));
  let lone = pools.length === 0 ? claim(graph.process.processId) : undefined;
  const participants = pools.map((pool) => claim(pool.id));

  pools.forEach((pool, i) => {
    if (participants[i] === undefined) {
      const id = unique(sanitize(pool.id) || `Participant_${i + 1}`);
      notes.push(
        pool.id === ''
          ? `pool ${i + 1}: has no id, participant written as "${id}"`
          : `pool ${pool.id}: id ${why(pool.id)}, participant written as "${id}"`,
      );
      participants[i] = id;
    }
    const wanted = wantedProcess(i);
    if (processes[i] === undefined && !pools[i].blackBox) {
      const id = unique(`Process_${participants[i]}`);
      if (wanted !== undefined && wanted !== '') {
        notes.push(`pool ${pool.id}: process id "${wanted}" ${why(wanted)}, written as "${id}"`);
      }
      processes[i] = id;
    }
  });
  if (pools.length === 0 && lone === undefined) {
    lone = unique('Process_1');
    const wanted = graph.process.processId;
    if (wanted !== undefined && wanted !== '') notes.push(`process: id "${wanted}" ${why(wanted)}, written as "${lone}"`);
  }

  return {
    participants: participants as string[],
    processes,
    process: lone ?? processes[home] ?? 'Process_1',
    notes,
  };
}

// Same id and name, or the name alone when it is unique on both sides (see `alignContainerIds`).
const nameCount = (pools: { name: string }[]) => {
  const counts = new Map<string, number>();
  for (const pool of pools) counts.set(pool.name, (counts.get(pool.name) ?? 0) + 1);
  return counts;
};

/**
 * Brings a graph imported from the canvas onto the ids of `reference`, the graph the canvas was
 * drawn from. The renderer keeps pool and process ids, so a pool the reference knows by id is
 * left as it is. Only a pool whose id the reference does not have (a canvas drawn before ids were
 * kept, or one the user re-id'ed) is matched by name, and only when that name is unique among
 * the unmatched pools on both sides. A process id of the old positional form (`Process_N`) goes
 * back to the one the reference has; a real id is never replaced by one.
 */
export function alignContainerIds(graph: RichGraph, reference: RichGraph): RichGraph {
  const graphPools = graph.pools ?? [];
  const referencePools = reference.pools ?? [];

  const referenceIds = new Set(referencePools.map((pool) => pool.id));
  const matchedIds = new Set(graphPools.filter((pool) => referenceIds.has(pool.id)).map((pool) => pool.id));
  const loose = graphPools.filter((pool) => !referenceIds.has(pool.id));
  const spare = referencePools.filter((pool) => !matchedIds.has(pool.id));
  const looseNames = nameCount(loose);
  const spareNames = nameCount(spare);
  const spareByName = new Map(spare.map((pool) => [pool.name, pool] as const));

  const elementIds = new Set(graph.elements.map((element) => element.id));
  const usedIds = new Set(graphPools.map((pool) => pool.id));
  const rename = new Map<string, string>();

  for (const pool of loose) {
    const target = spareByName.get(pool.name);
    if (target === undefined) continue;
    // Only rename an unambiguous, unused id; a collision would break the model.
    if (
      looseNames.get(pool.name) !== 1 ||
      spareNames.get(pool.name) !== 1 ||
      usedIds.has(target.id) ||
      elementIds.has(target.id) ||
      elementIds.has(pool.id)
    ) {
      continue;
    }
    rename.set(pool.id, target.id);
    usedIds.add(target.id);
  }

  const remap = (id: string) => rename.get(id) ?? id;
  const referencePool = new Map(referencePools.map((pool) => [pool.id, pool] as const));
  // The old renderer wrote the position as the process id; the reference knows the real one.
  const restoreId = (id: string | undefined, original: string | undefined): string | undefined =>
    original !== undefined && original !== id && (id === undefined || POSITIONAL_PROCESS_ID.test(id)) ? original : id;

  let changed = rename.size > 0;
  const pools = graph.pools?.map((pool) => {
    const id = remap(pool.id);
    const processId = restoreId(pool.processId, referencePool.get(id)?.processId);
    if (id === pool.id && processId === pool.processId) return pool;
    changed = true;
    return { ...pool, id, ...(processId === undefined ? {} : { processId }) };
  });

  let process = graph.process;
  if (graph.process.kind === reference.process.kind) {
    const processId = pools?.length ? graph.process.processId : restoreId(graph.process.processId, reference.process.processId);
    if (graph.process.id !== reference.process.id || processId !== graph.process.processId) {
      changed = true;
      process = { ...graph.process, id: reference.process.id, ...(processId === undefined ? {} : { processId }) };
    }
  }
  if (!changed) return graph;

  return {
    ...graph,
    process,
    pools,
    lanes: graph.lanes?.map((lane) => ({
      ...lane,
      poolId: lane.poolId === undefined ? undefined : remap(lane.poolId),
    })),
    flows: graph.flows.map((flow) => ({ ...flow, from: remap(flow.from), to: remap(flow.to) })),
  };
}
