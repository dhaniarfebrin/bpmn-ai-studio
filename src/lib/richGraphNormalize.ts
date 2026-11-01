import type { RichGraph, RichGraphLane } from './richGraphSchema';
import { ARTIFACT_TYPES, isSubprocessType } from './graphSchema';
import { RENDERER_IDS, reservedIds } from './containerIds';
import { addPoolForBlackBoxes } from './richGraphBlackBox';
import { isNCName } from './extFormat';
import { refListOf, rootEntries, type RootListKey } from './rootElements';

export interface NormalizeWarning {
  code: string;
  message: string;
}

/** An element that had to take another id (a later duplicate, or one that yielded to a reserved id). */
export interface IdRename {
  from: string;
  to: string;
}

const ROOT_PREFIX: Record<RootListKey, string> = {
  messages: 'Message',
  signals: 'Signal',
  errors: 'Error',
  escalations: 'Escalation',
};

// A valid XML name made from free text: letters, digits, `_`, `-` and `.`, not starting with a digit.
function xmlNameOf(text: string): string {
  const clean = text.trim().replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '');
  return /^[\p{L}_]/u.test(clean) ? clean : clean === '' ? '' : `_${clean}`;
}

// "order_msg" -> "Order msg": the name of a root the model referenced by id only.
function nameFromRef(ref: string, fallback: string): string {
  const words = ref.replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return words === '' ? fallback : words.charAt(0).toUpperCase() + words.slice(1);
}


