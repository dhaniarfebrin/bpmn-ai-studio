// @vitest-environment node
import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

// A split, a join, an event with a definition, a looped task, a boundary event and a
// subprocess: every flow node lists its sequence flows the way bpmn-js writes them.
const graph = RichGraph.parse({
  version: 1,
  description: 'flow refs',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Order', eventDefinition: 'message' },
    { id: 'gw', type: 'bpmn:ExclusiveGateway', name: 'Ok?' },
    { id: 'a', type: 'bpmn:UserTask', name: 'Check', loop: { type: 'standard' } },
    { id: 'b', type: 'bpmn:Task', name: 'Reject' },
    { id: 'timer', type: 'bpmn:BoundaryEvent', name: 'Late', attachedTo: 'a', eventDefinition: 'timer' },
    { id: 'sp', type: 'bpmn:SubProcess', name: 'Ship' },
    { id: 'sp_s', type: 'bpmn:StartEvent', name: 'In', subprocessId: 'sp' },
    { id: 'sp_e', type: 'bpmn:EndEvent', name: 'Out', subprocessId: 'sp' },
    { id: 'join', type: 'bpmn:ExclusiveGateway', name: '' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'Done' },
    { id: 'note', type: 'bpmn:TextAnnotation', name: '', text: 'Note' },
    { id: 'G', type: 'bpmn:Group', name: 'Checks' },
  ],
  flows: [
    { id: 'f1', from: 'start', to: 'gw' },
    { id: 'f2', from: 'gw', to: 'a', label: 'Yes' },
    { id: 'f3', from: 'gw', to: 'b', label: 'No' },
    { id: 'f4', from: 'a', to: 'sp' },
    { id: 'f5', from: 'timer', to: 'join' },
    { id: 'f6', from: 'b', to: 'join' },
    { id: 'f7', from: 'sp', to: 'join' },
    { id: 'f8', from: 'join', to: 'end' },
    { id: 'c1', from: 'sp_s', to: 'sp_e' },
    { id: 'n1', from: 'note', to: 'a', kind: 'association' },
  ],
});

const ids = (value: unknown) => ((value as ModdleElement[] | undefined) ?? []).map((flow) => flow.id).sort();

describe('graphToXml incoming/outgoing refs', () => {
  it('lists every sequence flow on both ends and keeps the rest of each element', async () => {
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
    const { rootElement, warnings } = await new BpmnModdle().fromXML(xml);
    expect(warnings).toEqual([]);
    const all = new Map<string, ModdleElement>();
    const walk = (els: ModdleElement[]) => {
      for (const el of els) {
        all.set(el.id as string, el);
        walk((el.flowElements as ModdleElement[] | undefined) ?? []);
      }
    };
    walk(((rootElement.rootElements as ModdleElement[]) ?? []).flatMap((root) => (root.flowElements as ModdleElement[] | undefined) ?? []));
    const sequence = [...all.values()].filter((el) => el.$type === 'bpmn:SequenceFlow');
    expect(sequence.length).toBe(9);
    for (const el of all.values()) {
      if (el.$type === 'bpmn:SequenceFlow') continue;
      expect(ids(el.incoming), `${el.id} incoming`).toEqual(sequence.filter((f) => (f.targetRef as ModdleElement).id === el.id).map((f) => f.id).sort());
      expect(ids(el.outgoing), `${el.id} outgoing`).toEqual(sequence.filter((f) => (f.sourceRef as ModdleElement).id === el.id).map((f) => f.id).sort());
    }
    expect(ids(all.get('gw')?.outgoing)).toEqual(['f2', 'f3']);
    expect(ids(all.get('join')?.incoming)).toEqual(['f5', 'f6', 'f7']);
    expect((all.get('start')?.eventDefinitions as ModdleElement[]).length).toBe(1);
    expect((all.get('timer')?.eventDefinitions as ModdleElement[]).length).toBe(1);
    expect(all.get('a')?.loopCharacteristics).toBeTruthy();
    expect((all.get('sp')?.flowElements as ModdleElement[]).length).toBe(3);
  });
});
