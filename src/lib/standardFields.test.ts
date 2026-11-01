import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { importBpmnXml } from './bpmnImport';
import { createModdle } from './bpmnModdle';
import { diffGraphs } from './graphDiff';
import { graphToXml } from './graphToXml';
import { mergeOpaque } from './extMerge';
import { normalizeRichGraph } from './richGraphNormalize';
import { parseRichGraph } from './richGraphParse';
import { RichGraph } from './richGraphSchema';
import { dropOpaque, stripForEdit } from './richGraphStrip';
import { richGraphToRenderGraph } from './richGraphToRender';
import { validateGraphSemantics } from './semanticValidate';

// First-class standard fields: documentation, non-interrupting event subprocess start, default flow
// of an activity, message/signal/error/escalation roots and references, script, cancel event,
// event-based gateway flags, ad hoc subprocess, multiple events skipped.

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const defs = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="Defs" targetNamespace="http://bpmn.io/schema/bpmn">${body}</bpmn:definitions>`;
const process = (body: string, attrs = '') => defs(`<bpmn:process id="P" ${attrs}>${body}</bpmn:process>`);
const seq = (id: string, from: string, to: string, inner = '') =>
  `<bpmn:sequenceFlow id="${id}" sourceRef="${from}" targetRef="${to}">${inner}</bpmn:sequenceFlow>`;

const now = '2026-01-01T00:00:00.000Z';
const graphOf = (overrides: Record<string, unknown>) =>
  RichGraph.parse({
    version: 1,
    description: 'd',
    meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [],
    flows: [],
    ...overrides,
  });

/** What the canvas does with a graph: render it, lay it out, and read it back. */
async function roundTrip(graph: RichGraph) {
  const { xml, laidOut } = await buildDiagramXml(graph);
  // The auto-layout accepted the diagram: no grid fallback.
  expect(laidOut).toBe(true);
  const { warnings } = await createModdle(graph.target ?? 'none').fromXML(xml);
  expect(warnings).toEqual([]);
  return { xml, ...(await importBpmnXml(xml, 'again.bpmn')) };
}

const el = (graph: RichGraph, id: string) => graph.elements.find((item) => item.id === id)!;

describe('description <-> bpmn:documentation', () => {
  const xml = defs(`
    <bpmn:collaboration id="C">
      <bpmn:participant id="Pa" name="Pool" processRef="P"><bpmn:documentation>Pool doc</bpmn:documentation></bpmn:participant>
      <bpmn:participant id="Pb" name="Other" processRef="Q" />
      <bpmn:participant id="Pc" name="Box"><bpmn:documentation>Box doc</bpmn:documentation></bpmn:participant>
      <bpmn:messageFlow id="M1" sourceRef="T" targetRef="U"><bpmn:documentation>Message doc</bpmn:documentation></bpmn:messageFlow>
    </bpmn:collaboration>
    <bpmn:process id="P">
      <bpmn:documentation>Process doc</bpmn:documentation>
      <bpmn:laneSet id="LS"><bpmn:lane id="L" name="Lane"><bpmn:documentation>Lane doc</bpmn:documentation>
        <bpmn:flowNodeRef>S</bpmn:flowNodeRef><bpmn:flowNodeRef>T</bpmn:flowNodeRef><bpmn:flowNodeRef>E</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
      <bpmn:startEvent id="S"><bpmn:documentation>Start doc</bpmn:documentation></bpmn:startEvent>
      <bpmn:task id="T" name="Task"><bpmn:documentation>Line one