function nextFreeId(base: string, used: Set<string>): string {
  let n = 2;
  while (used.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function normalizeRichGraph(g: RichGraph): {
  graph: RichGraph;
  warnings: NormalizeWarning[];
  /** Elements that took another id, in graph order. Whatever is keyed by element id must follow. */
  renames: IdRename[];
} {
  const graph = structuredClone(g);
  const warnings: NormalizeWarning[] = [];

  // 0. One pool and no lanes: the pool gets one unnamed lane, as import does for a pool drawn
  // without lanes. A lone lane-less pool would otherwise render without its collaboration
  // (name lost), and the canvas re-import gives its elements a lane the stored graph lacks.
  // Runs first so elements without a laneId (rule 3) land in the new lane. With several pools
  // and no lanes an element cannot be tied to a pool, so those graphs are left as they are.
  // A black box never gets a lane; the one remaining pool of a lane-less graph does.
  const added = addPoolForBlackBoxes(graph);
  if (added) warnings.push({ code: 'missing-pool', message: added });
  const processPools = (graph.pools ?? []).filter((pool) => !pool.blackBox);
  const soleLanelessPool = processPools.length === 1 && (graph.lanes ?? []).length === 0;
  if (soleLanelessPool) {
    const pool = processPools[0];
    const used = new Set([
      ...graph.elements.map((element) => element.id),
      ...graph.flows.map((flow) => flow.id),
      pool.id,
    ]);
    const base = `Lane_${pool.id}`;
    graph.lanes = [
      { id: used.has(base) ? nextFreeId(base, used) : base, name: '', order: 0, poolId: pool.id },
    ];
  }

  // 1. Lane hierarchy: validate parents, then order siblings densely. Sibling
  // `order` is scoped to one parent; the flattened array keeps parents before
  // their children. With pools, rule 7 applies this per pool.
  const allLanes = graph.lanes ?? [];
  const laneById = new Map(allLanes.map((lane) => [lane.id, lane] as const));
  for (const lane of allLanes) {
    if (lane.parentLaneId === undefined) continue;
    const parent = laneById.get(lane.parentLaneId);
    if (
      parent === undefined ||
      parent.id === lane.id ||
      (lane.poolId !== undefined && parent.poolId !== undefined && parent.poolId !== lane.poolId)
    ) {
      warnings.push({
        code: 'lane-parent',
        message: `lane ${lane.id}: parentLaneId ${lane.parentLaneId} is invalid, removed`,
      });
      delete lane.parentLaneId;
    }
  }

  const orderLaneTree = (input: RichGraphLane[]): RichGraphLane[] => {
    const byParent = new Map<string | undefined, RichGraphLane[]>();
    for (const lane of input) {
      const key = lane.parentLaneId;
      byParent.set(key, [...(byParent.get(key) ?? []), lane]);
    }
    const ordered: RichGraphLane[] = [];
    const visited = new Set<string>();
    const visit = (parentId: string | undefined) => {
      const group = (byParent.get(parentId) ?? []).sort((a, b) =>
        a.order !== b.order ? a.order - b.order : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      );
      group.forEach((lane, index) => {
        if (visited.has(lane.id)) return;
        visited.add(lane.id);
        if (lane.order !== index) {
          warnings.push({
            code: 'lane-order',
            message: `lane ${lane.id}: order ${lane.order} -> ${index}`,
          });
          lane.order = index;
        }
        ordered.push(lane);
        visit(lane.id);
      });
    };
    visit(undefined);
    for (const lane of input) {
      if (visited.has(lane.id)) continue;
      delete lane.parentLaneId;
      lane.order = ordered.length;
      warnings.push({
        code: 'lane-parent-cycle',
        message: `lane ${lane.id}: parent cycle removed`,
      });
      ordered.push(lane);
    }
    return ordered;
  };

  const hasPools = (graph.pools?.length ?? 0) > 0;
  let orderedLanes = allLanes;
  if (!hasPools && allLanes.length > 0) {
    orderedLanes = orderLaneTree(allLanes);
    graph.lanes = orderedLanes;
  }

  // 2 + 3. Orphan and missing lanes point at the lowest-order lane.
  const laneIds = new Set(orderedLanes.map((lane) => lane.id));
  const leadLaneId = orderedLanes[0]?.id;
  for (const element of graph.elements) {
    // Artifacts are not owned by a lane; keep an explicit laneId, never repair.
    if (ARTIFACT_TYPES[element.type]) continue;
    if (element.laneId === undefined) {
      if (leadLaneId !== undefined) {
        element.laneId = leadLaneId;
        warnings.push({
          code: 'missing-lane',
          message: `element ${element.id}: no laneId, assigned ${leadLaneId}`,
        });
      }
      continue;
    }
    if (laneIds.has(element.laneId)) continue;
    if (leadLaneId !== undefined) {
      warnings.push({
        code: 'orphan-lane',
        message: `element ${element.id}: laneId ${element.laneId} missing, assigned ${leadLaneId}`,
      });
      element.laneId = leadLaneId;
    } else {
      warnings.push({
        code: 'orphan-lane',
        message: `element ${element.id}: laneId ${element.laneId} missing, removed`,
      });
      delete element.laneId;
    }
  }

  // 4. Dangling flows: both endpoints must be element ids. A message flow may
  // also start or end at a participant (pool) id.
  const elementIds = new Set(graph.elements.map((element) => element.id));
  const rawPoolIds = new Set((graph.pools ?? []).map((pool) => pool.id));
  const validEndpoint = (id: string, kind: string): boolean =>
    elementIds.has(id) || (kind === 'message' && rawPoolIds.has(id));
  graph.flows = graph.flows.filter((flow) => {
    if (validEndpoint(flow.from, flow.kind) && validEndpoint(flow.to, flow.kind)) return true;
    warnings.push({
      code: 'dangling-flow',
      message: `flow ${flow.id}: endpoint ${validEndpoint(flow.from, flow.kind) ? flow.to : flow.from} is not an element`,
    });
    return false;
  });

  // 5. Duplicate ids: first occurrence keeps its id, later ones get _2, _3, ...
  const used = new Set<string>();
  for (const element of graph.elements) used.add(element.id);
  for (const flow of graph.flows) used.add(flow.id);
  for (const lane of graph.lanes ?? []) used.add(lane.id);
  for (const pool of graph.pools ?? []) used.add(pool.id);
  const claimed = new Set<string>();
  // A process id (an engine's deploy key) or a root element id is never given up for an element or flow.
  const reserved = reservedIds(graph);
  for (const id of reserved) used.add(id);

  const claim = (id: string, label: string, yieldsToReserved = false): string => {
    if (!claimed.has(id) && !(yieldsToReserved && reserved.has(id))) {
      claimed.add(id);
      return id;
    }
    const next = nextFreeId(id, used);
    used.add(next);
    claimed.add(next);
    warnings.push({ code: 'duplicate-id', message: `${label} ${id} renamed to ${next}` });
    return next;
  };

  const elementRenames: IdRename[] = [];
  for (const element of graph.elements) {
    const next = claim(element.id, 'element', true);
    if (next !== element.id) {
      elementRenames.push({ from: element.id, to: next });
      element.id = next;
    }
  }
  for (const flow of graph.flows) flow.id = claim(flow.id, 'flow', true);
  for (const lane of graph.lanes ?? []) lane.id = claim(lane.id, 'lane');
  for (const pool of graph.pools ?? []) pool.id = claim(pool.id, 'pool');

  // Rewrite flow endpoints only when the old element id is no longer in use.
  const retained = new Set(graph.elements.map((element) => element.id));
  const rewrites = new Map<string, string>();
  for (const rename of elementRenames) {
    if (!retained.has(rename.from)) rewrites.set(rename.from, rename.to);
  }
  for (const flow of graph.flows) {
    const from = rewrites.get(flow.from);
    if (from !== undefined) flow.from = from;
    const to = rewrites.get(flow.to);
    if (to !== undefined) flow.to = to;
  }
  for (const element of graph.elements) {
    const host = element.attachedTo === undefined ? undefined : rewrites.get(element.attachedTo);
    if (host !== undefined) element.attachedTo = host;
    const parent = element.subprocessId === undefined ? undefined : rewrites.get(element.subprocessId);
    if (parent !== undefined) element.subprocessId = parent;
  }

  // 6. Pools imply a collaboration.
  if ((graph.pools?.length ?? 0) > 0 && graph.process.kind !== 'collaboration') {
    warnings.push({
      code: 'kind-fix',
      message: `process ${graph.process.id}: kind ${graph.process.kind} -> collaboration`,
    });
    graph.process.kind = 'collaboration';
  }

  // 7. Pool membership and per-pool lane order (pools only).
  const pools = graph.pools ?? [];
  if (pools.length > 0) {
    const lanes = graph.lanes ?? [];
    const poolIds = new Set(pools.map((pool) => pool.id));
    // Loose lanes join the first pool that can hold a process, never a black box.
    const defaultPoolId = (pools.find((pool) => !pool.blackBox) ?? pools[0]).id;

    // A lane named like exactly one process pool belongs to that pool: models often
    // describe each party as a lane and forget the poolId.
    const poolKey = (name: string): string => name.trim().toLowerCase();
    const poolByName = new Map<string, string | null>();
    for (const pool of pools) {
      if (pool.blackBox) continue;
      const key = poolKey(pool.name);
      poolByName.set(key, poolByName.has(key) ? null : pool.id);
    }
    const fallbackLanes = new Set<string>();

    for (const lane of lanes) {
      if (lane.poolId !== undefined && poolIds.has(lane.poolId)) continue;
      const named = poolByName.get(poolKey(lane.name));
      if (named) {
        warnings.push({
          code: 'pool-by-name',
          message: `lane ${lane.id}: poolId ${lane.poolId ?? 'missing'}, assigned ${named} by name`,
        });
        lane.poolId = named;
      } else if (lane.poolId === undefined) {
        lane.poolId = defaultPoolId;
        fallbackLanes.add(lane.id);
        warnings.push({
          code: 'missing-pool',
          message: `lane ${lane.id}: no poolId, assigned ${defaultPoolId}`,
        });
      } else {
        warnings.push({
          code: 'orphan-pool',
          message: `lane ${lane.id}: poolId ${lane.poolId} missing, assigned ${defaultPoolId}`,
        });
        lane.poolId = defaultPoolId;
        fallbackLanes.add(lane.id);
      }
    }

    // The fallback can leave another process pool with nothing in it; tell the user.
    if (fallbackLanes.size > 0) {
      const used = new Set(lanes.map((lane) => lane.poolId));
      for (const pool of pools) {
        if (pool.blackBox || used.has(pool.id)) continue;
        warnings.push({
          code: 'pool-emptied',
          message: `pool ${pool.id}: no lane was assigned to it`,
        });
      }
    }

    // Pool order is the pools array order; each pool's lane tree is flattened
    // parent-first with dense sibling order.
    const lanesByPool = new Map<string, RichGraphLane[]>();
    for (const pool of pools) lanesByPool.set(pool.id, []);
    for (const lane of lanes) lanesByPool.get(lane.poolId as string)!.push(lane);
    const orderedByPool: RichGraphLane[] = [];
    for (const pool of pools) {
      const poolLanes = lanesByPool.get(pool.id)!;
      orderedByPool.push(...orderLaneTree(poolLanes));
    }
    if (orderedByPool.length > 0) {
      graph.lanes = orderedByPool;
    }

    // Flow kinds must match pool boundaries. Unresolvable endpoints stay untouched.
    const lanePool = new Map(lanes.map((lane) => [lane.id, lane.poolId] as const));
    const elementPool = new Map<string, string | undefined>();
    for (const element of graph.elements) {
      elementPool.set(
        element.id,
        element.laneId === undefined ? undefined : lanePool.get(element.laneId),
      );
    }
    const poolOf = (id: string): string | undefined =>
      elementPool.get(id) ?? (poolIds.has(id) ? id : undefined);
    const poolEndpoint = (id: string): boolean => poolIds.has(id);
    for (const flow of graph.flows) {
      const fromPool = poolOf(flow.from);
      const toPool = poolOf(flow.to);
      if (fromPool === undefined || toPool === undefined) continue;
      if (
        flow.kind === 'message' &&
        fromPool === toPool &&
        !poolEndpoint(flow.from) &&
        !poolEndpoint(flow.to)
      ) {
        flow.kind = 'sequence';
        // Both ends landed in one pool only because of the lane fallback: the model meant
        // a message between parties, so this is a loss the user should hear about.
        const viaFallback = [flow.from, flow.to].some((end) => {
          const laneId = graph.elements.find((element) => element.id === end)?.laneId;
          return laneId !== undefined && fallbackLanes.has(laneId);
        });
        warnings.push({
          code: viaFallback ? 'message-demoted' : 'message-same-pool',
          message: `flow ${flow.id}: message within pool ${fromPool} -> sequence`,
        });
      } else if (flow.kind !== 'message' && fromPool !== toPool) {
        flow.kind = 'message';
        warnings.push({
          code: 'sequence-cross-pool',
          message: `flow ${flow.id}: sequence across pools ${fromPool}/${toPool} -> message`,
        });
      }
    }
  }

  // 8. Subprocess containment and boundary event attachments.
  const elementById = new Map(graph.elements.map((element) => [element.id, element] as const));

  // 8a. Unknown subprocess parents: target must be an existing, other subprocess.
  for (const element of graph.elements) {
    const parentId = element.subprocessId;
    if (parentId === undefined) continue;
    const parent = elementById.get(parentId);
    if (parent !== undefined && isSubprocessType(parent.type) && parent.id !== element.id) {
      continue;
    }
    delete element.subprocessId;
    warnings.push({
      code: 'subprocess-unknown',
      message: `element ${element.id}: subprocessId ${parentId} is not a subprocess, removed`,
    });
  }

  // 8b. Cycles: snapshot parents so the result does not depend on visit order.
  const parentOf = new Map<string, string>();
  for (const element of graph.elements) {
    if (element.subprocessId !== undefined) parentOf.set(element.id, element.subprocessId);
  }
  const inCycle = (id: string): boolean => {
    const seen = new Set<string>();
    let current = parentOf.get(id);
    while (current !== undefined) {
      if (current === id) return true;
      if (seen.has(current)) return false;
      seen.add(current);
      current = parentOf.get(current);
    }
    return false;
  };
  for (const element of graph.elements) {
    if (element.subprocessId === undefined || !inCycle(element.id)) continue;
    delete element.subprocessId;
    warnings.push({
      code: 'subprocess-cycle',
      message: `element ${element.id}: subprocessId ${parentOf.get(element.id)} forms a cycle, removed`,
    });
  }

  // 8c. Boundary event hosts: must exist and must not be a boundary event.
  for (const element of graph.elements) {
    const hostId = element.attachedTo;
    if (hostId === undefined) continue;
    const host = elementById.get(hostId);
    if (host !== undefined && host.type !== 'bpmn:BoundaryEvent') continue;
    delete element.attachedTo;
    warnings.push({
      code: 'boundary-unknown-host',
      message: `element ${element.id}: attachedTo ${hostId} is not a valid host, removed`,
    });
  }

  // 8d. Boundary events share the host lane.
  for (const element of graph.elements) {
    if (element.type !== 'bpmn:BoundaryEvent' || element.attachedTo === undefined) continue;
    const host = elementById.get(element.attachedTo)!;
    if (element.laneId === host.laneId) continue;
    const previous = element.laneId;
    if (host.laneId === undefined) delete element.laneId;
    else element.laneId = host.laneId;
    warnings.push({
      code: 'boundary-lane',
      message: `element ${element.id}: laneId ${previous ?? 'none'} -> ${host.laneId ?? 'none'}`,
    });
  }

  // 8e. A boundary event sits on its host edge, never inside a subprocess.
  for (const element of graph.elements) {
    if (element.type !== 'bpmn:BoundaryEvent' || element.subprocessId === undefined) continue;
    const previous = element.subprocessId;
    delete element.subprocessId;
    warnings.push({
      code: 'boundary-in-subprocess',
      message: `element ${element.id}: boundary event inside subprocess ${previous}, subprocessId removed`,
    });
  }

  // 8f. BPMN cannot express a flow that crosses a subprocess boundary; drop it.
  // '' is the process scope; a subprocess id is a nested scope.
  const scopeOf = (elementId: string): string | null => {
    const el = elementById.get(elementId);
    if (!el) return null;
    if (el.type === 'bpmn:BoundaryEvent' && el.attachedTo !== undefined) {
      return elementById.get(el.attachedTo)?.subprocessId ?? '';
    }
    return el.subprocessId ?? '';
  };
  const keptFlows: typeof graph.flows = [];
  for (const flow of graph.flows) {
    const fromScope = scopeOf(flow.from);
    const toScope = scopeOf(flow.to);
    if (fromScope === null || toScope === null || fromScope === toScope) {
      keptFlows.push(flow);
      continue;
    }
    warnings.push({
      code: 'flow-cross-subprocess',
      message: `flow ${flow.id}: crosses subprocess boundary (${fromScope} -> ${toScope}), dropped`,
    });
  }
  graph.flows = keptFlows;

  // 8g. Group membership must resolve to a Group frame with the same name.
  const groupNames = new Set(
    graph.elements
      .filter((element) => element.type === 'bpmn:Group' && element.name.trim() !== '')
      .map((element) => element.name),
  );
  for (const element of graph.elements) {
    if (element.group === undefined || groupNames.has(element.group)) continue;
    warnings.push({
      code: 'group-missing',
      message: `element ${element.id}: group ${element.group} has no matching frame`,
    });
  }

  // 9. Link events pair by name across throw/catch. Report unmatched names only.
  const links = graph.elements.filter((element) => element.eventDefinition === 'link');
  const pairedNames = new Map<string, { throws: boolean; catches: boolean }>();
  for (const element of links) {
    if (element.linkName === undefined) {
      warnings.push({
        code: 'link-unpaired',
        message: `element ${element.id}: link event has no linkName`,
      });
      continue;
    }
    const entry = pairedNames.get(element.linkName) ?? { throws: false, catches: false };
    if (element.type === 'bpmn:IntermediateThrowEvent') entry.throws = true;
    else if (element.type === 'bpmn:IntermediateCatchEvent') entry.catches = true;
    pairedNames.set(element.linkName, entry);
  }
  for (const [name, entry] of pairedNames) {
    if (entry.throws && entry.catches) continue;
    const kind = entry.throws ? 'only throw' : entry.catches ? 'only catch' : 'no throw or catch';
    warnings.push({
      code: 'link-unpaired',
      message: `link ${name}: ${kind} event`,
    });
  }

  // 10. Root references: only an event with a message, signal, error or escalation definition, a
  // send or receive task and a message flow can point to a root, and it must be one of the right kind.
  // A reference to no root at all gets its root, so the link is kept; a root of another kind or an
  // owner that cannot carry one loses the reference.
  const rootKinds = new Map<string, RootListKey>();
  for (const { key, root } of rootEntries(graph)) if (!rootKinds.has(root.id)) rootKinds.set(root.id, key);
  // Ids no root may take. Rule 5 left the ids of elements, flows, lanes, pools, processes and roots unique.
  const rootUsed = new Set<string>([...used, ...RENDERER_IDS, graph.process.id]);
  const created = new Map<string, string>();
  const createRoot = (expected: RootListKey, ref: string, label: string): string | undefined => {
    const key = `${expected}\u0000${ref}`;
    const known = created.get(key);
    if (known !== undefined) return known;
    const wanted = isNCName(ref) && !rootUsed.has(ref) ? ref : undefined;
    const base = `${ROOT_PREFIX[expected]}_${xmlNameOf(ref)}`;
    if (wanted === undefined && xmlNameOf(ref) === '') return undefined;
    const id = wanted ?? (rootUsed.has(base) ? nextFreeId(base, rootUsed) : base);
    rootUsed.add(id);
    graph[expected] = [
      ...(graph[expected] ?? []),
      { id, name: label.trim() || nameFromRef(ref, ROOT_PREFIX[expected]) },
    ];
    rootKinds.set(id, expected);
    created.set(key, id);
    return id;
  };
  const checkRef = (label: string, item: { ref?: string }, expected: RootListKey | undefined, name: string) => {
    if (item.ref === undefined) return;
    const found = rootKinds.get(item.ref);
    if (expected !== undefined && found === undefined) {
      const id = createRoot(expected, item.ref, name);
      if (id !== undefined) {
        warnings.push({
          code: 'ref-created',
          message: `${label}: ref ${item.ref} pointed to no ${expected.slice(0, -1)}, created ${id}`,
        });
        item.ref = id;
        return;
      }
    }
    const problem =
      expected === undefined
        ? 'it cannot point to a root element'
        : found === undefined
          ? `there is no ${expected.slice(0, -1)} with that id`
          : found === expected
            ? undefined
            : `it must be a ${expected.slice(0, -1)}, not a ${found.slice(0, -1)}`;
    if (problem === undefined) return;
    warnings.push({ code: 'ref-invalid', message: `${label}: ref ${item.ref} removed, ${problem}` });
    delete item.ref;
  };
  for (const element of graph.elements) checkRef(`element ${element.id}`, element, refListOf(element), element.name);
  for (const flow of graph.flows)
    checkRef(`flow ${flow.id}`, flow, flow.kind === 'message' ? 'messages' : undefined, flow.label ?? '');

  // 11. A blank description or script is no documentation: the file would not hold it either.
  for (const item of [...graph.elements, ...graph.flows, ...(graph.lanes ?? []), ...(graph.pools ?? []), graph.process]) {
    if (item.description !== undefined && item.description.trim() === '') delete item.description;
  }
  for (const element of graph.elements) if (element.script === '') delete element.script;

  // 12. Fields that only make sense on one kind of element; the defaults are not stored.
  for (const element of graph.elements) {
    const label = `element ${element.id}`;
    if (element.type !== 'bpmn:ScriptTask' && (element.script !== undefined || element.scriptFormat !== undefined)) {
      delete element.script;
      delete element.scriptFormat;
      warnings.push({ code: 'script-misplaced', message: `${label}: script removed, ${element.type} is not a script task` });
    }
    if (element.isInterrupting !== undefined) {
      const parent = element.subprocessId === undefined ? undefined : elementById.get(element.subprocessId);
      const eventSubprocessStart = element.type === 'bpmn:StartEvent' && parent?.triggeredByEvent === true;
      if (element.isInterrupting === false && !eventSubprocessStart) {
        warnings.push({ code: 'interrupting-misplaced', message: `${label}: isInterrupting removed, it is not the start of an event subprocess` });
      } else if (element.isInterrupting === false && (element.eventDefinition === 'error' || element.eventDefinition === 'compensate')) {
        warnings.push({ code: 'interrupting-forced', message: `${label}: an ${element.eventDefinition} start always interrupts, isInterrupting removed` });
      }
      // Absent means interrupting; only a non-interrupting start is stored.
      if (element.isInterrupting !== false || !eventSubprocessStart || element.eventDefinition === 'error' || element.eventDefinition === 'compensate') {
        delete element.isInterrupting;
      }
    }
    if (element.type !== 'bpmn:EventBasedGateway') {
      if (element.instantiate !== undefined || element.eventGatewayType !== undefined) {
        warnings.push({ code: 'gateway-flag-misplaced', message: `${label}: instantiate and eventGatewayType removed, ${element.type} is not an event-based gateway` });
        delete element.instantiate;
        delete element.eventGatewayType;
      }
    } else {
      if (element.instantiate === false) delete element.instantiate;
      if (element.eventGatewayType === 'Exclusive') delete element.eventGatewayType;
      if (element.eventGatewayType === 'Parallel' && !element.instantiate) {
        delete element.eventGatewayType;
        warnings.push({ code: 'gateway-flag-misplaced', message: `${label}: a parallel event-based gateway must instantiate, eventGatewayType removed` });
      }
    }
  }

  return { graph, warnings, renames: elementRenames };
}
