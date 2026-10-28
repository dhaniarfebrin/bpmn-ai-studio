import { RichGraph } from '../richGraphSchema';
import type {
  RichGraphElement,
  RichGraphFlow,
  RichGraphLane,
  RichGraphPool,
} from '../richGraphSchema';
import type { NodeType } from '../graphSchema';

// Seeded PRNG (mulberry32): the same seed always yields the same sequence.
export interface Rng {
  next(): number;
  int(below: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number): number => Math.floor(next() * below);
  return {
    next,
    int,
    chance: (probability) => next() < probability,
    pick: (items) => items[int(items.length)],
  };
}

export interface RandomGraphOptions {
  maxElements?: number;
  pools?: boolean;
  nestedLanes?: boolean;
  unicode?: boolean;
  emptyNames?: boolean;
}

const ASCII_WORDS = [
  'Review', 'Approve', 'Submit', 'Check', 'Notify', 'Archive', 'Prepare', 'Verify',
  'Assign', 'Escalate', 'Publish', 'Close', 'Draft', 'Sign', 'Pay',
];
// XML-special characters, accents, CJK, RTL, astral-plane emoji, entity look-alikes and
// whitespace (newline, tab, runs of spaces, padding): all must survive a render and re-import.
const UNICODE_WORDS = [
  'Café ☕', '日本語のタスク', 'Zażółć gęślą', 'Ünïcödé', 'Ñandú', 'Проверка',
  '🚀 Launch', 'Tom & Jerry', 'two\nlines', 'tab\there', ' padded ', 'a  b', 'x&amp;y', 'a < b > c', '"quoted"', "it's", 'العربية',
];
const TASK_TYPES: readonly NodeType[] = [
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ManualTask', 'bpmn:SendTask', 'bpmn:ReceiveTask', 'bpmn:BusinessRuleTask',
];
// Event-based gateways need catch events after them and complex gateways need an
// activation condition; neither fits a generic series-parallel block, so they are not generated.
const SPLIT_GATEWAYS: readonly NodeType[] = [
  'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway', 'bpmn:InclusiveGateway',
];
const FIXED_TIME = '2026-01-01T00:00:00.000Z';

/**
 * Schema-valid, semantically valid graph: every process (the whole graph, or one per
 * pool) has one start and one end, every element is reachable, every gateway has
 * in and out degree of at least 1. Pools may have no lanes: a lone lane-less pool holds the
 * whole process (normalize gives it one lane), a lane-less pool among others is a black box
 * with no process, reached only by message flows to or from the pool itself. Not generated:
 * subprocesses, boundary events, artifacts, link/timer events.
 */
