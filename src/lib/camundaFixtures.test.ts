import { describe, expect, it } from 'vitest';
import { BpmnModdle } from 'bpmn-moddle';
import camundaDescriptor from 'camunda-bpmn-moddle/resources/camunda.json';
import zeebeDescriptor from 'zeebe-bpmn-moddle/resources/zeebe.json';

const loadFixtures = (glob: Record<string, string>) =>
  Object.entries(glob).map(([path, xml]) => [path.split('/').pop() as string, xml] as const);

const c7 = loadFixtures(
  import.meta.glob('./fixtures/camunda/c7/*.bpmn', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
);
const c8 = loadFixtures(
  import.meta.glob('./fixtures/camunda/c8/*.bpmn', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
);

async function parse(xml: string, extension: Record<string, object>) {
  const { warnings } = await new BpmnModdle(extension).fromXML(xml);
  return warnings ?? [];
}

describe('Camunda fixtures', () => {
  it('finds fixtures for both engines', () => {
    expect(c7.length).toBeGreaterThan(0);
    expect(c8.length).toBeGreaterThan(0);
  });

  it.each(c7)('c7/%s parses without warnings', async (_name, xml) => {
    expect(await parse(xml, { camunda: camundaDescriptor })).toEqual([]);
  });

  it.each(c8)('c8/%s parses without warnings', async (_name, xml) => {
    expect(await parse(xml, { zeebe: zeebeDescriptor })).toEqual([]);
  });
});
