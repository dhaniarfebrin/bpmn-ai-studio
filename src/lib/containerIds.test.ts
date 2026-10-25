import { describe, expect, it } from 'vitest';
import { alignContainerIds } from './containerIds';
import type { RichGraph } from './richGraphSchema';

function graph(overrides: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'collaboration' },
    elements: [
      { id: 'task_a', type: 'bpmn:Task', name: 'A' },
      { id: 'task_b', type: 'bpmn:Task', name: 'B' },
    ],
    flows: [{ id: 'flow_1', from: 'task_a', to: 'task_b', kind: 'message' }],
    ...overrides,
  };
}

describe('alignContainerIds', () => {
  it('maps renderer participant ids back to reference pool ids', () => {
    const reference = graph({
      pools: [
        { id: 'pool_a', name: 'Customer' },
        { id: 'pool_b', name: 'Supplier' },
      ],
      lanes: [
        { id: 'Lane_pool_a', name: 'Customer', order: 0, poolId: 'pool_a' },
        { id: 'Lane_pool_b', name: 'Supplier', order: 0, poolId: 'pool_b' },
      ],
    });
    const imported = graph({
      process: { id: 'Process_1', name: 'Process', kind: 'collaboration' },
      pools: [
        { id: 'Participant_1', name: 'Customer' },
        { id: 'Participant_2', name: 'Supplier' },
      ],
      lanes: [
        { id: 'Lane_pool_a', name: 'Customer', order: 0, poolId: 'Participant_1' },
        { id: 'Lane_pool_b', name: 'Supplier', order: 0, poolId: 'Participant_2' },
      ],
      flows: [
        { id: 'flow_1', from: 'task_a', to: 'task_b', kind: 'sequence' },
        { id: 'flow_2', from: 'Participant_1', to: 'Participant_2', kind: 'message' },
      ],
    });

    const aligned = alignContainerIds(imported, reference);
    expect(aligned.process.id).toBe('process_1');
    expect(aligned.pools?.map((pool) => pool.id)).toEqual(['pool_a', 'pool_b']);
    expect(aligned.lanes?.map((lane) => lane.poolId)).toEqual(['pool_a', 'pool_b']);
    expect(aligned.flows.map((flow) => flow.from)).toEqual(['task_a', 'pool_a']);
    expect(aligned.flows.map((flow) => flow.to)).toEqual(['task_b', 'pool_b']);
  });

  it('leaves ambiguous names alone', () => {
    const reference = graph({
      pools: [
        { id: 'pool_a', name: 'Team' },
        { id: 'pool_b', name: 'Team' },
      ],
    });
    const imported = graph({ pools: [{ id: 'Participant_1', name: 'Team' }] });
    expect(alignContainerIds(imported, reference).pools?.[0].id).toBe('Participant_1');
  });

  it('does not overwrite an id that is already taken', () => {
    const reference = graph({ pools: [{ id: 'task_a', name: 'Customer' }] });
    const imported = graph({
      pools: [
        { id: 'Participant_1', name: 'Customer' },
        { id: 'Participant_2', name: 'Other' },
      ],
    });
    expect(alignContainerIds(imported, reference).pools?.[0].id).toBe('Participant_1');
  });

  it('returns the same graph when nothing matches', () => {
    const imported = graph({ pools: [{ id: 'Participant_1', name: 'Unknown' }] });
    expect(alignContainerIds(imported, graph()).pools?.[0].id).toBe('Participant_1');
  });
});
