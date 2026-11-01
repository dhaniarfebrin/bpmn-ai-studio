import { describe, expect, it } from 'vitest';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import { linkDecision } from '@/lib/dmn/decisionLink';
import { withTarget } from '@/lib/engineTarget';
import type { RichGraph } from '@/lib/richGraphSchema';
import { withLocale } from '@/i18n';
import { blockedText } from './engineBlocked';

const now = '2026-01-01T00:00:00.000Z';

const graphOf = (target: ExecutionTarget, tasks: string[]): RichGraph =>
  withTarget(
    {
      version: 1,
      description: 'd',
      meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_1', name: 'P', kind: 'process' },
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
        ...tasks.map((name, i) => ({ id: `B${i}`, type: 'bpmn:BusinessRuleTask' as const, name })),
        { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
      ],
      flows: [],
    },
    target,
  );

const linked = (graph: RichGraph, ids: string[]) =>
  ids.reduce((acc, id) => {
    const result = linkDecision(acc, id, { decisionId: 'dish', decision: { id: 'dish', name: 'Dish', table: { hitPolicy: 'UNIQUE', outputs: [{ name: 'dish' }] } } });
    if (!result.ok) throw new Error(result.reason);
    return result.graph;
  }, graph);

const refused = { ok: false, reason: 'has-engine-data' } as const;

describe('blockedText for Camunda to None', () => {
  it('names the linked Business Rule Task as the reason', () => {
    const graph = linked(graphOf('c7', ['Pick dish', 'Other']), ['B0']);
    expect(withLocale('en', () => blockedText(refused, 'c7', graph))).toContain('The Business Rule Task "Pick dish" is linked to a decision with Camunda 7 settings');
    expect(withLocale('id', () => blockedText(refused, 'c7', graph))).toContain('Business Rule Task "Pick dish" terhubung ke keputusan');
  });

  it('counts and names several, and cuts the list at three', () => {
    const graph = linked(graphOf('c8', ['A', 'B', 'C', 'D']), ['B0', 'B1', 'B2', 'B3']);
    const text = withLocale('en', () => blockedText(refused, 'c8', graph));
    expect(text).toContain('4 Business Rule Tasks (A, B, C, …)');
    expect(text).toContain('Camunda 8 settings');
  });

  it('keeps the generic message when no task is linked or there is no diagram', () => {
    expect(withLocale('en', () => blockedText(refused, 'c7', graphOf('c7', ['Pick dish'])))).toContain('(for example an assignee or a task type)');
    expect(withLocale('en', () => blockedText(refused, 'c7', null))).toContain('(for example an assignee or a task type)');
  });
});
