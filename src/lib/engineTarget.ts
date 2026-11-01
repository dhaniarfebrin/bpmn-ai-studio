import { useAppStore } from '@/store/useAppStore';
import type { ExecutionTarget } from './bpmnModdle';
import { graphTarget } from './graphTarget';
import type { RichGraph } from './richGraphSchema';
import { rootEntries } from './rootElements';

/**
 * Choosing the engine a diagram is written for: what a target is called, the oldest engine
 * version it promises, how it is written into the file (`modeler:executionPlatform`), and which
 * moves between targets are allowed.
 */

/** Oldest engine each target promises to run on; written as `modeler:executionPlatformVersion`. */
export const MIN_ENGINE_VERSION = { c7: '7.20.0', c8: '8.6.0' } as const;

// Values Camunda Modeler writes (see detectTarget).
const PLATFORM = { c7: 'Camunda Platform', c8: 'Camunda Cloud' } as const;

const MODELER_PREFIX = 'modeler';
const MODELER_NAMESPACE = 'http://camunda.org/schema/modeler/1.0';
const PLATFORM_ATTRIBUTE = `${MODELER_PREFIX}:executionPlatform`;
const VERSION_ATTRIBUTE = `${MODELER_PREFIX}:executionPlatformVersion`;

const ENGINE_PREFIX = { c7: 'camunda', c8: 'zeebe' } as const;

type DocAttrs = NonNullable<RichGraph['docAttrs']>;

/**
 * `graph` written for `target`: `target` and the `modeler:executionPlatform` pair in `docAttrs`.
 * Plain BPMN drops all three (what the file said about another platform goes with it). Anything
 * else in `docAttrs` (exporter, other namespaces) stays. A version the file already declares is kept
 * while the platform is the same.
 */
export function withTarget(graph: RichGraph, target: ExecutionTarget): RichGraph {
  const { target: previous, docAttrs, ...rest } = graph;
  const namespaces = { ...docAttrs?.namespaces };
  const attrs = { ...docAttrs?.attrs };
  const sameTarget = (previous ?? 'none') === target;
  const version = sameTarget ? attrs[VERSION_ATTRIBUTE] : undefined;
  delete attrs[PLATFORM_ATTRIBUTE];
  delete attrs[VERSION_ATTRIBUTE];
  if (target === 'none') {
    // The namespace was only declared for these two attributes.
    delete namespaces[MODELER_PREFIX];
  } else {
    namespaces[MODELER_PREFIX] = MODELER_NAMESPACE;
    attrs[PLATFORM_ATTRIBUTE] = PLATFORM[target];
    attrs[VERSION_ATTRIBUTE] = version ?? MIN_ENGINE_VERSION[target];
  }
  const nextDocAttrs: DocAttrs = {};
  if (Object.keys(namespaces).length > 0) nextDocAttrs.namespaces = namespaces;
  if (Object.keys(attrs).length > 0) nextDocAttrs.attrs = attrs;
  return {
    ...rest,
    ...(Object.keys(nextDocAttrs).length > 0 ? { docAttrs: nextDocAttrs } : {}),
    ...(target === 'none' ? {} : { target }),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// True when a moddle-JSON value uses the prefix as an element type, attribute or property name.
function usesPrefix(value: unknown, prefix: string): boolean {
  if (Array.isArray(value)) return value.some((item) => usesPrefix(item, prefix));
  if (!isRecord(value)) return false;
  return Object.entries(value).some(
    ([key, child]) =>
      key.startsWith(`${prefix}:`) ||
      (key === '$type' && typeof child === 'string' && child.startsWith(`${prefix}:`)) ||
      usesPrefix(child, prefix),
  );
}

/**
 * Whether the diagram holds settings of its engine: anything in the `camunda:` or `zeebe:`
 * namespace of its target, anywhere in the graph, on the message, signal, error and escalation
 * roots too. Standard BPMN is not engine data even where an engine uses it (the `ref` of an event,
 * a root and its code, a script body and its language, documentation).
 */
export function hasEngineData(graph: RichGraph): boolean {
  const target = graphTarget(graph);
  if (target === 'none') return false;
  const prefix = ENGINE_PREFIX[target];
  const owners: unknown[] = [
    graph.process.ext,
    graph.collaborationExt,
    graph.definitions?.roots,
    ...rootEntries(graph).map(({ root }) => root.ext),
    ...graph.elements.map((element) => element.ext),
    ...graph.flows.map((flow) => flow.ext),
    ...(graph.lanes ?? []).map((lane) => lane.ext),
    ...(graph.pools ?? []).flatMap((pool) => [pool.ext, pool.processExt]),
  ];
  return owners.some((owner) => owner !== undefined && usesPrefix(owner, prefix));
}

export type TargetSwitchBlock = 'engine-to-engine' | 'has-engine-data';

/**
 * Why a diagram cannot move to `to`, or null when it can.
 * - plain -> Camunda 7 or 8: always allowed.
 * - Camunda 7 <-> Camunda 8: never (nothing converts the settings).
 * - Camunda -> plain: only while the diagram holds no engine settings, else they would be lost.
 *   That includes the decision link of a Business Rule Task (`camunda:decisionRef`,
 *   `zeebe:calledDecision`: the result variable and mapping would not survive the move to the plain
 *   `studio:decisionRef`) and, with `dmnHasEngineData`, the settings of the diagram's decisions.
 *   The caller passes the graph without the placeholders the app filled in itself (those leave
 *   with the target).
 */
export function targetSwitchBlock(
  graph: RichGraph | null,
  to: ExecutionTarget,
  dmnHasEngineData = false,
): TargetSwitchBlock | null {
  const from = graphTarget(graph);
  if (from === to || from === 'none') return null;
  if (to !== 'none') return 'engine-to-engine';
  return (graph && hasEngineData(graph)) || dmnHasEngineData ? 'has-engine-data' : null;
}

/**
 * A new diagram (generated, from an image or from a template) takes the engine picked before it
 * existed. A graph that already names an engine keeps its own.
 */
export function adoptPendingTarget(graph: RichGraph): RichGraph {
  if (graphTarget(graph) !== 'none') return graph;
  const pending = useAppStore.getState().pendingTarget;
  return pending === 'none' ? graph : withTarget(graph, pending);
}