Line "two" &amp; &lt;three&gt;</bpmn:documentation></bpmn:task>
      <bpmn:endEvent id="E" />
      <bpmn:textAnnotation id="A"><bpmn:documentation>Note doc</bpmn:documentation><bpmn:text>Note</bpmn:text></bpmn:textAnnotation>
      ${seq('F1', 'S', 'T', '<bpmn:documentation>Flow doc</bpmn:documentation>')}
      ${seq('F2', 'T', 'E')}
      <bpmn:association id="As" sourceRef="T" targetRef="A"><bpmn:documentation>Association doc</bpmn:documentation></bpmn:association>
    </bpmn:process>
    <bpmn:process id="Q">
      <bpmn:documentation>Second process doc</bpmn:documentation>
      <bpmn:task id="U" name="Other task"><bpmn:documentation>One</bpmn:documentation><bpmn:documentation>Two</bpmn:documentation></bpmn:task>
    </bpmn:process>`);

  it('imports the documentation of every kind of owner as a description', async () => {
    const { graph } = await importBpmnXml(xml);
    expect(graph.process.description).toBe('Process doc');
    expect(graph.pools?.find((pool) => pool.id === 'Pa')?.description).toBe('Pool doc');
    expect(graph.pools?.find((pool) => pool.id === 'Pc')?.description).toBe('Box doc');
    expect(graph.lanes?.find((lane) => lane.id === 'L')?.description).toBe('Lane doc');
    expect(el(graph, 'S').description).toBe('Start doc');
    expect(el(graph, 'T').description).toBe('Line one\nLine "two" & <three>');
    expect(el(graph, 'A').description).toBe('Note doc');
    expect(graph.flows.find((flow) => flow.id === 'F1')?.description).toBe('Flow doc');
    expect(graph.flows.find((flow) => flow.id === 'M1')?.description).toBe('Message doc');
    expect(graph.flows.find((flow) => flow.id === 'As')?.description).toBe('Association doc');
  });

  it('keeps a documentation that is no plain text, and the one of a later process, in ext', async () => {
    const { graph } = await importBpmnXml(xml);
    // Two entries cannot be one description.
    expect(el(graph, 'U').description).toBeUndefined();
    expect(el(graph, 'U').ext?.props?.documentation).toHaveLength(2);
    // Only the first process's documentation is the process description.
    const second = graph.pools?.find((pool) => pool.id === 'Pb');
    expect(second?.processExt?.props?.documentation).toEqual([{ $type: 'bpmn:Documentation', text: 'Second process doc' }]);
    expect(graph.pools?.find((pool) => pool.id === 'Pa')?.processExt).toBeUndefined();
  });

  it('does not keep a documentation in both places', async () => {
    const { graph } = await importBpmnXml(xml);
    for (const id of ['S', 'T', 'A']) expect(JSON.stringify(el(graph, id).ext ?? {})).not.toContain('documentation');
    expect(JSON.stringify(graph.flows.find((flow) => flow.id === 'F1')?.ext ?? {})).not.toContain('documentation');
    expect(JSON.stringify(graph.lanes?.find((lane) => lane.id === 'L')?.ext ?? {})).not.toContain('documentation');
    expect(JSON.stringify(graph.pools?.find((pool) => pool.id === 'Pa')?.ext ?? {})).not.toContain('documentation');
  });

  it('comes back the same from a render and a second import', async () => {
    const { graph } = await importBpmnXml(xml);
    const again = (await roundTrip(graph)).graph;
    expect(again.process.description).toBe(graph.process.description);
    for (const item of graph.pools ?? []) {
      expect(again.pools?.find((pool) => pool.id === item.id)?.description).toBe(item.description);
      expect(again.pools?.find((pool) => pool.id === item.id)?.processExt).toEqual(item.processExt);
    }
    for (const item of graph.lanes ?? []) {
      expect(again.lanes?.find((lane) => lane.id === item.id)?.description).toBe(item.description);
    }
    for (const item of graph.elements) {
      expect(el(again, item.id).description).toBe(item.description);
      expect(el(again, item.id).ext).toEqual(item.ext);
    }
    for (const item of graph.flows) {
      expect(again.flows.find((flow) => flow.id === item.id)?.description).toBe(item.description);
    }
  });

  it('is written as the first child of the element', () => {
    const rendered = graphToXml(
      richGraphToRenderGraph(
        graphOf({
          elements: [
            { id: 'S', type: 'bpmn:StartEvent', name: 'S', description: 'first' },
            { id: 'T', type: 'bpmn:Task', name: 'T', description: '  ' },
          ],
          flows: [{ id: 'F', from: 'S', to: 'T', description: 'a < b' }],
        }),
      ),
    );
    expect(rendered).toMatch(/<bpmn:startEvent id="S" name="S">\s*<bpmn:documentation>first<\/bpmn:documentation>\s*<bpmn:outgoing>F<\/bpmn:outgoing>/);
    expect(rendered).toContain('<bpmn:documentation>a &lt; b</bpmn:documentation>');
    expect(rendered).not.toMatch(/<bpmn:task id="T"[^>]*>\s*<bpmn:documentation>/);
  });

  it('is sent to the model, and a change of it is a change of the diagram', () => {
    const before = graphOf({ elements: [{ id: 'T', type: 'bpmn:Task', name: 'T', description: 'old' }], flows: [] });
    expect(stripForEdit(before).elements[0].description).toBe('old');
    const after = structuredClone(before);
    after.elements[0].description = 'new';
    expect(diffGraphs(before, after).ops).toEqual([{ kind: 'update-element', id: 'T', patch: { description: 'new' } }]);

    const flows = graphOf({
      elements: [
        { id: 'A', type: 'bpmn:Task', name: 'A' },
        { id: 'B', type: 'bpmn:Task', name: 'B' },
      ],
      flows: [{ id: 'F', from: 'A', to: 'B' }],
    });
    const edited = structuredClone(flows);
    edited.flows[0].description = 'why';
    expect(diffGraphs(flows, edited).ops).toEqual([{ kind: 'update-flow', id: 'F', patch: { description: 'why' } }]);
  });

  it('a container description is a change of the containers, not of a shape', () => {
    const before = graphOf({
      process: { id: 'P', name: 'P', kind: 'process' },
      elements: [{ id: 'T', type: 'bpmn:Task', name: 'T' }],
    });
    const after = structuredClone(before);
    after.process.description = 'about';
    const diff = diffGraphs(before, after);
    expect(diff.ops).toEqual([]);
    expect(diff.containersChanged).toBe(true);
  });
});

describe('non-interrupting event subprocess start', () => {
  const body = `
    <bpmn:startEvent id="S" /><bpmn:task id="T" /><bpmn:endEvent id="E" />
    ${seq('F1', 'S', 'T')}${seq('F2', 'T', 'E')}
    <bpmn:subProcess id="ES" triggeredByEvent="true">
      <bpmn:startEvent id="ESS" isInterrupting="false"><bpmn:messageEventDefinition id="MD" /></bpmn:startEvent>
      <bpmn:endEvent id="ESE" />${seq('F3', 'ESS', 'ESE')}
    </bpmn:subProcess>`;

  it('is imported, rendered and read back', async () => {
    const { graph } = await importBpmnXml(process(body));
    expect(el(graph, 'ESS').isInterrupting).toBe(false);
    expect(el(graph, 'ESS').ext).toBeUndefined();
    expect(el(graph, 'S').isInterrupting).toBeUndefined();
    const again = (await roundTrip(graph)).graph;
    expect(el(again, 'ESS').isInterrupting).toBe(false);
    expect(el(again, 'ES').triggeredByEvent).toBe(true);
  });

  it('is removed where it has no meaning', () => {
    const graph = graphOf({
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'S', isInterrupting: false },
        { id: 'T', type: 'bpmn:Task', name: 'T', isInterrupting: true },
        { id: 'ES', type: 'bpmn:SubProcess', name: 'ES', triggeredByEvent: true },
        { id: 'ESS', type: 'bpmn:StartEvent', name: 'x', subprocessId: 'ES', eventDefinition: 'error', isInterrupting: false },
        { id: 'ESM', type: 'bpmn:StartEvent', name: 'y', subprocessId: 'ES', eventDefinition: 'message', isInterrupting: false },
      ],
    });
    const { graph: normalized, warnings } = normalizeRichGraph(graph);
    expect(el(normalized, 'S').isInterrupting).toBeUndefined();
    expect(el(normalized, 'T').isInterrupting).toBeUndefined();
    expect(el(normalized, 'ESS').isInterrupting).toBeUndefined();
    expect(el(normalized, 'ESM').isInterrupting).toBe(false);
    expect(warnings.map((warning) => warning.code)).toEqual(['interrupting-misplaced', 'interrupting-forced']);
  });
});

describe('default flow of an activity', () => {
  const body = `
    <bpmn:startEvent id="S" />
    <bpmn:serviceTask id="T" default="F2" />
    <bpmn:subProcess id="SP" default="F4"><bpmn:startEvent id="SPS" /></bpmn:subProcess>
    <bpmn:endEvent id="E1" /><bpmn:endEvent id="E2" /><bpmn:endEvent id="E3" />
    ${seq('F1', 'S', 'T')}${seq('F2', 'T', 'E1')}
    ${seq('F3', 'T', 'SP', '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${x}</bpmn:conditionExpression>')}
    ${seq('F4', 'SP', 'E2')}${seq('F5', 'SP', 'E3', '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${y}</bpmn:conditionExpression>')}`;

  it('is a flag on the flow, not residual data', async () => {
    const { graph } = await importBpmnXml(process(body));
    expect(graph.flows.filter((flow) => flow.default).map((flow) => flow.id)).toEqual(['F2', 'F4']);
    expect(JSON.stringify(el(graph, 'T').ext ?? {})).not.toContain('default');
    expect(JSON.stringify(el(graph, 'SP').ext ?? {})).not.toContain('default');
  });

  it('is written on the activity and survives a round trip', async () => {
    const { graph } = await importBpmnXml(process(body));
    const rendered = graphToXml(richGraphToRenderGraph(graph));
    expect(rendered).toMatch(/<bpmn:serviceTask id="T" default="F2"/);
    expect(rendered).toMatch(/<bpmn:subProcess id="SP" default="F4"/);
    const again = (await roundTrip(graph)).graph;
    expect(again.flows.filter((flow) => flow.default).map((flow) => flow.id)).toEqual(['F2', 'F4']);
  });
});

describe('message, signal, error and escalation roots', () => {
  const body = `
    <bpmn:message id="Msg_1" name="Order"><bpmn:extensionElements><zeebe:subscription correlationKey="=orderId" /></bpmn:extensionElements></bpmn:message>
    <bpmn:message id="Msg_2" name="Reply" />
    <bpmn:signal id="Sig_1" name="Alarm" />
    <bpmn:error id="Err_1" name="Failure" errorCode="E42" />
    <bpmn:escalation id="Esc_1" name="Up" escalationCode="U1" />
    <bpmn:itemDefinition id="Item_1" itemKind="Information" />`;
  const model = `${body}
    <bpmn:collaboration id="C">
      <bpmn:participant id="Pa" name="A" processRef="P" /><bpmn:participant id="Pb" name="B" processRef="Q" />
      <bpmn:messageFlow id="MF" sourceRef="SND" targetRef="RCV" messageRef="Msg_2" />
    </bpmn:collaboration>
    <bpmn:process id="P">
      <bpmn:startEvent id="S"><bpmn:messageEventDefinition id="D1" messageRef="Msg_1" /></bpmn:startEvent>
      <bpmn:sendTask id="SND" messageRef="Msg_2" />
      <bpmn:intermediateThrowEvent id="SG"><bpmn:signalEventDefinition id="D2" signalRef="Sig_1" /></bpmn:intermediateThrowEvent>
      <bpmn:task id="T" />
      <bpmn:boundaryEvent id="BE" attachedToRef="T"><bpmn:errorEventDefinition id="D3" errorRef="Err_1" /></bpmn:boundaryEvent>
      <bpmn:endEvent id="EE"><bpmn:escalationEventDefinition id="D4" escalationRef="Esc_1" /></bpmn:endEvent>
      <bpmn:endEvent id="E" />
      ${seq('F1', 'S', 'SND')}${seq('F2', 'SND', 'SG')}${seq('F3', 'SG', 'T')}${seq('F4', 'T', 'E')}${seq('F5', 'BE', 'EE')}
    </bpmn:process>
    <bpmn:process id="Q">
      <bpmn:startEvent id="QS" /><bpmn:receiveTask id="RCV" messageRef="Msg_2" /><bpmn:endEvent id="QE" />
      ${seq('G1', 'QS', 'RCV')}${seq('G2', 'RCV', 'QE')}
    </bpmn:process>`;

  it('are kept in lists of their own, with their name, code and engine data', async () => {
    const { graph } = await importBpmnXml(defs(model));
    expect(graph.messages?.map((root) => [root.id, root.name])).toEqual([['Msg_1', 'Order'], ['Msg_2', 'Reply']]);
    expect(graph.messages?.[0].ext).toEqual({ extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }] });
    expect(graph.signals).toEqual([{ id: 'Sig_1', name: 'Alarm' }]);
    expect(graph.errors).toEqual([{ id: 'Err_1', name: 'Failure', code: 'E42' }]);
    expect(graph.escalations).toEqual([{ id: 'Esc_1', name: 'Up', code: 'U1' }]);
    // Only the roots RichGraph does not model stay in definitions: no root is held twice.
    expect(graph.definitions?.roots?.map((root) => root.id)).toEqual(['Item_1']);
  });

  it('are pointed to by events, tasks and message flows through ref, with nothing left in ext', async () => {
    const { graph } = await importBpmnXml(defs(model));
    expect(el(graph, 'S').ref).toBe('Msg_1');
    expect(el(graph, 'SND').ref).toBe('Msg_2');
    expect(el(graph, 'RCV').ref).toBe('Msg_2');
    expect(el(graph, 'SG').ref).toBe('Sig_1');
    expect(el(graph, 'BE').ref).toBe('Err_1');
    expect(el(graph, 'EE').ref).toBe('Esc_1');
    expect(graph.flows.find((flow) => flow.id === 'MF')?.ref).toBe('Msg_2');
    for (const item of [...graph.elements, ...graph.flows]) expect(JSON.stringify(item.ext ?? {})).not.toContain('Ref');
  });

  it('survive a render and a second import', async () => {
    const { graph } = await importBpmnXml(defs(model), 'm.bpmn');
    const again = await roundTrip(graph);
    expect(again.graph.messages).toEqual(graph.messages);
    expect(again.graph.signals).toEqual(graph.signals);
    expect(again.graph.errors).toEqual(graph.errors);
    expect(again.graph.escalations).toEqual(graph.escalations);
    expect(again.graph.definitions).toEqual(graph.definitions);
    for (const id of ['S', 'SND', 'RCV', 'SG', 'BE', 'EE']) expect(el(again.graph, id).ref).toBe(el(graph, id).ref);
    expect(again.graph.flows.find((flow) => flow.id === 'MF')?.ref).toBe('Msg_2');
    expect(again.xml).toContain('<bpmn:error id="Err_1" name="Failure" errorCode="E42" />');
    expect(again.xml).toContain('messageRef="Msg_1"');
  });

  it('can be created by the model: a name, a code and refs are enough', async () => {
    const graph = graphOf({
      messages: [{ id: 'm1', name: 'Invoice' }],
      errors: [{ id: 'e1', name: 'Rejected', code: 'REJ' }],
      elements: [
        { id: 's', type: 'bpmn:StartEvent', name: 's', eventDefinition: 'message', ref: 'm1' },
        { id: 't', type: 'bpmn:ReceiveTask', name: 't', ref: 'm1' },
        { id: 'x', type: 'bpmn:EndEvent', name: 'x', eventDefinition: 'error', ref: 'e1' },
      ],
      flows: [
        { id: 'f1', from: 's', to: 't' },
        { id: 'f2', from: 't', to: 'x' },
      ],
    });
    const again = await roundTrip(graph);
    expect(again.graph.messages).toEqual([{ id: 'm1', name: 'Invoice' }]);
    expect(again.graph.errors).toEqual([{ id: 'e1', name: 'Rejected', code: 'REJ' }]);
    expect(el(again.graph, 's').ref).toBe('m1');
    expect(el(again.graph, 't').ref).toBe('m1');
    expect(el(again.graph, 'x').ref).toBe('e1');
  });

  it('normalize creates the root of a ref that points nowhere, and removes one of the wrong kind or on an element that cannot hold one', () => {
    const graph = graphOf({
      messages: [{ id: 'm1', name: 'M' }],
      signals: [{ id: 'g1', name: 'G' }],
      elements: [
        { id: 'a', type: 'bpmn:StartEvent', name: 'a', eventDefinition: 'message', ref: 'missing' },
        { id: 'b', type: 'bpmn:StartEvent', name: 'b', eventDefinition: 'message', ref: 'g1' },
        { id: 'c', type: 'bpmn:StartEvent', name: 'c', eventDefinition: 'timer', ref: 'm1' },
        { id: 'd', type: 'bpmn:UserTask', name: 'd', ref: 'm1' },
        { id: 'e', type: 'bpmn:ReceiveTask', name: 'e', ref: 'm1' },
      ],
    });
    const { graph: normalized, warnings } = normalizeRichGraph(graph);
    expect(normalized.elements.map((item) => item.ref)).toEqual(['missing', undefined, undefined, undefined, 'm1']);
    expect(normalized.messages?.map((root) => root.id)).toEqual(['m1', 'missing']);
    expect(warnings.filter((warning) => warning.code === 'ref-created')).toHaveLength(1);
    expect(warnings.filter((warning) => warning.code === 'ref-invalid')).toHaveLength(3);
  });

  it('the semantic check rejects duplicate ids and refs of the wrong kind', () => {
    const issues = validateGraphSemantics(
      graphOf({
        messages: [{ id: 'dup', name: 'M' }],
        signals: [{ id: 'dup', name: 'S' }],
        elements: [
          { id: 'a', type: 'bpmn:StartEvent', name: 'a', eventDefinition: 'signal', ref: 'dup' },
          { id: 'b', type: 'bpmn:EndEvent', name: 'b', eventDefinition: 'message', ref: 'nope' },
        ],
        flows: [{ id: 'f', from: 'a', to: 'b' }],
      }),
    );
    expect(issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['duplicate-id', 'dangling-ref']));
  });

  it('an element cannot take the id of a root', () => {
    const graph = graphOf({
      messages: [{ id: 'same', name: 'M' }],
      elements: [{ id: 'same', type: 'bpmn:Task', name: 'T' }],
    });
    const { graph: normalized } = normalizeRichGraph(graph);
    expect(normalized.messages?.[0].id).toBe('same');
    expect(normalized.elements[0].id).not.toBe('same');
  });

  it('the model neither sees the ext of a root nor can write it, and an edit gets it back by id', async () => {
    const { graph } = await importBpmnXml(defs(model));
    const stripped = stripForEdit(graph);
    expect(stripped.messages).toEqual([{ id: 'Msg_1', name: 'Order' }, { id: 'Msg_2', name: 'Reply' }]);
    // The model renames a message and tries to write ext.
    const answer = structuredClone(stripped);
    answer.messages![0].name = 'Customer order';
    (answer.messages![0] as { ext?: unknown }).ext = { attrs: { 'x:y': 'z' } };
    const parsed = parseRichGraph(JSON.stringify(answer));
    expect(parsed.messages?.[0].ext).toBeUndefined();
    const { graph: merged, lossy } = mergeOpaque(graph, parsed);
    expect(lossy).toEqual([]);
    expect(merged.messages?.[0]).toEqual({
      id: 'Msg_1',
      name: 'Customer order',
      ext: { extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }] },
    });
    expect(dropOpaque(structuredClone(merged))).toBe(true);
  });

  it('a change of a root is a change of the containers, so it takes the full render', async () => {
    const { graph } = await importBpmnXml(defs(model));
    const renamed = structuredClone(graph);
    renamed.messages![0].name = 'Customer order';
    const diff = diffGraphs(graph, renamed);
    expect(diff.ops).toEqual([]);
    expect(diff.containersChanged).toBe(true);
  });
});

describe('script task', () => {
  const body = `
    <bpmn:startEvent id="S" />
    <bpmn:scriptTask id="T" name="Calc" scriptFormat="javascript"><bpmn:script>var a = 1 &lt; 2 &amp;&amp; "x";
