import { describe, expect, it } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import { RichGraph } from './richGraphSchema';
import sampleXml from './fixtures/sample.bpmn?raw';

const fixtures = import.meta.glob<string>('./fixtures/camunda/{c7,c8}/*.bpmn', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const BPMN = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';
const FOO = 'xmlns:foo="urn:foo"';

function everyKey(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => everyKey(item, into));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      everyKey(child, into);
    }
  }
  return into;
}

describe('importBpmnXml captures what RichGraph does not model', () => {
  it('leaves a graph from plain BPMN without any slot of the extension format', async () => {
    const { graph } = await importBpmnXml(sampleXml, 'sample.bpmn');
    const keys = everyKey(graph);
    for (const slot of ['ext', 'definitions', 'docAttrs', 'target', 'processExt']) {
      expect(keys.has(slot)).toBe(false);
    }
  });

  it('puts foreign data on elements, flows, lanes, pools and the collaboration', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} ${FOO} id="Defs_1" foo:doc="d">
  <bpmn:collaboration id="Collab_1" foo:collab="c">
    <bpmn:participant id="Part_1" name="A" processRef="Process_A" foo:part="p" />
    <bpmn:participant id="Part_2" name="B" processRef="Process_B" />
    <bpmn:participant id="Part_3" name="External" foo:box="b" />
    <bpmn:messageFlow id="MF" sourceRef="Task_A" targetRef="Task_B" foo:mf="m" />
  </bpmn:collaboration>
  <bpmn:process id="Process_A" foo:proc="a">
    <bpmn:laneSet id="LS_A"><bpmn:lane id="Lane_A" name="L" foo:lane="l"><bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
    <bpmn:task id="Task_A" foo:el="e" />
  </bpmn:process>
  <bpmn:process id="Process_B"><bpmn:task id="Task_B" /></bpmn:process>
</bpmn:definitions>`;
    const { graph, skipped } = await importBpmnXml(xml, 'collab.bpmn');
    expect(skipped).toEqual([]);
    expect(graph.collaborationExt).toEqual({ attrs: { 'foo:collab': 'c' } });
    expect(graph.process.ext).toBeUndefined();
    const [a, b, box] = graph.pools ?? [];
    expect(a).toMatchObject({
      id: 'Part_1',
      processId: 'Process_A',
      ext: { attrs: { 'foo:part': 'p' } },
      processExt: { attrs: { 'foo:proc': 'a' } },
    });
    expect(b).toMatchObject({ id: 'Part_2', processId: 'Process_B' });
    expect(b.ext).toBeUndefined();
    expect(b.processExt).toBeUndefined();
    expect(box).toMatchObject({ id: 'Part_3', blackBox: true, ext: { attrs: { 'foo:box': 'b' } } });
    expect(box.processId).toBeUndefined();
    expect(graph.lanes?.find((lane) => lane.id === 'Lane_A')?.ext).toEqual({ attrs: { 'foo:lane': 'l' } });
    expect(graph.elements.find((element) => element.id === 'Task_A')?.ext).toEqual({ attrs: { 'foo:el': 'e' } });
    expect(graph.flows.find((flow) => flow.id === 'MF')?.ext).toEqual({ attrs: { 'foo:mf': 'm' } });
    expect(graph.docAttrs).toEqual({
      namespaces: { foo: 'urn:foo' },
      attrs: { 'foo:doc': 'd' },
    });
    expect(graph.target).toBeUndefined();
  });

  it('keeps the data and store declarations behind a reference', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} id="Defs_1">
  <bpmn:dataStore id="DS_1" name="Db" capacity="5" />
  <bpmn:process id="Process_1">
    <bpmn:task id="T" />
    <bpmn:dataObjectReference id="DOR" name="Doc" dataObjectRef="DO_1"><bpmn:dataState id="St" name="ready" /></bpmn:dataObjectReference>
    <bpmn:dataObject id="DO_1" isCollection="true" />
    <bpmn:dataStoreReference id="DSR" dataStoreRef="DS_1" />
  </bpmn:process>
</bpmn:definitions>`;
    const { graph } = await importBpmnXml(xml, 'data.bpmn');
    const byId = (id: string) => graph.elements.find((element) => element.id === id);
    expect(byId('DOR')?.ext).toEqual({
      props: { dataState: { $type: 'bpmn:DataState', id: 'St', name: 'ready' } },
      nested: { dataObjectRef: { props: { isCollection: true } } },
    });
    expect(byId('DSR')?.ext).toEqual({ nested: { dataStoreRef: { props: { capacity: 5 } } } });
    expect(graph.definitions).toBeUndefined();
  });

  it('reports what it cannot keep', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} ${FOO} id="Defs_1" xmlns:camunda="http://camunda.org/schema/1.0/bpmn">
  <bpmn:import importType="x" location="a" namespace="n" />
  <bpmn:process id="Process_1">
    <bpmn:laneSet id="LS" name="Named"><bpmn:lane id="L1"><bpmn:flowNodeRef>T</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
    <bpmn:task id="T">
      <bpmn:extensionElements><camunda:inputOutput><foo:x /></camunda:inputOutput></bpmn:extensionElements>
    </bpmn:task>
  </bpmn:process>
