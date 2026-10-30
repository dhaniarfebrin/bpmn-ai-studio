import { describe, expect, it } from 'vitest';
import { containerEngineChanged, diffGraphs, sameContainerStructure, sameContainers, sameEditableContent } from './graphDiff';
import { mergeOpaque } from './extMerge';
import { RichGraph } from './richGraphSchema';

const now = '2026-01-01T00:00:00.000Z';

const base = (): RichGraph =>
  RichGraph.parse({
    version: 1,
    description: 'Order',
    meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
    process: { id: 'P', name: 'Order', kind: 'collaboration' },
    pools: [{ id: 'Pool_A', name: 'Shop', processId: 'Process_A', processExt: { attrs: { 'camunda:historyTimeToLive': '180' } } }],
    lanes: [{ id: 'L1', name: 'Clerk', order: 0, poolId: 'Pool_A' }],
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L1' },
      { id: 'T', type: 'bpmn:ServiceTask', name: 'Pay', laneId: 'L1', ext: { attrs: { 'camunda:topic': 'pay' } } },
      { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L1' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'T', kind: 'sequence', ext: { props: { isImmediate: true } } },
      { id: 'F2', from: 'T', to: 'E', kind: 'sequence' },
    ],
    target: 'c7',
  });

const withTask = (graph: RichGraph, patch: object): RichGraph => ({
  ...graph,
  elements: graph.elements.map((element) => (element.id === 'T' ? { ...element, ...patch } : element)),
});

describe('diffGraphs: engine data', () => {
  it('reports an element whose ext changed, with the ext as patch', () => {
    const next = withTask(base(), { ext: { attrs: { 'camunda:topic': 'refund' } } });
    const { ops, containersChanged } = diffGraphs(base(), next);
    expect(ops).toEqual([{ kind: 'update-element', id: 'T', patch: { ext: { attrs: { 'camunda:topic': 'refund' } } } }]);
    expect(containersChanged).toBe(false);
  });

  it('reports an ext that was dropped and a flow ext that changed', () => {
    const dropped = diffGraphs(base(), withTask(base(), { ext: undefined })).ops;
    expect(dropped).toEqual([{ kind: 'update-element', id: 'T', patch: { ext: undefined } }]);
    const next = base();
    next.flows[0].ext = { props: { isImmediate: false } };
    expect(diffGraphs(base(), next).ops.map((op) => op.kind === 'update-flow' && op.id)).toEqual(['F1']);
  });

  it('does not see an empty ext as a change', () => {
    expect(diffGraphs(base(), withTask(base(), { ext: { attrs: { 'camunda:topic': 'pay' }, nested: {}, extensions: [] } })).ops).toEqual([]);
    expect(diffGraphs(withTask(base(), { ext: undefined }), withTask(base(), { ext: {} })).ops).toEqual([]);
  });

  it('does not see engine data that a merge gave back as a change', () => {
    const prev = base();
    const fromModel = RichGraph.parse(JSON.parse(JSON.stringify({ ...prev, pools: [{ id: 'Pool_A', name: 'Shop' }] })));
    delete fromModel.elements[1].ext;
    const { graph } = mergeOpaque(prev, fromModel);
    expect(diffGraphs(prev, graph)).toMatchObject({ ops: [], containersChanged: false });
    expect(sameEditableContent(prev, graph)).toBe(true);
  });
});

describe('containers: engine data and process ids', () => {
  it('counts a changed process id as a container change that moves nothing', () => {
    const next = base();
    next.pools![0].processId = 'Process_B';
    expect(sameContainers(base(), next)).toBe(false);
    expect(sameContainerStructure(base(), next)).toBe(false);
    expect(diffGraphs(base(), next).containersChanged).toBe(true);
  });

  it('counts the ids of a lone process too', () => {
    const lone = (processId: string) =>
      RichGraph.parse({
        version: 1,
        description: 'x',
        meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
        process: { id: 'P', name: 'P', kind: 'process', processId },
        elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
        flows: [],
      });
    expect(sameContainers(lone('a'), lone('a'))).toBe(true);
    expect(sameContainers(lone('a'), lone('b'))).toBe(false);
  });

  it('counts a change of the engine data of a pool, process, lane or definitions', () => {
    const processExt = base();
    processExt.pools![0].processExt = { attrs: { 'camunda:historyTimeToLive': '90' } };
    const lane = base();
    lane.lanes![0].ext = { attrs: { 'camunda:x': '1' } };
    const roots = { ...base(), definitions: { roots: [{ $type: 'bpmn:Message', id: 'M', name: 'm' }] } };
    for (const next of [processExt, lane, roots]) {
      expect(containerEngineChanged(base(), next)).toBe(true);
      expect(diffGraphs(base(), next).containersChanged).toBe(true);
      // Nothing moves, so hand-placed shapes may stay.
      expect(sameContainerStructure(base(), next)).toBe(false);
    }
    expect(containerEngineChanged(base(), base())).toBe(false);
  });

  it('keeps names out of the structure key but not the engine data, so positions still restore after a rename', () => {
    const renamed = base();
    renamed.pools![0].name = 'Store';
    expect(sameContainers(base(), renamed)).toBe(false);
    expect(sameContainerStructure(base(), renamed)).toBe(true);
  });
});

describe('sameEditableContent: engine data', () => {
  it('is not "no change" when only the engine data differs', () => {
    expect(sameEditableContent(base(), withTask(base(), { ext: { attrs: { 'camunda:topic': 'refund' } } }))).toBe(false);
    expect(sameEditableContent(base(), withTask(base(), { ext: undefined }))).toBe(false);
    const roots = { ...base(), definitions: { roots: [{ $type: 'bpmn:Message', id: 'M', name: 'm' }] } };
    expect(sameEditableContent(base(), roots)).toBe(false);
    const pool = base();
    pool.pools![0].processExt = undefined;
    expect(sameEditableContent(base(), pool)).toBe(false);
  });

  it('is still "no change" for the same data in another key order, and ignores the summary', () => {
    const next = withTask(base(), { ext: { nested: {}, attrs: { 'camunda:topic': 'pay' } } });
    expect(sameEditableContent(base(), { ...next, description: 'Another summary' })).toBe(true);
  });
});
