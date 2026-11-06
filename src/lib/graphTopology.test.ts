import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import {
  ALL_GATEWAYS,
  DECISION_GATEWAYS,
  depthOf,
  hostOf,
  indexGraph,
  isSequenceFlow,
  pickBranch,
  topLevelStarts,
} from './graphTopology';
import { richLeaveInput, TEMPLATE_IDS, templateInput } from './reqdoc/fixtures';
import { indexGraph as traceIndexGraph, pickBranch as tracePickBranch } from './video/trace';
import { onboarding } from './video/testkit';

const load = async (file: string) => {
  const { graph } = await importBpmnXml(readFileSync(join(process.cwd(), file), 'utf8'), file);
  return graph;
};

describe('graphTopology', () => {
  it('is the same code the video trace re-exports', () => {
    expect(traceIndexGraph).toBe(indexGraph);
    expect(tracePickBranch).toBe(pickBranch);
  });

  it('picks the yes-labelled branch, else the one with the most steps ahead', () => {
    const ix = indexGraph(onboarding);
    expect(pickBranch(ix, 'gw_docs')).toBe('f6');
    expect(pickBranch(ix, 'gw_path')).toBe('f8');
  });

  it('gives no branch (instead of throwing) for a gateway without outgoing flows', () => {
    const ix = indexGraph(onboarding);
    expect(pickBranch(ix, 'no_such_gateway')).toBe('');
  });

  it('knows gateway kinds and sequence flows', () => {
    expect(DECISION_GATEWAYS.has('bpmn:ExclusiveGateway')).toBe(true);
    expect(DECISION_GATEWAYS.has('bpmn:ParallelGateway')).toBe(false);
    expect(ALL_GATEWAYS.has('bpmn:ParallelGateway')).toBe(true);
    expect(isSequenceFlow({ id: 'f', from: 'a', to: 'b', kind: 'message' })).toBe(false);
    expect(isSequenceFlow({ id: 'f', from: 'a', to: 'b', kind: 'sequence' })).toBe(true);
  });

  it('finds the main start events, the depth of a nested element and the host of a boundary', async () => {
    const graph = await load('e2e/fixtures/walk-subprocess-boundary.bpmn');
    const ix = indexGraph(graph);
    expect(topLevelStarts(ix).length).toBeGreaterThan(0);
    const inner = graph.elements.find((e) => e.subprocessId);
    expect(inner && depthOf(ix, inner)).toBeGreaterThanOrEqual(1);
    const boundary = graph.elements.find((e) => e.type === 'bpmn:BoundaryEvent');
    expect(boundary && hostOf(ix, boundary).id).toBe(boundary?.attachedTo);
    const plain = graph.elements.find((e) => e.type === 'bpmn:StartEvent' && !e.subprocessId);
    expect(plain && depthOf(ix, plain)).toBe(0);
  });

  // indexGraph keeps flows with `kind === 'sequence'` only, while isSequenceFlow also takes a missing kind.
  // The schema defaults the kind, so every parsed graph has one; only a hand-built graph can lack it.
  it('reads a flow without a kind as a sequence flow only through isSequenceFlow (known difference)', () => {
    const graphs = [
      richLeaveInput().graph,
      ...TEMPLATE_IDS.map((id) => templateInput(id, 'en').graph),
    ];
    for (const bare of graphs) {
      const stripped = {
        ...bare,
        flows: bare.flows.map((f) => ({ ...f, kind: undefined }) as unknown as typeof f),
      };
      expect(indexGraph(bare).seq.length).toBe(bare.flows.filter(isSequenceFlow).length);
      expect(indexGraph(stripped).seq.length).toBe(0);
      expect(stripped.flows.filter(isSequenceFlow).length).toBe(stripped.flows.length);
    }
  });
});