</bpmn:definitions>`;
    const { graph, skipped } = await importBpmnXml(xml, 'lossy.bpmn');
    expect(graph.target).toBe('c7');
    expect(skipped).toHaveLength(3);
    expect(skipped).toEqual(
      expect.arrayContaining([
        '<foo:x> skipped: unknown content inside a typed element (line 6)',
        'bpmn:Definitions Defs_1 skipped: imports is not preserved',
        'bpmn:LaneSet LS skipped: its own properties are not preserved',
      ]),
    );
  });

  it('takes the target from modeler:executionPlatform and keeps the platform attributes', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Defs_1" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0">
  <bpmn:process id="Process_1" isExecutable="true"><bpmn:task id="T" /></bpmn:process>
</bpmn:definitions>`;
    const { graph } = await importBpmnXml(xml, 'c8.bpmn');
    expect(graph.target).toBe('c8');
    expect(graph.docAttrs?.attrs).toEqual({
      'modeler:executionPlatform': 'Camunda Cloud',
      'modeler:executionPlatformVersion': '8.6.0',
    });
    expect(graph.process.ext).toEqual({ props: { isExecutable: true } });
  });
});

// Information in the XML must show up in the graph. Independent of the walker:
// the checks read the XML text and search the serialized graph.
const decode = (value: string) =>
  value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function expectations(xml: string) {
  // Elements the importer skips as a whole are reported in `skipped`, not kept.
  const text = xml.replace(/<bpmn:adHocSubProcess\b[\s\S]*?<\/bpmn:adHocSubProcess>/g, '');
  const attributes: { name: string; value: string }[] = [];
  for (const tag of text.matchAll(/<bpmn:\w+\s[^>]*>/g)) {
    for (const attribute of tag[0].matchAll(/\s((?:camunda|zeebe):[\w.-]+)="([^"]*)"/g)) {
      attributes.push({ name: attribute[1], value: decode(attribute[2]) });
    }
  }
  const extensionTags = new Set<string>();
  for (const block of text.matchAll(/<bpmn:extensionElements>([\s\S]*?)<\/bpmn:extensionElements>/g)) {
    for (const tag of block[1].matchAll(/<((?:camunda|zeebe):[\w.-]+)/g)) extensionTags.add(tag[1]);
  }
  const documentation = [...text.matchAll(/<bpmn:documentation>([\s\S]*?)<\/bpmn:documentation>/g)].map((m) =>
    decode(m[1]),
  );
  const roots = [...text.matchAll(/^ {2}<bpmn:(message|error|signal|escalation|itemDefinition)\b[^>]*\bid="([^"]+)"/gm)].map(
    (m) => m[2],
  );
  return { attributes, extensionTags, documentation, roots };
}

