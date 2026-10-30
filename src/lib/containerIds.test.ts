import { describe, expect, it } from 'vitest';
import { alignContainerIds, reservedIds, resolveContainerIds } from './containerIds';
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

describe('alignContainerIds with ids the renderer keeps', () => {
  it('leaves a pool the reference knows by id alone, with its real process id', () => {
    const reference = graph({ pools: [{ id: 'pool_a', name: 'Customer', processId: 'loan_process' }] });
    const imported = graph({ pools: [{ id: 'pool_a', name: 'Customer', processId: 'loan_process' }] });
    expect(alignContainerIds(imported, reference)).toBe(imported);
  });

  it('does not match by name a pool whose id the reference has, and keeps both pools of one name', () => {
    const reference = graph({ pools: [{ id: 'pool_a', name: 'Team' }, { id: 'pool_b', name: 'Team' }] });
    const imported = graph({ pools: [{ id: 'pool_a', name: 'Team' }, { id: 'pool_b', name: 'Team' }] });
    expect(alignContainerIds(imported, reference).pools?.map((pool) => pool.id)).toEqual(['pool_a', 'pool_b']);
  });

  it('matches by name only a pool the reference does not know by id, and only among the unmatched', () => {
    const reference = graph({ pools: [{ id: 'pool_a', name: 'Team' }, { id: 'pool_b', name: 'Team' }] });
    // pool_a is known by id; the other `Team` is the only unmatched pool on both sides.
    const imported = graph({ pools: [{ id: 'pool_a', name: 'Team' }, { id: 'Participant_2', name: 'Team' }] });
    expect(alignContainerIds(imported, reference).pools?.map((pool) => pool.id)).toEqual(['pool_a', 'pool_b']);
  });

  it('takes the real process id back from the reference over a positional one, never the other way', () => {
    const reference = graph({ pools: [{ id: 'pool_a', name: 'A', processId: 'loan_process' }] });
    const positional = graph({ pools: [{ id: 'pool_a', name: 'A', processId: 'Process_1' }] });
    expect(alignContainerIds(positional, reference).pools?.[0].processId).toBe('loan_process');
    const real = graph({ pools: [{ id: 'pool_a', name: 'A', processId: 'other_process' }] });
    expect(alignContainerIds(real, reference).pools?.[0].processId).toBe('other_process');
    const positionalRef = graph({ pools: [{ id: 'pool_a', name: 'A', processId: 'Process_1' }] });
    expect(alignContainerIds(real, positionalRef).pools?.[0].processId).toBe('other_process');
  });

  it('does the same for the process of a graph without pool', () => {
    const reference = graph({ process: { id: 'p', name: 'P', kind: 'process', processId: 'loan_process' } });
    const imported = graph({ process: { id: 'Process_1', name: 'P', kind: 'process', processId: 'Process_1' } });
    const aligned = alignContainerIds(imported, reference);
    expect(aligned.process).toMatchObject({ id: 'p', processId: 'loan_process' });
  });
});

describe('resolveContainerIds', () => {
  const pools = (...ids: [string, string?][]) =>
    ids.map(([id, processId], i) => ({ id, name: `Pool ${i}`, ...(processId ? { processId } : {}) }));

  it('keeps the pool id and the process id, and notes nothing', () => {
    const ids = resolveContainerIds(graph({ pools: pools(['pool_a', 'loan_process'], ['pool_b', 'order_process']) }));
    expect(ids.participants).toEqual(['pool_a', 'pool_b']);
    expect(ids.processes).toEqual(['loan_process', 'order_process']);
    expect(ids.notes).toEqual([]);
  });

  it('derives the id of a process that has none from its participant, so it does not follow the position', () => {
    const forward = resolveContainerIds(graph({ pools: pools(['pool_a'], ['pool_b']) }));
    const reversed = resolveContainerIds(graph({ pools: pools(['pool_b'], ['pool_a']) }));
    expect(forward.processes).toEqual(['Process_pool_a', 'Process_pool_b']);
    expect(reversed.processes).toEqual(['Process_pool_b', 'Process_pool_a']);
    expect(forward.notes).toEqual([]);
  });

  it('gives a black box a participant and no process', () => {
    const ids = resolveContainerIds(graph({ pools: [{ id: 'pool_a', name: 'A' }, { id: 'pool_box', name: 'Box', blackBox: true }] }));
    expect(ids.processes).toEqual(['Process_pool_a', undefined]);
    expect(ids.participants).toEqual(['pool_a', 'pool_box']);
  });

  it('a graph without pool keeps Process_1 unless the process has an id', () => {
    expect(resolveContainerIds(graph({ pools: undefined })).process).toBe('Process_1');
    const named = graph({ pools: undefined, process: { id: 'p', name: 'P', kind: 'process', processId: 'loan_process' } });
    expect(resolveContainerIds(named).process).toBe('loan_process');
  });

  it('the first process pool takes the id of the process the graph had before it had pools', () => {
    const grown = graph({
      pools: [{ id: 'pool_box', name: 'Box', blackBox: true }, { id: 'pool_a', name: 'A' }],
      process: { id: 'p', name: 'P', kind: 'collaboration', processId: 'loan_process' },
    });
    const ids = resolveContainerIds(grown);
    expect(ids.processes).toEqual([undefined, 'loan_process']);
    expect(ids.process).toBe('loan_process');
  });

  it('writes a missing, invalid or taken id under another one and says so', () => {
    const ids = resolveContainerIds(
      graph({
        // `task_a` is an element, `Msg` a root element, `bad id` is not an XML name.
        pools: [
          { id: 'task_a', name: 'A', processId: 'bad process' },
          { id: 'bad id', name: 'B', processId: 'Msg' },
          { id: 'pool_c', name: 'C', processId: 'pool_c' },
        ],
        definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg' }] },
      }),
    );
    expect(ids.participants).toEqual(['task_a_2', 'bad_id', 'pool_c_2']);
    expect(ids.processes).toEqual(['Process_task_a_2', 'Process_bad_id', 'pool_c']);
    expect(ids.notes).toEqual([
      'pool task_a: id is already used by another element, participant written as "task_a_2"',
      'pool task_a: process id "bad process" is not a valid XML id, written as "Process_task_a_2"',
      'pool bad id: id is not a valid XML id, participant written as "bad_id"',
      'pool bad id: process id "Msg" is already used by another element, written as "Process_bad_id"',
      'pool pool_c: id is already used by another element, participant written as "pool_c_2"',
    ]);
  });

  it('reservedIds names process ids and root ids, so no element, flow, lane or pool takes them', () => {
    const reserved = reservedIds(
      graph({
        pools: [{ id: 'pool_a', name: 'A', processId: 'loan_process' }],
        process: { id: 'p', name: 'P', kind: 'collaboration', processId: 'x_process' },
        definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg' }] },
      }),
    );
    expect([...reserved].sort()).toEqual(['Msg', 'loan_process', 'x_process']);
  });
});
