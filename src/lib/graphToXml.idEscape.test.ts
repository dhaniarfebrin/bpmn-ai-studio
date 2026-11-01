// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { parseRichGraph } from './richGraphParse';
import { richGraphToRenderGraph } from './richGraphToRender';
import { createModdle } from './bpmnModdle';

// A model-chosen id that tries to close its own attribute and add an engine attribute.
const evil = 't1" camunda:class="com.evil.Payload';

const reply = JSON.stringify({
  version: 1,
  description: 'x',
  meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
  process: { id: 'p', name: 'P', kind: 'process' },
  elements: [
    { id: 's', type: 'bpmn:StartEvent', name: 'S' },
    { id: evil, type: 'bpmn:ServiceTask', name: 'T' },
    { id: 'b', type: 'bpmn:BoundaryEvent', name: 'B', attachedTo: evil, eventDefinition: 'timer' },
    { id: 'e', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'f1', from: 's', to: evil, kind: 'sequence', default: true },
    { id: 'f2', from: evil, to: 'e', kind: 'sequence' },
  ],
});

describe('graphToXml id escaping', () => {
  const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(parseRichGraph(reply)).graph));

  it('writes a hostile id as an attribute value, never as new attributes', () => {
    expect(xml).not.toMatch(/" camunda:class=/);
    expect(xml).toContain('id="t1&quot; camunda:class=&quot;com.evil.Payload"');
    expect(xml).toContain('sourceRef="t1&quot; camunda:class=&quot;com.evil.Payload"');
    expect(xml).toContain('attachedToRef="t1&quot; camunda:class=&quot;com.evil.Payload"');
  });

  it('does not turn into an engine attribute when moddle reads it back', async () => {
    const { warnings } = await createModdle('c7').fromXML(xml);
    const messages = ((warnings ?? []) as { message: string }[]).map((w) => w.message);
    expect(messages.filter((m) => /unknown attribute/i.test(m))).toEqual([]);
  });
});
