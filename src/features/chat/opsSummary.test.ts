import { describe, expect, it } from 'vitest';
import type { GraphOp } from '@/lib/graphDiff';
import type { RichGraph, RichGraphElement } from '@/lib/richGraphSchema';
import { describeOps, summarizeOps } from './opsSummary';

function graph(overrides: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: '',
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: 'process_1', name: 'Process', kind: 'process' },
    elements: [],
    flows: [],
    ...overrides,
  };
}

const task = (id: string): RichGraphElement => ({ id, type: 'bpmn:Task', name: id });
const createOp = (id: string): GraphOp => ({ kind: 'create-element', element: task(id) });

describe('summarizeOps', () => {
  it('counts elements and flows', () => {
    const ops: GraphOp[] = [
      createOp('task_a'),
      { kind: 'create-flow', flow: { id: 'flow_1', from: 'task_a', to: 'task_b', kind: 'sequence' } },
    ];
    expect(summarizeOps(ops)).toBe('1 elements added, 1 flow changes');
  });

  it('reports metadata-only changes', () => {
    expect(summarizeOps([])).toBe('metadata-only change');
  });
});

describe('describeOps', () => {
  it('names a lane added outside GraphOp', () => {
    const prev = graph();
    const next = graph({ lanes: [{ id: 'lane_legal', name: 'Legal', order: 0 }] });
    expect(describeOps(prev, next, [])).toContain('Added lane "Legal"');
  });

  it('uses plain kinds and names for elements and connections', () => {
    const review: RichGraphElement = { id: 'task_r', type: 'bpmn:UserTask', name: 'Review' };
    const notify: RichGraphElement = { id: 'task_n', type: 'bpmn:Task', name: 'Notify Legal' };
    const flow = { id: 'flow_1', from: 'task_r', to: 'task_n', kind: 'sequence' as const };
    const prev = graph({ elements: [review] });
    const next = graph({ elements: [review, notify], flows: [flow] });
    expect(
      describeOps(prev, next, [
        { kind: 'create-element', element: notify },
        { kind: 'create-flow', flow },
      ]),
    ).toEqual(['Added step "Notify Legal"', 'Added connection from "Review" to "Notify Legal"']);
  });

  it('caps the list and counts the rest', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `task_${i}`);
    const next = graph({ elements: ids.map(task) });
    const details = describeOps(graph(), next, ids.map(createOp));
    expect(details).toHaveLength(9);
    expect(details[8]).toBe('+2 more changes');
  });
});
