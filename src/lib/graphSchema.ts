import { z } from 'zod';

export const NodeType = z.enum([
  'bpmn:StartEvent', 'bpmn:EndEvent',
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ManualTask', 'bpmn:SendTask', 'bpmn:ReceiveTask', 'bpmn:BusinessRuleTask',
  'bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway', 'bpmn:ComplexGateway', 'bpmn:ParallelGateway',
  'bpmn:EventBasedGateway', 'bpmn:IntermediateThrowEvent',
  'bpmn:IntermediateCatchEvent', 'bpmn:DataObjectReference',
  'bpmn:SubProcess', 'bpmn:Transaction', 'bpmn:AdHocSubProcess', 'bpmn:CallActivity', 'bpmn:BoundaryEvent',
  'bpmn:TextAnnotation', 'bpmn:DataStoreReference', 'bpmn:Group',
]);

export type NodeType = z.infer<typeof NodeType>;

// Node types that are artifacts: no lane, never part of control flow.
export const ARTIFACT_TYPES: Readonly<Record<string, true>> = {
  'bpmn:TextAnnotation': true,
  'bpmn:DataObjectReference': true,
  'bpmn:DataStoreReference': true,
  'bpmn:Group': true,
};

// A subprocess scope: it contains flow elements of its own.
export const isSubprocessType = (type: string): boolean =>
  type === 'bpmn:SubProcess' || type === 'bpmn:Transaction' || type === 'bpmn:AdHocSubProcess';
