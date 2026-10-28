// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { importBpmnXml } from './bpmnImport';
import fixture from './fixtures/black-box-pool.bpmn?raw';
import { graphToXml } from './graphToXml';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { blackBoxGraph as graph, participantShapes } from './testing/blackBoxGraph';

describe('black-box pools: import and emit', () => {
  it('import reads a participant without processRef as a black-box pool, in declared order', async () => {
    const { graph: imported } = await importBpmnXml(fixture, 'black-box-pool.bpmn');
    expect(imported.pools).toEqual([
      { id: 'P1', name: 'Shop' },
      { id: 'P2', name: 'Client', blackBox: true },
    ]);
    expect((imported.lanes ?? []).map((lane) => lane.poolId)).toEqual(['P1']);
    expect(imported.flows.find((flow) => flow.id === 'm1')).toMatchObject({ from: 't1', to: 'P2', kind: 'message' });
  });

  it('import keeps a black box that is declared before the process pool', async () => {
    const swapped = fixture
      .replace('<bpmn:participant id="P1" name="Shop" processRef="Proc1" />\n    <bpmn:participant id="P2" name="Client" />',
        '<bpmn:participant id="P2" name="Client" />\n    <bpmn:participant id="P1" name="Shop" processRef="Proc1" />');
    const { graph: imported } = await importBpmnXml(swapped, 'swapped.bpmn');
    expect(imported.pools?.map((pool) => pool.id)).toEqual(['P2', 'P1']);
  });

  it('emit writes a participant without processRef or process, as wide as the collaboration, 80 px high', async () => {
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph()).graph));
    const { participants, shapes } = await participantShapes(xml);
    expect(participants.map((p) => [p.id, p.name, !!p.processRef])).toEqual([
      ['Participant_1', 'Shop', true],
      ['Participant_2', 'Client', false],
    ]);
    expect(xml.match(/<bpmn:process /g)).toHaveLength(1);
    const shop = shapes.get('Participant_1')!;
    const box = shapes.get('Participant_2')!;
    expect(box.x).toBe(shop.x);
    expect(box.width).toBe(shop.width);
    expect(box.height).toBe(80);
    expect(box.y).toBeGreaterThanOrEqual(shop.y + shop.height);
  });

  it('emit stacks black boxes in declared order and keeps later pools clear of them', async () => {
    const input = graph({
      pools: [
        { id: 'pool_client', name: 'Client', blackBox: true },
        { id: 'pool_shop', name: 'Shop' },
        { id: 'pool_bank', name: 'Bank' },
      ],
      lanes: [
        { id: 'lane_sales', name: 'Sales', order: 0, poolId: 'pool_shop' },
        { id: 'lane_bank', name: 'Tellers', order: 0, poolId: 'pool_bank' },
      ],
      elements: [
        ...graph().elements,
        { id: 'B', type: 'bpmn:Task', name: 'Pay', laneId: 'lane_bank' },
      ],
    });
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(input).graph));
    const { ids, shapes } = await participantShapes(xml);
    expect(ids).toEqual(['Participant_1', 'Participant_2', 'Participant_3']);
    const ys = ids.map((id) => shapes.get(id)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    const bottom = (id: string) => shapes.get(id)!.y + shapes.get(id)!.height;
    expect(bottom('Participant_1')).toBeLessThanOrEqual(shapes.get('Participant_2')!.y);
    expect(bottom('Participant_2')).toBeLessThanOrEqual(shapes.get('Participant_3')!.y);
    const imported = (await importBpmnXml(xml, 'canvas.bpmn')).graph;
    expect(imported.pools?.map((pool) => [pool.name, !!pool.blackBox])).toEqual([
      ['Client', true],
      ['Shop', false],
      ['Bank', false],
    ]);
    expect(imported.elements.find((el) => el.id === 'B')?.laneId).toBe('lane_bank');
  });

  it('a graph round-trips through emit and import with its black box and message flow', async () => {
    const normalized = normalizeRichGraph(graph()).graph;
    const xml = graphToXml(richGraphToRenderGraph(normalized));
    const imported = (await importBpmnXml(xml, 'canvas.bpmn')).graph;
    expect(imported.pools?.map((pool) => [pool.name, !!pool.blackBox])).toEqual([
      ['Shop', false],
      ['Client', true],
    ]);
    expect(imported.elements.map((el) => el.name).sort()).toEqual(['Begin', 'Done', 'Send invoice']);
    const message = imported.flows.find((flow) => flow.kind === 'message')!;
    expect(message.from).toBe('T');
    expect(message.to).toBe(imported.pools?.[1].id);
  });
});

