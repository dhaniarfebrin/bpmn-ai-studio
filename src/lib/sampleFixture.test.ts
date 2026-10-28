import { describe, expect, it } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import { normalizeRichGraph } from './richGraphNormalize';
import { validateGraphSemantics } from './semanticValidate';
import sampleXml from './fixtures/sample.bpmn?raw';

describe('Explore sample fixture', () => {
  it('imports and validates without warnings', async () => {
    const { graph, warnings, skipped } = await importBpmnXml(sampleXml);
    expect(skipped).toEqual([]);
    expect(warnings).toEqual([]);
    const normalized = normalizeRichGraph(graph);
    expect(normalized.warnings).toEqual([]);
    expect(validateGraphSemantics(normalized.graph)).toEqual([]);
  });

  it('includes a data object', async () => {
    const { graph } = await importBpmnXml(sampleXml);
    expect(graph.elements.some((e) => e.type === 'bpmn:DataObjectReference')).toBe(true);
  });

  it('shows lanes, a gateway and a timer boundary', async () => {
    const { graph } = await importBpmnXml(sampleXml);
    expect((graph.lanes ?? []).length).toBeGreaterThanOrEqual(2);
    expect(graph.elements.some((e) => e.type === 'bpmn:ExclusiveGateway')).toBe(true);
    expect(
      graph.elements.some((e) => e.type === 'bpmn:BoundaryEvent' && e.timer?.value),
    ).toBe(true);
  });
});
