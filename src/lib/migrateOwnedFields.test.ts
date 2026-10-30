import { describe, expect, it } from 'vitest';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { fillPlaceholders } from './enginePlaceholders';
import { migrateOwnedFields } from './migrateOwnedFields';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';
import v040 from './fixtures/storage/v0.4.0-graphs.json';

// Graphs as v0.4.0 stored them: the camunda fixtures and a file that holds every standard field,
// each imported by the v0.4.0 importer (see fixtures/storage/README.md). In them the message, signal,
// error and escalation roots sit in `definitions.roots`, and the references, documentation, script,
// default flow and the other flags that are first-class now sit in `ext`.

const stored = v040 as unknown as Record<string, unknown>;
const sources = {
  ...import.meta.glob<string>('./fixtures/camunda/{c7,c8}/*.bpmn', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('./fixtures/storage/v0.4.0-standard-fields-{c7,c8}.bpmn', { query: '?raw', import: 'default', eager: true }),
};
const xmlOf = (name: string): string => {
  const [target, file] = name.split('/');
  const path = file === 'standard-fields.bpmn' ? `./fixtures/storage/v0.4.0-standard-fields-${target}.bpmn` : `./fixtures/camunda/${name}`;
  return sources[path];
};
const old = (name: string) => RichGraph.parse(stored[name]);
const names = Object.keys(stored);
// v0.4.0 skipped the ad hoc subprocesses of this file, so it has fewer elements than an import now.
const IMPORTS_MORE_NOW = new Set(['c8/properties-provider.bpmn']);

const withoutMeta = (graph: RichGraph) => ({ ...graph, meta: undefined });
const render = async (graph: RichGraph) => {
  const normalized = normalizeRichGraph(graph).graph;
  const decorated = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
  return decorated.xml;
};
const el = (graph: RichGraph, id: string) => graph.elements.find((item) => item.id === id)!;
const flow = (graph: RichGraph, id: string) => graph.flows.find((item) => item.id === id)!;

describe('the stored v0.4.0 graphs', () => {
  it('are the real shape: roots in definitions, references in ext', () => {
    expect(names.length).toBe(30);
    const rich = old('c7/standard-fields.bpmn');
    expect(rich.messages).toBeUndefined();
    expect(rich.definitions?.roots?.map((root) => root.$type)).toContain('bpmn:Message');
    expect(el(rich, 'S').ref).toBeUndefined();
    expect(el(rich, 'S').ext?.nested?.['eventDefinitions[0]']?.props?.messageRef).toEqual({ $ref: 'Message_1' });
    expect(el(rich, 'T_user').ext?.props?.default).toEqual({ $ref: 'F_default' });
  });
});

describe.each(names)('%s', (name) => {
  it.skipIf(IMPORTS_MORE_NOW.has(name))('is migrated to what today\'s importer makes of the same file', async () => {
    const migrated = migrateOwnedFields(old(name));
    const { graph } = await importBpmnXml(xmlOf(name), name.split('/')[1]);
    expect(withoutMeta(migrated)).toEqual(withoutMeta(RichGraph.parse(graph)));
  });

  it('is idempotent and leaves the input alone', () => {
    const input = old(name);
    const before = JSON.stringify(input);
    const once = migrateOwnedFields(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(migrateOwnedFields(once)).toBe(once);
  });

  it('renders to the same file as before the migration, with no root twice', async () => {
    const input = old(name);
    const migrated = migrateOwnedFields(input);
    const [before, after] = await Promise.all([render(input), render(migrated)]);
    const target = (input.target ?? 'none') as string;
    const again = await Promise.all([before, after].map((xml) => importBpmnXml(xml, 'again.bpmn')));
    expect(again[1].graph.target).toBe(target === 'none' ? undefined : target);
    expect(withoutMeta(RichGraph.parse(again[1].graph))).toEqual(withoutMeta(RichGraph.parse(again[0].graph)));
    const ids = (xml: string) => [...xml.matchAll(/<bpmn:(?:message|signal|error|escalation) id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids(after).sort()).toEqual(ids(before).sort());
    expect(new Set(ids(after)).size).toBe(ids(after).length);
  });
});

describe('what moves', () => {
  const migrated = migrateOwnedFields(old('c7/standard-fields.bpmn'));

  it('roots leave definitions and keep their data', () => {
    expect(migrated.messages).toEqual([
      { id: 'Message_1', name: 'Request' },
      {
        id: 'Message_2',
        name: 'Payment',
        ext: { extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', name: 'a', value: 'b' }] }] },
      },
    ]);
    expect(migrated.signals).toEqual([{ id: 'Signal_1', name: 'Cancelled' }]);
    expect(migrated.errors).toEqual([{ id: 'Error_1', name: 'Rejected', code: 'REJ' }]);
    expect(migrated.escalations).toEqual([{ id: 'Escalation_1', name: 'Late', code: 'LATE' }]);
    expect(migrated.definitions).toBeUndefined();
  });

  it('references of events, tasks and message flows become ref', () => {
    expect(el(migrated, 'S')).toMatchObject({ ref: 'Message_1' });
    expect(el(migrated, 'B_error').ref).toBe('Error_1');
    expect(el(migrated, 'End_late').ref).toBe('Escalation_1');
    expect(el(migrated, 'ESP_start').ref).toBe('Signal_1');
    expect(el(migrated, 'T_send').ref).toBe('Message_1');
    expect(el(migrated, 'T_recv').ref).toBe('Message_1');
    expect(flow(migrated, 'MF_1').ref).toBe('Message_1');
    expect(el(migrated, 'S').ext).toBeUndefined();
    expect(el(migrated, 'T_send').ext).toBeUndefined();
  });

  it('documentation becomes description everywhere it is one plain text', () => {
    expect(migrated.process.description).toBe('First process doc');
    expect(migrated.pools?.find((pool) => pool.id === 'Pa')?.description).toBe('Pool doc');
    expect(migrated.pools?.find((pool) => pool.id === 'Pc')?.description).toBe('Black box doc');
    expect(migrated.lanes?.find((lane) => lane.id === 'L_1')?.description).toBe('Lane doc');
    expect(el(migrated, 'S').description).toBe('Start doc');
    expect(el(migrated, 'Note_1').description).toBe('Note doc');
    expect(flow(migrated, 'F_1').description).toBe('Flow doc');
    expect(flow(migrated, 'As_1').description).toBe('Association doc');
    expect(flow(migrated, 'MF_1').description).toBe('Message flow doc');
    // The first process's documentation left its pool; the pool has no ext any more.
    expect(migrated.pools?.find((pool) => pool.id === 'Pa')?.processExt?.props).toEqual({ isExecutable: true });
  });

  it('keeps a documentation that is not one plain text, and the one of a later process, in ext', () => {
    expect(el(migrated, 'T_recv').description).toBeUndefined();
    expect(el(migrated, 'T_recv').ext?.props?.documentation).toHaveLength(2);
    expect(el(migrated, 'T_html').description).toBeUndefined();
    expect(el(migrated, 'T_html').ext?.props?.documentation).toHaveLength(1);
    expect(migrated.pools?.find((pool) => pool.id === 'Pb')?.processExt?.props?.documentation).toEqual([
      { $type: 'bpmn:Documentation', text: 'Second process doc' },
    ]);
  });

  it('script, flags and the default flow of an activity become fields', () => {
    expect(el(migrated, 'T_script')).toMatchObject({ script: 'var total = 1 + 2;', scriptFormat: 'javascript' });
    expect(el(migrated, 'T_script').ext).toBeUndefined();
    expect(el(migrated, 'ESP_start').isInterrupting).toBe(false);
    expect(el(migrated, 'EBG')).toMatchObject({ instantiate: true, eventGatewayType: 'Parallel' });
    expect(el(migrated, 'EBG').ext).toBeUndefined();
    for (const id of ['F_default', 'F_ca_default', 'F_sp_default']) expect(flow(migrated, id).default).toBe(true);
    expect(el(migrated, 'T_user').ext).toBeUndefined();
    expect(el(migrated, 'CA').ext).toBeUndefined();
  });

  it('returns the same graph when there is nothing to move', () => {
    const plain = old('c8/simple.bpmn');
    expect(migrateOwnedFields(plain)).toBe(plain);
  });
});

describe('what stays', () => {
  const base = () => structuredClone(old('c7/standard-fields.bpmn'));

  it('a reference to a root that is not there', () => {
    const graph = base();
    graph.definitions = { roots: graph.definitions!.roots!.filter((root) => root.id !== 'Message_1') };
    const migrated = migrateOwnedFields(graph);
    expect(el(migrated, 'S').ref).toBeUndefined();
    expect(el(migrated, 'S').ext?.nested?.['eventDefinitions[0]']?.props?.messageRef).toEqual({ $ref: 'Message_1' });
    expect(el(migrated, 'T_recv').ext?.props?.messageRef).toEqual({ $ref: 'Message_1' });
  });

  it('a reference to a root of another kind', () => {
    const graph = base();
    el(graph, 'S').ext = { nested: { 'eventDefinitions[0]': { props: { messageRef: { $ref: 'Signal_1' } } } } };
    expect(el(migrateOwnedFields(graph), 'S').ref).toBeUndefined();
  });

  it('a default flow that is no outgoing flow of its activity, or that a flagged flow already takes', () => {
    const graph = base();
    el(graph, 'CA').ext = { props: { default: { $ref: 'F_default' } } };
    flow(graph, 'F_sp_other').default = true;
    const migrated = migrateOwnedFields(graph);
    expect(flow(migrated, 'F_default').default).toBe(true);
    expect(el(migrated, 'CA').ext?.props?.default).toEqual({ $ref: 'F_default' });
    expect(el(migrated, 'SP').ext?.props?.default).toEqual({ $ref: 'F_sp_default' });
    expect(flow(migrated, 'F_sp_default').default).toBeUndefined();
  });

  it('isInterrupting outside an event subprocess, and a parallel event gateway that does not instantiate', () => {
    const graph = base();
    el(graph, 'S').ext = { props: { isInterrupting: false } };
    delete el(graph, 'EBG').ext!.props!.instantiate;
    const migrated = migrateOwnedFields(graph);
    expect(el(migrated, 'S').isInterrupting).toBeUndefined();
    expect(el(migrated, 'S').ext?.props?.isInterrupting).toBe(false);
    expect(el(migrated, 'EBG').eventGatewayType).toBeUndefined();
    expect(el(migrated, 'EBG').ext?.props?.eventGatewayType).toBe('Parallel');
  });

  it('a description the graph already has', () => {
    const graph = base();
    el(graph, 'S').description = 'Newer';
    const migrated = migrateOwnedFields(graph);
    expect(el(migrated, 'S').description).toBe('Newer');
    expect(el(migrated, 'S').ext?.props?.documentation).toHaveLength(1);
  });

  it('a root that has the id of one already in the list, and roots of other kinds', () => {
    const graph = base();
    graph.messages = [{ id: 'Message_1', name: 'Mine' }];
    graph.definitions!.roots!.push({ $type: 'bpmn:ItemDefinition', id: 'Item_1' });
    const migrated = migrateOwnedFields(graph);
    expect(migrated.messages?.map((root) => root.name)).toEqual(['Mine', 'Payment']);
    expect(migrated.definitions?.roots?.map((root) => root.id)).toEqual(['Message_1', 'Item_1']);
  });

  it('a root keeps its attributes and properties in its ext, as the importer keeps them', () => {
    const graph = base();
    graph.definitions = {
      roots: [
        {
          $type: 'bpmn:Error',
          id: 'Error_9',
          name: 'Nine',
          errorCode: '9',
          structureRef: { $ref: 'Item_1' },
          documentation: [{ $type: 'bpmn:Documentation', text: 'kept' }],
          $attrs: { 'camunda:foo': 'x', 'xsi:type': 'ignored' },
        },
      ],
    };
    expect(migrateOwnedFields(graph).errors).toEqual([
      {
        id: 'Error_9',
        name: 'Nine',
        code: '9',
        ext: {
          attrs: { 'camunda:foo': 'x' },
          props: { structureRef: { $ref: 'Item_1' }, documentation: [{ $type: 'bpmn:Documentation', text: 'kept' }] },
        },
      },
    ]);
  });

  it('definitions.raw next to roots', () => {
    const graph = base();
    graph.definitions = { ...graph.definitions, raw: ['<foo:bar xmlns:foo="urn:foo"/>'] };
    expect(migrateOwnedFields(graph).definitions).toEqual({ raw: ['<foo:bar xmlns:foo="urn:foo"/>'] });
  });
});

describe('fillPlaceholders on a migrated graph', () => {
  const count = (graph: RichGraph) =>
    [graph.messages, graph.signals, graph.errors, graph.escalations].map((roots) => roots?.length ?? 0);

  it.each([
    'c7/standard-fields.bpmn',
    'c8/standard-fields.bpmn',
    'c7/message-start-process.bpmn',
    'c7/invoice-payment-events.bpmn',
    'c7/handwritten-events-listeners-data.bpmn',
    'c8/error-root-element.bpmn',
    'c8/escalation-root-element.bpmn',
    'c8/signal-root-element.bpmn',
  ])(
    '%s: no second root and the same refs',
    (name) => {
      const input = old(name);
      const migrated = migrateOwnedFields(input);
      const filled = fillPlaceholders(migrated).graph;
      expect(count(filled)).toEqual(count(migrated));
      for (const element of migrated.elements) expect(el(filled, element.id).ref).toBe(element.ref);
      expect(filled.definitions).toEqual(migrated.definitions);
    },
  );

  it('the graph before the migration would get a root next to the one in definitions', () => {
    const input = old('c7/standard-fields.bpmn');
    const filled = fillPlaceholders(input).graph;
    expect(filled.messages?.length ?? 0).toBeGreaterThan(0);
    expect(filled.definitions?.roots?.some((root) => root.$type === 'bpmn:Message')).toBe(true);
  });
});
