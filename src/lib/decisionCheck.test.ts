import { describe, expect, it } from 'vitest';
import { decisionsInStepLane } from './decisionCheck';
import draft from './fixtures/ftth-draft.json';
import { RichGraph } from './richGraphSchema';

type El = RichGraph['elements'][number];

const lanesOf = (graph: RichGraph) => Object.fromEntries(graph.elements.map((e) => [e.id, e.laneId]));

/** `work` (lane_b) -> `gw` (lane_a) -> two tasks; `keep` holds lane_a unless a case drops it. */
function graph(elements: El[] = [], flows: [string, string][] = [], drop: string[] = []): RichGraph {
  const base: El[] = [
    { id: 'keep', type: 'bpmn:UserTask', name: 'Keep', laneId: 'lane_a' },
    { id: 'work', type: 'bpmn:UserTask', name: 'Work', laneId: 'lane_b' },
    { id: 'gw', type: 'bpmn:ExclusiveGateway', name: 'OK?', laneId: 'lane_a' },
    { id: 'yes', type: 'bpmn:UserTask', name: 'Yes', laneId: 'lane_b' },
    { id: 'no', type: 'bpmn:UserTask', name: 'No', laneId: 'lane_b' },
  ];
  const byId = new Map([...base, ...elements].map((e) => [e.id, e]));
  drop.forEach((id) => byId.delete(id));
  return RichGraph.parse({
    version: 1,
    description: 'Decision lanes',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    pools: [
      { id: 'pool_1', name: 'One' },
      { id: 'pool_2', name: 'Two' },
    ],
    lanes: [
      { id: 'lane_a', order: 0, name: 'A', poolId: 'pool_1' },
      { id: 'lane_b', order: 1, name: 'B', poolId: 'pool_1' },
      { id: 'lane_c', order: 2, name: 'C', poolId: 'pool_1' },
      { id: 'lane_other', order: 3, name: 'Other', poolId: 'pool_2' },
    ],
    elements: [...byId.values()],
    flows: ([['work', 'gw'], ['gw', 'yes'], ['gw', 'no'], ...flows] as [string, string][]).map(([from, to], i) => ({
      id: `flow_${i}`,
      from,
      to,
      kind: 'sequence',
    })),
  });
}

describe('decisionsInStepLane', () => {
  it('moves the four misplaced decisions of a saved draft to the lane of their step', () => {
    const before = RichGraph.parse(draft);
    const snapshot = structuredClone(before);
    const after = decisionsInStepLane(before);
    const moved = after.elements.filter((e, i) => e.laneId !== before.elements[i]!.laneId);
    expect(Object.fromEntries(moved.map((e) => [e.id, e.laneId]))).toEqual({
      gw_survey_feasible: 'lane_engineering',
      gw_qa_pass: 'lane_qa',
      gw_test_pass: 'lane_qa',
      gw_service_inventory_recorded: 'lane_oss',
    });
    expect(after).toEqual({ ...before, elements: before.elements.map((e) => ({ ...e, laneId: lanesOf(after)[e.id] })) });
    expect(before).toEqual(snapshot);
    expect(decisionsInStepLane(after)).toEqual(after);
  });

  it('moves an inclusive decision too', () => {
    const inclusive = graph([{ id: 'gw', type: 'bpmn:InclusiveGateway', name: 'Which?', laneId: 'lane_a' }]);
    expect(lanesOf(decisionsInStepLane(inclusive)).gw).toBe('lane_b');
  });

  const task = (id: string, laneId?: string): El => ({ id, type: 'bpmn:UserTask', name: id, laneId });
  const gateway = (type: El['type'], laneId?: string): El => ({ id: 'gw', type, name: 'G', laneId });

  it.each<[string, RichGraph]>([
    ['a parallel gateway', graph([gateway('bpmn:ParallelGateway', 'lane_a')])],
    ['an event-based gateway', graph([gateway('bpmn:EventBasedGateway', 'lane_a')])],
    ['a merge gateway', { ...graph(), flows: graph().flows.filter((f) => f.to !== 'no') }],
    ['no incoming flow', { ...graph(), flows: graph().flows.filter((f) => f.to !== 'gw') }],
    ['an event as source', graph([{ id: 'work', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', laneId: 'lane_b' }])],
    ['a gateway as source', graph([{ id: 'work', type: 'bpmn:ParallelGateway', name: '', laneId: 'lane_b' }])],
    ['sources in several lanes', graph([task('other', 'lane_c')], [['other', 'gw']])],
    ['a gateway without a lane', graph([gateway('bpmn:ExclusiveGateway')])],
    ['a source without a lane', graph([task('work')])],
    ['a source in another pool', graph([task('work', 'lane_other')])],
    ['a lane that would be left empty', graph([], [], ['keep'])],
  ])('leaves %s alone', (_name, input) => {
    expect(decisionsInStepLane(input)).toEqual(input);
  });

  it('never empties a lane with two decisions together', () => {
    const two = graph(
      [{ id: 'gw_2', type: 'bpmn:ExclusiveGateway', name: 'Again?', laneId: 'lane_a' }],
      [
        ['yes', 'gw_2'],
        ['gw_2', 'work'],
        ['gw_2', 'no'],
      ],
      ['keep'],
    );
    const lanes = lanesOf(decisionsInStepLane(two));
    expect([lanes.gw, lanes.gw_2]).toEqual(['lane_b', 'lane_a']);
  });
});
