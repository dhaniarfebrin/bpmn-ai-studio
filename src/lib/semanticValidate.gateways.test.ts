import { describe, expect, it } from 'vitest';
import { validateGraphSemantics, type SemanticGraph } from './semanticValidate';

const el = (id: string, type: string) => ({ id, type });
const flow = (id: string, from: string, to: string) => ({ id, from, to });

const graphWith = (gateway: string, flows: SemanticGraph['flows'], extra: string[] = []): SemanticGraph => ({
  process: { id: 'P', kind: 'process' },
  elements: [
    el('S', 'bpmn:StartEvent'),
    el('G', gateway),
    el('E', 'bpmn:EndEvent'),
    ...extra.map((id) => el(id, 'bpmn:Task')),
  ],
  flows,
});

const degenerate = (graph: SemanticGraph) =>
  validateGraphSemantics(graph).filter((issue) => issue.code === 'degenerate-gateway');

const MERGE = [
  flow('f1', 'S', 'A'),
  flow('f2', 'S', 'B'),
  flow('f3', 'A', 'G'),
  flow('f4', 'B', 'G'),
  flow('f5', 'G', 'E'),
];

describe('degenerate-gateway', () => {
  it('warns on an exclusive gateway with one in and one out', () => {
    const graph = graphWith('bpmn:ExclusiveGateway', [flow('f1', 'S', 'G'), flow('f2', 'G', 'E')]);
    expect(degenerate(graph)).toEqual([expect.objectContaining({ severity: 'warning', elementId: 'G' })]);
  });

  it('does not warn on an exclusive merge (several in, one out)', () => {
    expect(degenerate(graphWith('bpmn:ExclusiveGateway', MERGE, ['A', 'B']))).toEqual([]);
  });

  it('keeps warning on an event-based gateway with one out, even with two in', () => {
    expect(degenerate(graphWith('bpmn:EventBasedGateway', MERGE, ['A', 'B']))).toHaveLength(1);
  });
});

const unlabeled = (graph: SemanticGraph) =>
  validateGraphSemantics(graph).filter((issue) => issue.code === 'unlabeled-branch');

const SPLIT = (labels: [string | undefined, string | undefined], extra: Partial<SemanticGraph['flows'][number]> = {}) => [
  flow('f1', 'S', 'G'),
  { ...flow('f2', 'G', 'A'), ...(labels[0] === undefined ? {} : { label: labels[0] }) },
  { ...flow('f3', 'G', 'B'), ...(labels[1] === undefined ? {} : { label: labels[1] }), ...extra },
  flow('f4', 'A', 'E'),
  flow('f5', 'B', 'E'),
];

describe('unlabeled-branch', () => {
  it('warns once per split gateway that has an outgoing flow without a label, naming the first one', () => {
    const issues = unlabeled(graphWith('bpmn:ExclusiveGateway', SPLIT(['Yes', undefined]), ['A', 'B']));
    expect(issues).toEqual([expect.objectContaining({ severity: 'warning', elementId: 'G', flowId: 'f3' })]);
    expect(unlabeled(graphWith('bpmn:InclusiveGateway', SPLIT([undefined, undefined]), ['A', 'B']))).toHaveLength(1);
  });

  it('counts a blank label as missing', () => {
    expect(unlabeled(graphWith('bpmn:ExclusiveGateway', SPLIT(['Yes', '  ']), ['A', 'B']))).toHaveLength(1);
  });

  it('is quiet when every branch has a label', () => {
    expect(unlabeled(graphWith('bpmn:ExclusiveGateway', SPLIT(['Yes', 'No']), ['A', 'B']))).toEqual([]);
  });

  it('does not judge merges, parallel forks or event-based gateways', () => {
    expect(unlabeled(graphWith('bpmn:ExclusiveGateway', MERGE, ['A', 'B']))).toEqual([]);
    expect(unlabeled(graphWith('bpmn:ParallelGateway', SPLIT([undefined, undefined]), ['A', 'B']))).toEqual([]);
    expect(unlabeled(graphWith('bpmn:EventBasedGateway', SPLIT([undefined, undefined]), ['A', 'B']))).toEqual([]);
  });
});