describe('importBpmnXml on the Camunda fixtures', () => {
  const entries = Object.entries(fixtures);

  it('finds fixtures', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  for (const [path, xml] of entries) {
    const name = path.replace('./fixtures/camunda/', '');
    const target = name.startsWith('c7/') ? 'c7' : 'c8';

    it(`keeps the engine data of ${name}`, async () => {
      const { graph } = await importBpmnXml(xml, name);
      expect(graph.target).toBe(target);
      expect(RichGraph.parse(JSON.parse(JSON.stringify(graph)))).toEqual(graph);

      const json = JSON.stringify(graph);
      const lower = json.toLowerCase();
      const found = expectations(xml);
      for (const { name: attribute, value } of found.attributes) {
        expect(json, `attribute ${attribute}`).toContain(attribute);
        expect(json, `value of ${attribute}`).toContain(JSON.stringify(value).slice(1, -1));
      }
      for (const tag of found.extensionTags) expect(lower, `element ${tag}`).toContain(tag.toLowerCase());
      for (const text of found.documentation) {
        expect(json, 'documentation').toContain(JSON.stringify(text).slice(1, -1));
      }
      // Messages, signals, errors and escalations have lists of their own; the other roots stay in definitions.
      const rootIds = new Set(
        [
          ...(graph.definitions?.roots ?? []),
          ...(graph.messages ?? []),
          ...(graph.signals ?? []),
          ...(graph.errors ?? []),
          ...(graph.escalations ?? []),
        ].map((root) => root.id),
      );
      for (const id of found.roots) expect(rootIds.has(id), `root ${id}`).toBe(true);
      const platform = /modeler:executionPlatform="([^"]*)"/.exec(xml)?.[1];
      if (platform) expect(graph.docAttrs?.attrs?.['modeler:executionPlatform']).toBe(platform);
    });
  }
});

describe('importBpmnXml reports what it skipped', () => {
  it('names the attribute, not the element, when a prefix has no namespace declaration (T11)', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} id="Defs_1">
  <bpmn:process id="Process_1"><bpmn:userTask id="Task_1" name="Approve" camunda:assignee="demo" /></bpmn:process>
</bpmn:definitions>`;
    const { graph, skipped } = await importBpmnXml(xml, 'undeclared.bpmn');
    expect(graph.elements.map((element) => element.id)).toEqual(['Task_1']);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(/attribute skipped: its prefix "camunda" has no namespace declaration, the element is kept/);
    expect(skipped[0]).not.toMatch(/unknown content inside a typed element/);
  });

  it('still reports unknown child content as before', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} id="Defs_1">
  <bpmn:process id="Process_1"><bpmn:userTask id="Task_1"><zzz /></bpmn:userTask></bpmn:process>
</bpmn:definitions>`;
    const { skipped } = await importBpmnXml(xml, 'unknown.bpmn');
    expect(skipped.join('\n')).toMatch(/<zzz> skipped: unknown content inside a typed element/);
  });

  it('keeps a lone process with lanes on process.ext and a collaboration on collaborationExt (T1)', async () => {
    const lone = `<bpmn:definitions ${BPMN} ${FOO} id="Defs_1">
  <bpmn:process id="Process_1" foo:proc="p"><bpmn:laneSet id="LS"><bpmn:lane id="L" name="L"><bpmn:flowNodeRef>T</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:task id="T" /></bpmn:process>
</bpmn:definitions>`;
    const { graph } = await importBpmnXml(lone, 'lone.bpmn');
    expect(graph.pools).toBeUndefined();
    expect(graph.process.ext).toEqual({ attrs: { 'foo:proc': 'p' } });
    expect(graph.collaborationExt).toBeUndefined();
  });
});

describe('importBpmnXml process id', () => {
  const wrap = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://bpmn.io/schema/bpmn">${body}</bpmn:definitions>`;

  it('a process without pool keeps its id in process.processId, with its name in ext', async () => {
    const { graph } = await importBpmnXml(wrap('<bpmn:process id="loan_process" name="Granting Loans"><bpmn:task id="T" /></bpmn:process>'), 'a.bpmn');
    expect(graph.process).toMatchObject({ id: 'loan_process', processId: 'loan_process', name: 'Granting Loans' });
    expect(graph.process.ext).toEqual({ props: { name: 'Granting Loans' } });
  });

  it('with pools the id is on the pool and the process has none', async () => {
    const { graph } = await importBpmnXml(
      wrap('<bpmn:collaboration id="C"><bpmn:participant id="Pa" name="A" processRef="loan_process" /></bpmn:collaboration><bpmn:process id="loan_process"><bpmn:task id="T" /></bpmn:process>'),
      'b.bpmn',
    );
    expect(graph.process.processId).toBeUndefined();
    expect(graph.pools?.[0]).toMatchObject({ id: 'Pa', processId: 'loan_process' });
  });
});