export function randomRichGraph(seed: number, opts: RandomGraphOptions = {}): RichGraph {
  const { maxElements = 14, pools: withPools = false, nestedLanes = false } = opts;
  const rng = createRng(seed);
  let counter = 0;
  const nextN = () => (counter += 1);
  // The counter keeps names unique; sometimes it leads, so padded words end with whitespace.
  const word = () => {
    const text = rng.pick(opts.unicode && rng.chance(0.5) ? UNICODE_WORDS : ASCII_WORDS);
    return rng.chance(0.3) ? `${nextN()} ${text}` : `${text} ${nextN()}`;
  };
  const containerName = () => (opts.emptyNames && rng.chance(0.4) ? '' : word());

  const buildLanes = (poolId: string | undefined): RichGraphLane[] => {
    const lanes: RichGraphLane[] = [];
    const topCount = 1 + rng.int(3);
    for (let i = 0; i < topCount; i++) {
      const lane: RichGraphLane = {
        id: `Lane_${nextN()}`,
        name: containerName(),
        order: i,
        ...(poolId ? { poolId } : {}),
      };
      lanes.push(lane);
      if (!nestedLanes || !rng.chance(0.6)) continue;
      const childCount = 1 + rng.int(2);
      for (let j = 0; j < childCount; j++) {
        lanes.push({
          id: `Lane_${nextN()}`,
          name: containerName(),
          order: j,
          ...(poolId ? { poolId } : {}),
          parentLaneId: lane.id,
        });
      }
    }
    return lanes;
  };
  // Elements sit in leaf lanes only: put directly in a parent lane they make bpmn-auto-layout
  // overlap shapes (checked by hand: the signature still round-trips, only the layout is rejected).
  const leafIds = (all: RichGraphLane[]): string[] =>
    all.filter((lane) => !all.some((child) => child.parentLaneId === lane.id)).map((lane) => lane.id);
  const pools: RichGraphPool[] = [];
  let lanes: RichGraphLane[] = [];
  // Lanes per process; null marks a black-box pool (no process).
  const lanesOfProcess: (string[] | null)[] = [];
  if (withPools) {
    const poolCount = 1 + rng.int(3);
    for (let i = 0; i < poolCount; i++) {
      const pool: RichGraphPool = { id: `Pool_${nextN()}`, name: containerName() };
      pools.push(pool);
      // The first pool of a collaboration (when there are several) always has lanes and a process.
      const laneless = rng.chance(0.3) && (poolCount === 1 || i > 0);
      const poolLanes = laneless ? [] : buildLanes(pool.id);
      lanes.push(...poolLanes);
      lanesOfProcess.push(laneless && poolCount > 1 ? null : leafIds(poolLanes));
    }
  } else {
    lanes = nestedLanes || rng.chance(0.75) ? buildLanes(undefined) : [];
    lanesOfProcess.push(leafIds(lanes));
  }
  // Lane array order is not meaningful (normalize sorts by `order`); shuffle to prove it.
  lanes = lanes
    .map((lane) => ({ lane, key: rng.next() }))
    .sort((a, b) => a.key - b.key)
    .map(({ lane }) => lane);

  const elements: RichGraphElement[] = [];
  const flows: RichGraphFlow[] = [];
  const addElement = (type: NodeType, name: string, laneId: string | undefined): string => {
    const id = `${type.slice(5)}_${nextN()}`;
    elements.push({ id, type, name, ...(laneId ? { laneId } : {}) });
    return id;
  };
  const link = (from: string, to: string, extra: Partial<RichGraphFlow> = {}) => {
    flows.push({ id: `Flow_${nextN()}`, from, to, kind: 'sequence', ...extra });
  };

  const perProcess = Math.max(
    4,
    Math.floor(maxElements / lanesOfProcess.filter((laneIds) => laneIds !== null).length),
  );
  const tasksOfProcess: string[][] = [];
  for (const laneIds of lanesOfProcess) {
    if (laneIds === null) {
      tasksOfProcess.push([]);
      continue;
    }
    let last = laneIds.length > 0 ? rng.pick(laneIds) : undefined;
    const lane = () => {
      if (laneIds.length > 0 && rng.chance(0.4)) last = rng.pick(laneIds);
      return last;
    };
    const tasks: string[] = [];
    const task = () => {
      const id = addElement(rng.pick(TASK_TYPES), word(), lane());
      tasks.push(id);
      return id;
    };
    let prev = addElement('bpmn:StartEvent', word(), lane());
    let remaining = perProcess - 2;
    while (remaining > 0) {
      const branchLengths = Array.from({ length: 2 + rng.int(2) }, () => 1 + rng.int(2));
      const cost = 2 + branchLengths.reduce((sum, n) => sum + n, 0);
      if (cost > remaining || !rng.chance(0.35)) {
        const id = task();
        link(prev, id);
        prev = id;
        remaining -= 1;
        continue;
      }
      const type = rng.pick(SPLIT_GATEWAYS);
      const gatewayName = () => (opts.emptyNames && rng.chance(0.5) ? '' : word());
      const split = addElement(type, gatewayName(), lane());
      const join = addElement(type, gatewayName(), lane());
      link(prev, split);
      const decides = type !== 'bpmn:ParallelGateway';
      branchLengths.forEach((length, index) => {
        let from = split;
        for (let step = 0; step < length; step++) {
          const id = task();
          const isDefault = decides && step === 0 && index === branchLengths.length - 1 && rng.chance(0.5);
          if (step > 0) link(from, id);
          else if (isDefault) link(from, id, { default: true });
          else if (decides) link(from, id, { label: word(), condition: `\${x${nextN()} > 0}` });
          else link(from, id);
          from = id;
        }
        link(from, join);
      });
      prev = join;
      remaining -= cost;
    }
    const end = addElement('bpmn:EndEvent', word(), lane());
    link(prev, end);
    tasksOfProcess.push(tasks);
  }

  // Message flows between different pools; an end may be the pool itself, and a black box
  // only has that. Every black box is reached by at least one flow, as a partner pool is.
  if (pools.length >= 2) {
    const seen = new Set<string>();
    const message = (from: number, to: number) => {
      const source = tasksOfProcess[from].length > 0 ? rng.pick(tasksOfProcess[from]) : pools[from].id;
      const target =
        tasksOfProcess[to].length === 0 || rng.chance(0.25) ? pools[to].id : rng.pick(tasksOfProcess[to]);
      if (seen.has(`${source}>${target}`)) return;
      seen.add(`${source}>${target}`);
      link(source, target, { kind: 'message', ...(rng.chance(0.5) ? { label: word() } : {}) });
    };
    lanesOfProcess.forEach((laneIds, index) => {
      if (laneIds !== null) return;
      const other = (index + 1 + rng.int(pools.length - 1)) % pools.length;
      if (rng.chance(0.5)) message(other, index);
      else message(index, other);
    });
    for (let i = rng.int(3); i > 0; i--) {
      const from = rng.int(pools.length);
      message(from, (from + 1 + rng.int(pools.length - 1)) % pools.length);
    }
  }

  return RichGraph.parse({
    version: 1,
    description: `Random graph ${seed}`,
    meta: { createdAt: FIXED_TIME, updatedAt: FIXED_TIME, originalPrompt: `seed ${seed}`, editHistory: [] },
    process: {
      id: 'Process_1',
      name: containerName(),
      kind: pools.length > 0 ? 'collaboration' : 'process',
    },
    ...(pools.length > 0 ? { pools } : {}),
    ...(lanes.length > 0 ? { lanes } : {}),
    elements,
    flows,
  });
}