describe('black-box pools: layout', () => {
  it('auto-layout of the fixture validates, and the black box spans the process pool width', async () => {
    const layout = await autoLayoutXml(fixture);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(await validateLayoutXml(layout.xml)).toEqual({ ok: true, issues: [] });
    const { shapes } = await participantShapes(layout.xml);
    const shop = shapes.get('P1')!;
    const box = shapes.get('P2')!;
    expect(box.x).toBe(shop.x);
    expect(box.width).toBe(shop.width);
    expect(box.y).toBeGreaterThanOrEqual(shop.y + shop.height);
  });

  it('auto-layout puts a black box declared first above the process pool', async () => {
    const swapped = fixture.replace(
      '<bpmn:participant id="P1" name="Shop" processRef="Proc1" />\n    <bpmn:participant id="P2" name="Client" />',
      '<bpmn:participant id="P2" name="Client" />\n    <bpmn:participant id="P1" name="Shop" processRef="Proc1" />',
    );
    const layout = await autoLayoutXml(swapped);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(await validateLayoutXml(layout.xml)).toEqual({ ok: true, issues: [] });
    const { shapes } = await participantShapes(layout.xml);
    const shop = shapes.get('P1')!;
    const box = shapes.get('P2')!;
    expect(box.y + box.height).toBeLessThanOrEqual(shop.y);
    expect(box.x).toBe(shop.x);
    expect(box.width).toBe(shop.width);
  });

  it('auto-layout restacks several black boxes among process pools in declared order', async () => {
    // Pinned alpha order for this input: Shop, Client, Bank, Agency.
    const process = (id: string, s: string, t: string, e: string) =>
      `<bpmn:process id="${id}"><bpmn:startEvent id="${s}" /><bpmn:task id="${t}" name="Work" /><bpmn:endEvent id="${e}" />` +
      `<bpmn:sequenceFlow id="${id}a" sourceRef="${s}" targetRef="${t}" /><bpmn:sequenceFlow id="${id}b" sourceRef="${t}" targetRef="${e}" /></bpmn:process>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="C">
    <bpmn:participant id="Shop" name="Shop" processRef="PS" />
    <bpmn:participant id="Bank" name="Bank" processRef="PB" />
    <bpmn:participant id="Client" name="Client" />
    <bpmn:participant id="Agency" name="Agency" />
    <bpmn:messageFlow id="m1" sourceRef="ts" targetRef="Client" />
    <bpmn:messageFlow id="m2" sourceRef="Agency" targetRef="tb" />
  </bpmn:collaboration>
  ${process('PS', 'ss', 'ts', 'es')}${process('PB', 'sb', 'tb', 'eb')}
</bpmn:definitions>`;
    const layout = await autoLayoutXml(xml);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(await validateLayoutXml(layout.xml)).toEqual({ ok: true, issues: [] });
    const { shapes } = await participantShapes(layout.xml);
    const order = ['Shop', 'Bank', 'Client', 'Agency'];
    const ys = order.map((id) => shapes.get(id)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(order.map((id) => shapes.get(id)!.width)).size).toBe(1);
  });

  it('the emitted base geometry of a graph with a black box passes layout validation after auto-layout', async () => {
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph()).graph));
    const layout = await autoLayoutXml(xml);
    expect(layout.ok).toBe(true);
    if (!layout.ok) return;
    expect(await validateLayoutXml(layout.xml)).toEqual({ ok: true, issues: [] });
  });
});
