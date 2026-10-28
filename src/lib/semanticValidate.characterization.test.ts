import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import { validateGraphSemantics, type SemanticGraph, type SemanticIssue } from './semanticValidate';

// Pins the full issues array (order, codes, messages, severities) for every
// graph the selfcheck builds and for every e2e fixture. The selfcheck keeps its
// builders local, so importing it with a recording wrapper captures each call.
const recorded = vi.hoisted(() => [] as { issues: SemanticIssue[] }[]);

vi.mock('./semanticValidate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./semanticValidate')>();
  return {
    ...actual,
    validateGraphSemantics: (graph: SemanticGraph) => {
      const issues = actual.validateGraphSemantics(graph);
      recorded.push({ issues });
      return issues;
    },
  };
});

describe('semantic validation characterization', () => {
  it('pins issues for every selfcheck graph', async () => {
    recorded.length = 0;
    await import('./semanticValidate.selfcheck');
    expect(recorded.length).toBeGreaterThan(40);
    expect(recorded.map((entry) => entry.issues)).toMatchSnapshot();
  });

  // One graph that trips a rule from every section, so cross-section order is pinned.
  it('pins issue order across sections', () => {
    const issues = validateGraphSemantics({
      process: { id: 'P', kind: 'collaboration' },
      pools: [
        { id: 'Pool_A', name: 'A' },
        { id: 'Pool_B', name: 'B' },
      ],
      lanes: [
        { id: 'Lane_A', poolId: 'Pool_A' },
        { id: 'Lane_B', poolId: 'Pool_B' },
        { id: 'P' },
      ],
      elements: [
        { id: 'T1', type: 'bpmn:Task', laneId: 'Lane_A', loop: { type: 'standard' } },
        { id: 'T1', type: 'bpmn:Task', laneId: 'Lane_A', subprocessId: 'ghost' },
        { id: 'G1', type: 'bpmn:ExclusiveGateway', laneId: 'Lane_A', eventDefinition: 'timer' },
        { id: 'X1', type: 'bpmn:Task', laneId: 'Lane_A', isForCompensation: true },
        { id: 'X2', type: 'bpmn:ExclusiveGateway', laneId: 'Lane_A', isForCompensation: true },
        { id: 'ES', type: 'bpmn:Task', laneId: 'Lane_A', triggeredByEvent: true },
        { id: 'SP', type: 'bpmn:SubProcess', laneId: 'Lane_A', triggeredByEvent: true },
        { id: 'SPS', type: 'bpmn:StartEvent', subprocessId: 'SP' },
        { id: 'S2', type: 'bpmn:StartEvent', laneId: 'Lane_A', eventDefinition: 'error', timer: { value: '' } },
        { id: 'S3', type: 'bpmn:StartEvent', laneId: 'Lane_A', eventDefinition: 'timer' },
        { id: 'S4', type: 'bpmn:StartEvent', laneId: 'Lane_A', eventDefinition: 'conditional' },
        { id: 'B1', type: 'bpmn:BoundaryEvent', laneId: 'Lane_A', attachedTo: 'G1' },
        { id: 'B2', type: 'bpmn:BoundaryEvent', laneId: 'Lane_A' },
        { id: 'B3', type: 'bpmn:BoundaryEvent', laneId: 'Lane_A', attachedTo: 'T1', eventDefinition: 'error', cancelActivity: false },
        { id: 'B4', type: 'bpmn:BoundaryEvent', laneId: 'Lane_A', attachedTo: 'missing' },
        { id: 'L1', type: 'bpmn:IntermediateThrowEvent', laneId: 'Lane_A', eventDefinition: 'link', linkName: 'a' },
        { id: 'L2', type: 'bpmn:IntermediateCatchEvent', laneId: 'Lane_B', eventDefinition: 'link', linkName: 'a' },
        { id: 'L3', type: 'bpmn:IntermediateThrowEvent', laneId: 'Lane_A', eventDefinition: 'link', linkName: 'b' },
        { id: 'L4', type: 'bpmn:IntermediateCatchEvent', laneId: 'Lane_A', eventDefinition: 'link' },
        { id: 'G2', type: 'bpmn:ParallelGateway', laneId: 'Lane_B' },
        { id: 'G3', type: 'bpmn:EventBasedGateway', laneId: 'Lane_B' },
        { id: 'G4', type: 'bpmn:ExclusiveGateway', laneId: 'Lane_B' },
        { id: 'E1', type: 'bpmn:EndEvent', laneId: 'Lane_B' },
      ],
      flows: [
        { id: 'F1', from: 'T1', to: 'nowhere' },
        { id: 'F1', from: 'ghost', to: 'Pool_A' },
        { id: 'F2', from: 'SP', to: 'T1' },
        { id: 'F3', from: 'G3', to: 'E1' },
        { id: 'F4', from: 'G4', to: 'E1' },
        { id: 'F5', from: 'T1', to: 'G4' },
      ],
    });
    expect(issues.length).toBeGreaterThan(20);
    expect(issues).toMatchSnapshot();
  });

  const fixtureDir = path.resolve(__dirname, '../../e2e/fixtures');
  const fixtures = readdirSync(fixtureDir).filter((name) => name.endsWith('.bpmn')).sort();

  it.each(fixtures)('pins issues for fixture %s', async (name) => {
    const xml = readFileSync(path.join(fixtureDir, name), 'utf8');
    let outcome: SemanticIssue[] | string;
    try {
      const { graph } = await importBpmnXml(xml, name);
      outcome = validateGraphSemantics(graph);
    } catch (error) {
      outcome = `import failed: ${error instanceof Error ? error.message : String(error)}`;
    }
    expect(outcome).toMatchSnapshot();
  });
});