/**
 * Id-independent description of what the canvas shows: pools in order with their
 * lane trees, elements (type, drawn name, lane name) and flows (endpoint names, kind,
 * label). Expects a normalized graph. Two things import adds are modelled here so the
 * signature of the input equals that of the re-import:
 * - a process that has lanes but no pools is drawn inside one pool named after the
 *   process, and import reads that pool back: it counts as that implicit pool;
 * - a pool that still has no lane after normalize (a black box next to laned pools) comes
 *   back with one synthetic lane named after the pool: it counts as having that lane.
 */
export function graphSignature(graph: RichGraph): string {
  const pools = graph.pools ?? [];
  const lanes = graph.lanes ?? [];
  const quote = (value: string) => JSON.stringify(value);
  const laneTree = (poolId: string | undefined, parentId: string | undefined): string =>
    lanes
      .filter((lane) => lane.poolId === poolId && lane.parentLaneId === parentId)
      .sort((a, b) => a.order - b.order)
      .map((lane) => `${quote(lane.name)}[${laneTree(poolId, lane.id)}]`)
      .join(',');

  const poolLines =
    pools.length > 0
      ? pools.map((pool) => {
          const tree = laneTree(pool.id, undefined);
          return `pool ${quote(pool.name)}: ${tree === '' ? `${quote(pool.name)}[]` : tree}`;
        })
      : lanes.length > 0
        ? [`pool ${quote(graph.process.name)}: ${laneTree(undefined, undefined)}`]
        : [];

  const laneName = new Map(lanes.map((lane) => [lane.id, lane.name] as const));
  const displayName = new Map<string, string>([
    ...pools.map((pool) => [pool.id, pool.name] as const),
    ...graph.elements.map((el) => [el.id, el.label ?? el.name] as const),
  ]);
  const elementLines = graph.elements
    .map((el) => {
      const lane = el.laneId === undefined ? '-' : quote(laneName.get(el.laneId) ?? '?');
      return `element ${el.type} ${quote(el.label ?? el.name)} in ${lane}`;
    })
    .sort();
  const flowLines = graph.flows
    .map(
      (flow) =>
        `flow ${quote(displayName.get(flow.from) ?? '?')} -> ${quote(displayName.get(flow.to) ?? '?')} ${flow.kind} ${quote(flow.label ?? '')}`,
    )
    .sort();
  return [...poolLines, ...elementLines, ...flowLines].join('\n');
}
