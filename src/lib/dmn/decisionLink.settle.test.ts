import { describe, expect, it } from 'vitest';
import type { ExecutionTarget } from '../bpmnModdle';
import type { RichGraph } from '../richGraphSchema';
import { settleGraph } from '../settleGraph';
import { linkDecision, linkIssues, readLink } from './decisionLink';

const stamp = '2026-01-01T00:00:00.000Z';

// A Business Rule Task whose id a message also uses: the settle gives the task another id.
function graph(target: ExecutionTarget): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: 'p', editHistory: [] },
    process: { id: 'Process_1', name: 'P', kind: 'process' },
    ...(target === 'none' ? {} : { target }),
    lanes: [{ id: 'L1', name: 'Staff', order: 0 }],
    messages: [{ id: 'rule', name: 'Rule request' }],
    elements: [{ id: 'rule', type: 'bpmn:BusinessRuleTask', name: 'Decide', laneId: 'L1' }],
    flows: [],
  };
}

describe.each(['none', 'c7', 'c8'] as const)('a renamed Business Rule Task (%s)', (target) => {
  const decision = { id: 'credit', name: 'Credit' };

  it('keeps its decision link on the task under the new id', () => {
    const linked = linkDecision(graph(target), 'rule', { decisionId: decision.id, decision });
    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    const before = readLink(linked.graph.elements[0], target);
    const settled = settleGraph(linked.graph);
    const task = settled.graph.elements[0];
    expect(task.id).toBe('rule_2');
    expect(settled.renamed).toBe(true);
    // The link is on the element (its `ext`), so it moves with the id and reads the same.
    expect(readLink(task, target)).toEqual(before);
    expect(readLink(task, target)?.decisionId).toBe('credit');
    expect(linkIssues(settled.graph, [decision])).toEqual([]);
  });

  it('settles an already settled linked graph without another change', () => {
    const linked = linkDecision(graph(target), 'rule', { decisionId: decision.id, decision });
    if (!linked.ok) throw new Error('link failed');
    const once = settleGraph(linked.graph).graph;
    const twice = settleGraph(once);
    expect(twice.renamed).toBe(false);
    expect(twice.graph).toEqual(once);
  });
});
