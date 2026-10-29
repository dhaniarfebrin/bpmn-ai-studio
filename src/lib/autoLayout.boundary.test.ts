// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { graphToXml } from './graphToXml';
import { layoutQuality } from './layoutQuality';
import { validateLayoutXml } from './layoutValidate';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

// The step r in the upper lane carries a timer; the flow into it comes from the lower lane. The
// library docks that flow at the bottom middle of r, where it also puts the timer, and gives up.
const graph = RichGraph.parse({
  version: 1,
  description: 'boundary dock',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  lanes: [
    { id: 'up', name: 'Up', order: 0 },
    { id: 'low', name: 'Low', order: 1 },
  ],
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Start', laneId: 'low' },
    { id: 'split', type: 'bpmn:ExclusiveGateway', name: 'Which?', laneId: 'low' },
    { id: 'a', type: 'bpmn:Task', name: 'A', laneId: 'up' },
    { id: 'b', type: 'bpmn:Task', name: 'B', laneId: 'low' },
    { id: 'c', type: 'bpmn:Task', name: 'C', laneId: 'low' },
    { id: 'r', type: 'bpmn:Task', name: 'R', laneId: 'up' },
    { id: 'join', type: 'bpmn:ExclusiveGateway', name: 'Join', laneId: 'low' },
    { id: 'last', type: 'bpmn:Task', name: 'Last', laneId: 'up' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'End', laneId: 'up' },
    { id: 'late', type: 'bpmn:BoundaryEvent', name: 'Late', laneId: 'up', attachedTo: 'r', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' } },
    { id: 'timedOut', type: 'bpmn:EndEvent', name: 'Timed out', laneId: 'up' },
  ],
  flows: [
    { id: 'f1', from: 'start', to: 'split' },
    { id: 'f2', from: 'split', to: 'a', label: 'x' },
    { id: 'f3', from: 'a', to: 'join' },
    { id: 'f4', from: 'split', to: 'b', label: 'y' },
    { id: 'f5', from: 'b', to: 'join' },
    { id: 'f6', from: 'split', to: 'c', default: true },
    { id: 'f7', from: 'c', to: 'r' },
    { id: 'f8', from: 'r', to: 'join' },
    { id: 'f9', from: 'join', to: 'last' },
    { id: 'f10', from: 'last', to: 'end' },
    { id: 'f11', from: 'late', to: 'timedOut' },
  ],
});

describe('autoLayoutXml with a boundary event under a docking flow', () => {
  it('lays the diagram out instead of failing, and keeps the timer a timer', async () => {
    const result = await autoLayoutXml(graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph)));
    expect(result.ok ? 'ok' : result.error).toBe('ok');
    if (!result.ok) return;
    expect((await validateLayoutXml(result.xml)).issues).toEqual([]);
    expect((await layoutQuality(result.xml)).defects).toEqual([]);
    expect(result.xml).toContain('timerEventDefinition');
    expect(result.xml).not.toContain('scalationEventDefinition');
  });
});
