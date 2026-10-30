import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { createModdle, detectTarget } from './bpmnModdle';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

// Permanent gate: every real Camunda fixture, imported, rendered the way the canvas renders it
// (graphToXml, decorate, layout) and read back, must come back with the same ext on every id.

const fixtures = Object.entries(
  import.meta.glob<string>('./fixtures/camunda/{c7,c8}/*.bpmn', { query: '?raw', import: 'default', eager: true }),
).map(([path, xml]) => [path.replace('./fixtures/camunda/', ''), xml] as const);

// Fixtures the semantic validator refuses (pre-existing, tracked as T12): rendered without it.
const SEMANTIC_ERRORS = new Set(['c8/message-subscription.bpmn', 'c8/properties-provider.bpmn', 'c8/execution-listeners.bpmn']);

type Json = unknown;

// The writer leaves a value equal to its descriptor's default out (`camunda:calledElementBinding="latest"`),
// so such a property is the same data whether the file spells it or not.
function defaultedProps(target: ReturnType<typeof detectTarget>): Map<string, unknown> {
  const types = (createModdle(target) as unknown as {
    registry: { typeMap: Record<string, { properties?: { name: string; default?: unknown }[] }> };
  }).registry.typeMap;
  const defaults = new Map<string, unknown>();
  for (const definition of Object.values(types)) {
    for (const property of definition.properties ?? []) {
      if (property.default !== undefined) defaults.set(property.name.replace(/^bpmn:/, ''), property.default);
    }
  }
  return defaults;
}

// The renderer writes `Participant_N` / `Process_N`; refs in ext to the original ids are compared through this map.
function renderedIds(graph: RichGraph): Map<string, string> {
  const ids = new Map<string, string>();
  (graph.pools ?? []).forEach((pool, i) => {
    ids.set(pool.id, `Participant_${i + 1}`);
    if (pool.processId) ids.set(pool.processId, `Process_${i + 1}`);
  });
  return ids;
}

function rewriteRefs(value: Json, ids: Map<string, string>): Json {
  if (Array.isArray(value)) return value.map((item) => rewriteRefs(item, ids));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, Json>;
  if (typeof record.$ref === 'string') return { $ref: ids.get(record.$ref) ?? record.$ref };
  return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, rewriteRefs(child, ids)]));
}

/** Every ext of a graph by what it belongs to, with refs to renamed containers rewritten. */
function extByOwner(graph: RichGraph): Record<string, Json> {
  const ids = renderedIds(graph);
  const defaults = defaultedProps(graph.target ?? 'none');
  const out: Record<string, Json> = {};
  const add = (owner: string, ext: Json) => {
    if (ext === undefined) return;
    const rewritten = rewriteRefs(ext, ids) as { props?: Record<string, Json> };
    for (const [key, value] of Object.entries(rewritten.props ?? {})) {
      if (defaults.has(key) && defaults.get(key) === value) delete rewritten.props?.[key];
    }
    if (rewritten.props && Object.keys(rewritten.props).length === 0) delete rewritten.props;
    out[owner] = rewritten;
  };
  add('collaboration', graph.collaborationExt);
  // A lane-only process is rendered inside a pool: the process's data is the same wherever it sits.
  const home = (graph.pools ?? []).find((pool) => !pool.blackBox);
  add('process', graph.process.ext);
  (graph.pools ?? []).forEach((pool, i) => {
    add(`pool#${i}`, pool.ext);
    add(pool === home ? 'process' : `pool#${i} process`, pool.processExt);
  });
  for (const lane of graph.lanes ?? []) add(`lane ${lane.id}`, lane.ext);
  for (const element of graph.elements) add(`element ${element.id}`, element.ext);
  for (const flow of graph.flows) add(`flow ${flow.id}`, flow.ext);
  return out;
}

describe('camunda fixtures round trip', () => {
  it('finds the fixtures', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(28);
  });

  it.each(fixtures)('%s keeps its ext per id', async (name, xml) => {
    const target = detectTarget(xml);
    const { graph } = await importBpmnXml(xml, name);
    expect(graph.target).toBe(target);

    let rendered: string;
    if (SEMANTIC_ERRORS.has(name)) {
      const normalized = normalizeRichGraph(graph).graph;
      const decorated = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
      expect(decorated.lossy).toEqual([]);
      rendered = decorated.xml;
    } else {
      rendered = (await buildDiagramXml(graph)).xml;
    }

    // The target's own moddle reads the output without a warning.
    const { warnings } = await createModdle(target).fromXML(rendered);
    expect(warnings).toEqual([]);

    const again = await importBpmnXml(rendered, name);
    expect(again.graph.target).toBe(graph.target);
    expect(again.graph.definitions).toEqual(graph.definitions);
    expect(extByOwner(again.graph)).toEqual(extByOwner(graph));
    // Namespaces and root attributes of the definitions come back as they were.
    expect(again.graph.docAttrs).toEqual(graph.docAttrs);
  });
});
