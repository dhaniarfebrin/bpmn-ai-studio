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

/** Every ext of a graph by what it belongs to. Ids are kept by the renderer, so refs need no mapping. */
function extByOwner(graph: RichGraph): Record<string, Json> {
  const defaults = defaultedProps(graph.target ?? 'none');
  const out: Record<string, Json> = {};
  const add = (owner: string, ext: Json) => {
    if (ext === undefined) return;
    const rewritten = structuredClone(ext) as { props?: Record<string, Json> };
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

const pick = <T extends object>(item: T, keys: string[]) =>
  Object.fromEntries(keys.filter((key) => (item as Record<string, unknown>)[key] !== undefined).map((key) => [key, (item as Record<string, unknown>)[key]]));

/** The standard fields RichGraph owns (documentation, refs, script, root elements ...) by what they belong to. */
function fieldsByOwner(graph: RichGraph): Record<string, Json> {
  const out: Record<string, Json> = {
    process: pick(graph.process, ['description']),
    messages: graph.messages ?? [],
    signals: graph.signals ?? [],
    errors: graph.errors ?? [],
    escalations: graph.escalations ?? [],
  };
  // Only owners that hold a field: whether an element or flow survives at all is not this gate's question.
  const add = (owner: string, fields: Record<string, Json>) => {
    if (Object.keys(fields).length > 0) out[owner] = fields;
  };
  for (const pool of graph.pools ?? []) add(`pool ${pool.id}`, pick(pool, ['description']));
  for (const lane of graph.lanes ?? []) add(`lane ${lane.id}`, pick(lane, ['description']));
  for (const element of graph.elements) {
    add(`element ${element.id}`, pick(element, [
      'type',
      'eventDefinition',
      'description',
      'ref',
      'script',
      'scriptFormat',
      'isInterrupting',
      'instantiate',
      'eventGatewayType',
    ]));
  }
  for (const flow of graph.flows) add(`flow ${flow.id}`, pick(flow, ['description', 'ref', 'default']));
  return out;
}

type Moddled = { $type: string; id?: string; name?: string; get(name: string): unknown };

// Ids of the processes and participants, and the names that only the process and the data object
// declaration carry (no other RichGraph field holds them), as the file spells them.
async function containers(xml: string, target: ReturnType<typeof detectTarget>) {
  const { rootElement } = (await createModdle(target).fromXML(xml)) as unknown as { rootElement: Moddled };
  const roots = rootElement.get('rootElements') as Moddled[];
  const participants = roots
    .filter((root) => root.$type === 'bpmn:Collaboration')
    .flatMap((collaboration) => collaboration.get('participants') as Moddled[]);
  const processes = roots.filter((root) => root.$type === 'bpmn:Process');
  const dataObjects: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (typeof value !== 'object' || value === null) return;
    const element = value as Moddled;
    if (element.$type === 'bpmn:DataObject' && element.name) dataObjects.push(element.name);
    for (const [key, child] of Object.entries(element)) if (!key.startsWith('$')) walk(child);
  };
  walk(processes);
  walk(participants);
  return {
    participantIds: participants.map((participant) => participant.id).sort(),
    processIds: processes.map((process) => process.id).sort(),
    processNames: processes.map((process) => process.name ?? '').sort(),
    dataObjectNames: dataObjects.sort(),
  };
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
    expect(fieldsByOwner(again.graph)).toEqual(fieldsByOwner(graph));
    // Namespaces and root attributes of the definitions come back as they were.
    expect(again.graph.docAttrs).toEqual(graph.docAttrs);

    // What an engine deploys under, and what the file names, is what the render writes.
    const [before, after] = await Promise.all([containers(xml, target), containers(rendered, target)]);
    expect(after.processIds).toEqual(before.processIds);
    // A lanes-only process has no participant; the renderer draws it inside an implicit one.
    if (before.participantIds.length > 0) expect(after.participantIds).toEqual(before.participantIds);
    else expect(after.participantIds.filter((id) => id !== 'Participant_1')).toEqual([]);
    expect(after.processNames).toEqual(before.processNames);
    expect(after.dataObjectNames).toEqual(before.dataObjectNames);
  });
});
