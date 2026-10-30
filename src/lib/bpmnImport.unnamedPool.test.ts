import { describe, expect, it } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { validateGraphSemantics } from './semanticValidate';

// A pool drawn on the canvas and never labelled: no participant name, empty process.
const unnamedPool = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_1">
  <bpmn:collaboration id="Collab_1">
    <bpmn:participant id="Part_1" name="Leave" processRef="Process_1" />
    <bpmn:participant id="Part_manual" processRef="Process_manual" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1"><bpmn:startEvent id="S1" /></bpmn:process>
  <bpmn:process id="Process_manual" isExecutable="false" />
</bpmn:definitions>`;

describe('importBpmnXml unnamed participant', () => {
  it('imports an empty pool name and lane name, not the process id', async () => {
    const { graph, warnings } = await importBpmnXml(unnamedPool, 'live.bpmn');
    expect(graph.pools?.map((pool) => pool.name)).toEqual(['Leave', '']);
    const lane = graph.lanes?.find((l) => l.poolId === 'Part_manual');
    expect(lane?.name).toBe('');
    expect(JSON.stringify(graph.lanes)).not.toContain('Process_manual');
    expect(graph.pools?.map((pool) => pool.processId)).toEqual(['Process_1', 'Process_manual']);
    expect(warnings).toContain('pool Part_manual had no lanes; added Lane_Part_manual');
  });

  it('survives normalize, validation and XML export', async () => {
    const { graph } = await importBpmnXml(unnamedPool, 'live.bpmn');
    const normalized = normalizeRichGraph(structuredClone(graph)).graph;
    expect(validateGraphSemantics(normalized).filter((i) => i.severity === 'error')).toEqual([]);
    const xml = graphToXml(richGraphToRenderGraph(normalized));
    expect(xml.match(/<bpmn:participant /g)).toHaveLength(2);
    // The process keeps its id, and the id does not leak into a name.
    expect(xml).toContain('processRef="Process_manual"');
    expect(xml).not.toContain('name="Process_manual"');
  });

  it('keeps pool and lane names empty through render and re-import', async () => {
    const { graph } = await importBpmnXml(unnamedPool, 'live.bpmn');
    const normalized = normalizeRichGraph(structuredClone(graph)).graph;
    const xml = graphToXml(richGraphToRenderGraph(normalized));
    const again = (await importBpmnXml(xml, 'canvas.bpmn')).graph;
    expect(again.pools?.map((pool) => pool.name)).toEqual(['Leave', '']);
    expect(again.lanes?.find((l) => l.id === 'Lane_Part_manual')?.name).toBe('');
  });

  it('an unnamed first participant keeps the file name as process name', async () => {
    const xml = unnamedPool.replace('name="Leave" ', '');
    const { graph } = await importBpmnXml(xml, 'live.bpmn');
    expect(graph.process.name).toBe('live');
  });
});