return a;</bpmn:script></bpmn:scriptTask>
    <bpmn:endEvent id="E" />${seq('F1', 'S', 'T')}${seq('F2', 'T', 'E')}`;

  it('keeps its body and format as fields', async () => {
    const { graph } = await importBpmnXml(process(body));
    expect(el(graph, 'T').script).toBe('var a = 1 < 2 && "x";\nreturn a;');
    expect(el(graph, 'T').scriptFormat).toBe('javascript');
    expect(el(graph, 'T').ext).toBeUndefined();
    const again = (await roundTrip(graph)).graph;
    expect(el(again, 'T').script).toBe(el(graph, 'T').script);
    expect(el(again, 'T').scriptFormat).toBe('javascript');
  });

  it('is sent to the model and diffed', () => {
    const graph = graphOf({ elements: [{ id: 'T', type: 'bpmn:ScriptTask', name: 'T', script: 'a', scriptFormat: 'groovy' }] });
    expect(stripForEdit(graph).elements[0]).toMatchObject({ script: 'a', scriptFormat: 'groovy' });
    const next = structuredClone(graph);
    next.elements[0].script = 'b';
    expect(diffGraphs(graph, next).ops).toEqual([{ kind: 'update-element', id: 'T', patch: { script: 'b' } }]);
  });

  it('normalize drops a script from another kind of task', () => {
    const { graph, warnings } = normalizeRichGraph(
      graphOf({ elements: [{ id: 'T', type: 'bpmn:ServiceTask', name: 'T', script: 'a', scriptFormat: 'js' }] }),
    );
    expect(el(graph, 'T').script).toBeUndefined();
    expect(el(graph, 'T').scriptFormat).toBeUndefined();
    expect(warnings.map((warning) => warning.code)).toEqual(['script-misplaced']);
  });
});

describe('cancel event', () => {
  const body = `
    <bpmn:startEvent id="S" />
    <bpmn:transaction id="TX">
      <bpmn:startEvent id="TS" /><bpmn:task id="TT" /><bpmn:endEvent id="TC"><bpmn:cancelEventDefinition id="CD1" /></bpmn:endEvent>
      ${seq('G1', 'TS', 'TT')}${seq('G2', 'TT', 'TC')}
    </bpmn:transaction>
    <bpmn:boundaryEvent id="BC" attachedToRef="TX"><bpmn:cancelEventDefinition id="CD2" /></bpmn:boundaryEvent>
    <bpmn:endEvent id="E1" /><bpmn:endEvent id="E2" />
    ${seq('F1', 'S', 'TX')}${seq('F2', 'TX', 'E1')}${seq('F3', 'BC', 'E2')}`;

  it('is imported on an end and a boundary event of a transaction, and survives a render', async () => {
    const { graph } = await importBpmnXml(process(body));
    expect(el(graph, 'TC').eventDefinition).toBe('cancel');
    expect(el(graph, 'BC').eventDefinition).toBe('cancel');
    expect(validateGraphSemantics(normalizeRichGraph(graph).graph).filter((issue) => issue.severity === 'error')).toEqual([]);
    const again = (await roundTrip(graph)).graph;
    expect(el(again, 'TC').eventDefinition).toBe('cancel');
    expect(el(again, 'BC').eventDefinition).toBe('cancel');
    expect(el(again, 'BC').attachedTo).toBe('TX');
  });

  it('is an error outside a transaction, or when it does not interrupt', () => {
    const graph = graphOf({
      elements: [
        { id: 'sub', type: 'bpmn:SubProcess', name: 'sub' },
        { id: 'tx', type: 'bpmn:Transaction', name: 'tx' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'end', eventDefinition: 'cancel', subprocessId: 'sub' },
        { id: 'fine', type: 'bpmn:EndEvent', name: 'fine', eventDefinition: 'cancel', subprocessId: 'tx' },
        { id: 'b1', type: 'bpmn:BoundaryEvent', name: 'b1', eventDefinition: 'cancel', attachedTo: 'sub' },
        { id: 'b2', type: 'bpmn:BoundaryEvent', name: 'b2', eventDefinition: 'cancel', attachedTo: 'tx', cancelActivity: false },
        { id: 'st', type: 'bpmn:StartEvent', name: 'st', eventDefinition: 'cancel' },
      ],
    });
    const errors = validateGraphSemantics(graph).filter((issue) => issue.severity === 'error');
    expect(errors.filter((issue) => issue.code === 'cancel-outside-transaction').map((issue) => issue.elementId)).toEqual(['end', 'b1']);
    expect(errors.find((issue) => issue.code === 'boundary-error-cancel')?.elementId).toBe('b2');
    expect(errors.find((issue) => issue.elementId === 'st')?.code).toBe('invalid-event-def');
  });
});

describe('event-based gateway', () => {
  const body = (gateway: string, targets: string) => `
    <bpmn:eventBasedGateway id="G" ${gateway} />
    ${targets}
    <bpmn:endEvent id="E" />`;

  it('keeps instantiate and the parallel type', async () => {
    const xml = process(
      body(
        'instantiate="true" eventGatewayType="Parallel"',
        `<bpmn:intermediateCatchEvent id="C1"><bpmn:messageEventDefinition id="D1" /></bpmn:intermediateCatchEvent>
         <bpmn:receiveTask id="R" />${seq('F1', 'G', 'C1')}${seq('F2', 'G', 'R')}${seq('F3', 'C1', 'E')}${seq('F4', 'R', 'E')}`,
      ),
    );
    const { graph } = await importBpmnXml(xml);
    expect(el(graph, 'G')).toMatchObject({ instantiate: true, eventGatewayType: 'Parallel' });
    expect(el(graph, 'G').ext).toBeUndefined();
    const again = (await roundTrip(graph)).graph;
    expect(el(again, 'G')).toMatchObject({ instantiate: true, eventGatewayType: 'Parallel' });
  });

  it('stores neither the default type nor a gateway that does not instantiate', async () => {
    const xml = process(
      body(
        'eventGatewayType="Exclusive"',
        `<bpmn:intermediateCatchEvent id="C1"><bpmn:timerEventDefinition id="D1" /></bpmn:intermediateCatchEvent>${seq('F1', 'G', 'C1')}${seq('F3', 'C1', 'E')}`,
      ),
    );
    const { graph } = await importBpmnXml(xml);
    expect(el(graph, 'G').eventGatewayType).toBeUndefined();
    expect(el(graph, 'G').instantiate).toBeUndefined();
  });

  it('may lead to catch events and receive tasks only', () => {
    const graph = graphOf({
      elements: [
        { id: 's', type: 'bpmn:StartEvent', name: 's' },
        { id: 'g', type: 'bpmn:EventBasedGateway', name: 'g' },
        { id: 'c', type: 'bpmn:IntermediateCatchEvent', name: 'c', eventDefinition: 'message' },
        { id: 'r', type: 'bpmn:ReceiveTask', name: 'r' },
        { id: 't', type: 'bpmn:UserTask', name: 't' },
        { id: 'l', type: 'bpmn:IntermediateCatchEvent', name: 'l', eventDefinition: 'link', linkName: 'x' },
      ],
      flows: [
        { id: 'f0', from: 's', to: 'g' },
        ...['c', 'r', 't', 'l'].map((to) => ({ id: `f_${to}`, from: 'g', to })),
      ],
    });
    const issues = validateGraphSemantics(graph).filter((issue) => issue.code === 'event-gateway-target');
    expect(issues.map((issue) => issue.flowId)).toEqual(['f_t', 'f_l']);
  });

  it('an instantiating gateway has no incoming flow, and the check for one is not applied to it', () => {
    const graph = graphOf({
      elements: [
        { id: 'g', type: 'bpmn:EventBasedGateway', name: 'g', instantiate: true },
        { id: 'c', type: 'bpmn:IntermediateCatchEvent', name: 'c', eventDefinition: 'message' },
        { id: 'c2', type: 'bpmn:IntermediateCatchEvent', name: 'c2', eventDefinition: 'timer' },
      ],
      flows: [{ id: 'f1', from: 'g', to: 'c' }, { id: 'f2', from: 'g', to: 'c2' }],
    });
    expect(validateGraphSemantics(graph).filter((issue) => issue.severity === 'error')).toEqual([]);
    graph.elements.push({ id: 's', type: 'bpmn:StartEvent', name: 's' });
    graph.flows.push({ id: 'f3', from: 's', to: 'g', kind: 'sequence' });
    expect(validateGraphSemantics(graph).map((issue) => issue.code)).toContain('event-gateway-instantiate');
  });

  it('normalize drops the flags where they do not apply', () => {
    const { graph, warnings } = normalizeRichGraph(
      graphOf({
        elements: [
          { id: 'x', type: 'bpmn:ExclusiveGateway', name: 'x', instantiate: true },
          { id: 'p', type: 'bpmn:EventBasedGateway', name: 'p', eventGatewayType: 'Parallel' },
          { id: 'q', type: 'bpmn:EventBasedGateway', name: 'q', instantiate: true, eventGatewayType: 'Parallel' },
        ],
      }),
    );
    expect(el(graph, 'x').instantiate).toBeUndefined();
    expect(el(graph, 'p').eventGatewayType).toBeUndefined();
    expect(el(graph, 'q')).toMatchObject({ instantiate: true, eventGatewayType: 'Parallel' });
    expect(warnings.map((warning) => warning.code)).toEqual(['gateway-flag-misplaced', 'gateway-flag-misplaced']);
  });
});

describe('ad hoc subprocess', () => {
  const body = `
    <bpmn:startEvent id="S" />
    <bpmn:adHocSubProcess id="AH" name="Pick any" ordering="Parallel"><bpmn:task id="A1" /><bpmn:task id="A2" /></bpmn:adHocSubProcess>
    <bpmn:endEvent id="E" />${seq('F1', 'S', 'AH')}${seq('F2', 'AH', 'E')}`;

  it('is a type, with its children and its own settings kept', async () => {
    const { graph, skipped } = await importBpmnXml(process(body));
    expect(skipped).toEqual([]);
    expect(el(graph, 'AH').type).toBe('bpmn:AdHocSubProcess');
    expect(el(graph, 'A1').subprocessId).toBe('AH');
    expect(el(graph, 'AH').ext?.props).toEqual({ ordering: 'Parallel' });
    const { xml, graph: again } = await roundTrip(graph);
    expect(xml).toContain('<bpmn:adHocSubProcess id="AH"');
    expect(el(again, 'AH').type).toBe('bpmn:AdHocSubProcess');
    expect(el(again, 'A2').subprocessId).toBe('AH');
    expect(el(again, 'AH').ext?.props).toEqual({ ordering: 'Parallel' });
  });

  it('can be a boundary host, hold a loop and be created by the model', async () => {
    const graph = graphOf({
      elements: [
        { id: 's', type: 'bpmn:StartEvent', name: 's' },
        { id: 'ah', type: 'bpmn:AdHocSubProcess', name: 'ah', loop: { type: 'parallel' } },
        { id: 'in', type: 'bpmn:Task', name: 'in', subprocessId: 'ah' },
        { id: 'b', type: 'bpmn:BoundaryEvent', name: 'b', attachedTo: 'ah', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' } },
        { id: 'e', type: 'bpmn:EndEvent', name: 'e' },
        { id: 'e2', type: 'bpmn:EndEvent', name: 'e2' },
      ],
      flows: [
        { id: 'f1', from: 's', to: 'ah' },
        { id: 'f2', from: 'ah', to: 'e' },
        { id: 'f3', from: 'b', to: 'e2' },
      ],
    });
    expect(validateGraphSemantics(normalizeRichGraph(graph).graph).filter((issue) => issue.severity === 'error')).toEqual([]);
    const again = (await roundTrip(graph)).graph;
    expect(el(again, 'ah')).toMatchObject({ type: 'bpmn:AdHocSubProcess', loop: { type: 'parallel' } });
    expect(el(again, 'b').attachedTo).toBe('ah');
    expect(el(again, 'in').subprocessId).toBe('ah');
  });
});

describe('multiple and parallel multiple events', () => {
  const body = `
    <bpmn:startEvent id="S" />
    <bpmn:intermediateCatchEvent id="M" parallelMultiple="true">
      <bpmn:messageEventDefinition id="D1" /><bpmn:signalEventDefinition id="D2" />
    </bpmn:intermediateCatchEvent>
    <bpmn:task id="T" />
    <bpmn:boundaryEvent id="BM" attachedToRef="T"><bpmn:timerEventDefinition id="D3" /><bpmn:messageEventDefinition id="D4" /></bpmn:boundaryEvent>
    <bpmn:endEvent id="E" />
    ${seq('F1', 'S', 'M')}${seq('F2', 'M', 'T')}${seq('F3', 'T', 'E')}${seq('F4', 'BM', 'E')}`;

  it('are skipped with a report, and the rest of the file is imported', async () => {
    const { graph, skipped } = await importBpmnXml(process(body));
    expect(graph.elements.map((item) => item.id).sort()).toEqual(['E', 'S', 'T']);
    expect(graph.flows.map((flow) => flow.id)).toEqual(['F3']);
    expect(skipped.filter((entry) => /multiple or parallel multiple event/.test(entry)).map((entry) => entry.split(' ')[1])).toEqual(['M', 'BM']);
    expect(skipped.some((entry) => entry.startsWith('bpmn:SequenceFlow F1 skipped: references skipped element M'))).toBe(true);
  });
});

describe('schema and graphs saved before the fields existed', () => {
  it('accepts the new fields and refuses a wrong gateway type or a root without a name', () => {
    expect(
      RichGraph.safeParse({
        ...graphOf({}),
        messages: [{ id: 'm', name: 'M' }],
        errors: [{ id: 'e', name: 'E', code: 'X' }],
        elements: [{ id: 'g', type: 'bpmn:EventBasedGateway', name: 'g', eventGatewayType: 'Parallel', instantiate: true }],
      }).success,
    ).toBe(true);
    const bad = (overrides: Record<string, unknown>) => RichGraph.safeParse({ ...graphOf({}), ...overrides }).success;
    expect(bad({ elements: [{ id: 'g', type: 'bpmn:EventBasedGateway', name: 'g', eventGatewayType: 'Inclusive' }] })).toBe(false);
    expect(bad({ messages: [{ id: 'm' }] })).toBe(false);
    expect(bad({ elements: [{ id: 'a', type: 'bpmn:AdHocSubProcess', name: 'a' }] })).toBe(true);
    expect(bad({ elements: [{ id: 'a', type: 'bpmn:EndEvent', name: 'a', eventDefinition: 'cancel' }] })).toBe(true);
  });

  it('a blank description is no description', () => {
    const { graph } = normalizeRichGraph(
      graphOf({
        process: { id: 'P', name: 'P', kind: 'process', description: ' ' },
        elements: [{ id: 'a', type: 'bpmn:Task', name: 'a', description: '\n' }, { id: 'b', type: 'bpmn:Task', name: 'b', description: 'real' }],
        flows: [{ id: 'f', from: 'a', to: 'b', description: '' }],
      }),
    );
    expect(graph.process.description).toBeUndefined();
    expect(graph.elements.map((item) => item.description)).toEqual([undefined, 'real']);
    expect(graph.flows[0].description).toBeUndefined();
  });

  it('roots and references kept in ext and definitions by the previous version still render, once', async () => {
    const old = graphOf({
      target: 'c8',
      definitions: {
        roots: [
          { $type: 'bpmn:Message', id: 'Message_old', name: 'Old' },
          { $type: 'bpmn:Error', id: 'Error_old', name: 'Err', errorCode: 'E1' },
        ],
      },
      elements: [
        {
          id: 's',
          type: 'bpmn:StartEvent',
          name: 's',
          eventDefinition: 'message',
          ext: { nested: { 'eventDefinitions[0]': { props: { messageRef: { $ref: 'Message_old' } } } } },
        },
        { id: 't', type: 'bpmn:Task', name: 't', ext: { props: { documentation: [{ $type: 'bpmn:Documentation', text: 'old docs' }] } } },
        { id: 'e', type: 'bpmn:EndEvent', name: 'e' },
      ],
      flows: [{ id: 'f1', from: 's', to: 't' }, { id: 'f2', from: 't', to: 'e' }],
    });
    const { xml, graph } = await roundTrip(old);
    expect(xml.match(/<bpmn:message /g)).toHaveLength(1);
    expect(xml.match(/<bpmn:error /g)).toHaveLength(1);
    // Read back from the canvas, they are fields of the graph, not data in ext or definitions.
    expect(graph.messages).toEqual([{ id: 'Message_old', name: 'Old' }]);
    expect(graph.errors).toEqual([{ id: 'Error_old', name: 'Err', code: 'E1' }]);
    expect(graph.definitions).toBeUndefined();
    expect(el(graph, 's').ref).toBe('Message_old');
    expect(el(graph, 't').description).toBe('old docs');
  });
});
