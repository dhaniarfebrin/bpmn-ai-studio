import { createModdle, type ExecutionTarget } from './bpmnModdle';
import type { Ext } from './extFormat';
import { placeProcessExt } from './extMerge';
import { rootEntries } from './rootElements';
import type { RichGraph } from './richGraphSchema';

/**
 * A digest of the engine data a graph keeps (`ext` of every element, flow, lane, pool and process,
 * `collaborationExt`, `definitions`, `docAttrs`, `target`): one canonical string per owner, so two
 * graphs can be compared without looking at the data itself. Used to prove that the canvas holds
 * the engine data the stored graph says it does.
 *
 * What does not change the digest: key order, empty containers (`{}`, `[]`), a property the writer
 * leaves out because it equals its default (`camunda:calledElementBinding="latest"`), where a
 * process's data sits (on `process` or on the first process pool), and the process and
 * participant ids (those are container identity, see `containerKey` in graphDiff), and an unused
 * declaration of an engine namespace (`xmlns:camunda`).
 */

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortKeys(record[key])]));
};

const canonicalJson = (value: unknown): string => JSON.stringify(sortKeys(value));

/** Without `undefined`, empty objects and empty arrays; `undefined` when nothing is left. */
function prune(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(prune).filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === 'object' && value !== null) {
    const kept = Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
      const pruned = prune(child);
      return pruned === undefined ? [] : [[key, pruned] as const];
    });
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
  }
  return value;
}

/** Canonical form of one `ext` (or any slot value) that ignores empties and key order. */
export function canonicalExt(value: unknown): string {
  const pruned = prune(value);
  return pruned === undefined ? '' : canonicalJson(pruned);
}

type TypeMap = Record<string, { properties?: { name: string; default?: unknown }[] }>;
const defaultsByTarget = new Map<ExecutionTarget, Map<string, unknown>>();

// The writer leaves a value equal to its descriptor's default out, so such a property is the same
// data whether the file spells it or not. Keyed by local property name, as `ext.props` is.
function defaultedProps(target: ExecutionTarget): Map<string, unknown> {
  let defaults = defaultsByTarget.get(target);
  if (!defaults) {
    defaults = new Map();
    const types = (createModdle(target) as unknown as { registry: { typeMap: TypeMap } }).registry.typeMap;
    for (const definition of Object.values(types)) {
      for (const property of definition.properties ?? []) {
        if (property.default !== undefined) defaults.set(property.name.replace(/^bpmn:/, ''), property.default);
      }
    }
    defaultsByTarget.set(target, defaults);
  }
  return defaults;
}

type Body = { props?: Record<string, unknown>; nested?: Record<string, Body> };

function withoutDefaults(body: Body, defaults: Map<string, unknown>): Body {
  const out: Body = { ...body };
  if (body.props) {
    out.props = Object.fromEntries(
      Object.entries(body.props).filter(([name, value]) => !(defaults.has(name) && defaults.get(name) === value)),
    );
  }
  if (body.nested) {
    out.nested = Object.fromEntries(
      Object.entries(body.nested).map(([key, child]) => [key, withoutDefaults(child, defaults)]),
    );
  }
  return out;
}

let writerNamespaces: Map<string, string> | undefined;

// The writer declares the namespaces of the engine packages when something uses them, so a
// declaration of one that nothing uses (Camunda Modeler writes `xmlns:camunda` into every file) does
// not survive a render and is not engine data. Other namespaces are kept as they are.
function docAttrsWithoutWriterNamespaces(docAttrs: RichGraph['docAttrs']): RichGraph['docAttrs'] {
  if (!docAttrs?.namespaces) return docAttrs;
  writerNamespaces ??= new Map(
    (['c7', 'c8'] as const).flatMap((target) =>
      (createModdle(target) as unknown as { getPackages(): { prefix: string; uri: string }[] })
        .getPackages()
        .map((pkg): [string, string] => [pkg.prefix, pkg.uri]),
    ),
  );
  const own = writerNamespaces;
  const namespaces = Object.fromEntries(
    Object.entries(docAttrs.namespaces).filter(([prefix, uri]) => own.get(prefix) !== uri),
  );
  return { ...docAttrs, namespaces };
}

/**
 * Digest of a graph's engine data: owner -> canonical string, only for owners that hold data.
 * Owners: `element <id>`, `flow <id>`, `lane <id>`, `pool <id>`, `message|signal|error|escalation <id>`,
 * `process <n>` (the n-th process, in pool order), `collaboration`, `definitions`, `docAttrs`, `target`.
 */
export function extDigest(source: RichGraph): Map<string, string> {
  const graph = placeProcessExt(source);
  const defaults = defaultedProps(graph.target ?? 'none');
  const digest = new Map<string, string>();
  const add = (owner: string, value: unknown) => {
    const canonical = canonicalExt(value);
    if (canonical !== '') digest.set(owner, canonical);
  };
  const addExt = (owner: string, ext: Ext | undefined) => add(owner, ext && withoutDefaults(ext, defaults));

  addExt('collaboration', graph.collaborationExt);
  const processPools = (graph.pools ?? []).filter((pool) => !pool.blackBox);
  if (processPools.length > 0) processPools.forEach((pool, i) => addExt(`process ${i + 1}`, pool.processExt));
  else addExt('process 1', graph.process.ext);
  for (const pool of graph.pools ?? []) addExt(`pool ${pool.id}`, pool.ext);
  for (const lane of graph.lanes ?? []) addExt(`lane ${lane.id}`, lane.ext);
  for (const element of graph.elements) addExt(`element ${element.id}`, element.ext);
  for (const flow of graph.flows) addExt(`flow ${flow.id}`, flow.ext);
  for (const { key, root } of rootEntries(graph)) addExt(`${key.slice(0, -1)} ${root.id}`, root.ext);

  // Root elements have no stable order on a canvas that created some of them itself.
  add('definitions', {
    roots: (graph.definitions?.roots ?? []).map(canonicalExt).sort(),
    raw: graph.definitions?.raw,
  });
  add('docAttrs', docAttrsWithoutWriterNamespaces(graph.docAttrs));
  if (graph.target && graph.target !== 'none') digest.set('target', graph.target);
  return digest;
}

const differing = (a: Map<string, string>, b: Map<string, string>): string[] =>
  [...new Set([...a.keys(), ...b.keys()])].filter((owner) => a.get(owner) !== b.get(owner)).sort();

/**
 * Owners whose engine data differs between the graph read back from the canvas and the graph it
 * should show, as `engine data <owner>`. The canvas knows its target only from the XML, which
 * names none when nothing uses its namespace, so a canvas that reads as plain BPMN does not
 * count as a different target.
 */
export function extMismatches(live: RichGraph, expected: RichGraph): string[] {
  const liveDigest = extDigest(live);
  const expectedDigest = extDigest(expected);
  if (!liveDigest.has('target')) expectedDigest.delete('target');
  return differing(liveDigest, expectedDigest).map((owner) => `engine data ${owner}`);
}

/** True when both graphs hold the same engine data, target included. */
export function sameEngineData(a: RichGraph, b: RichGraph): boolean {
  return differing(extDigest(a), extDigest(b)).length === 0;
}
