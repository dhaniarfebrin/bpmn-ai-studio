import { z } from 'zod';

export const NodeType = z.enum([
  'bpmn:StartEvent', 'bpmn:EndEvent',
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway',
  'bpmn:EventBasedGateway', 'bpmn:IntermediateThrowEvent',
  'bpmn:IntermediateCatchEvent', 'bpmn:DataObjectReference',
  'bpmn:SubProcess', 'bpmn:BoundaryEvent',
  'bpmn:TextAnnotation', 'bpmn:DataStoreReference', 'bpmn:Group',
]);

export type NodeType = z.infer<typeof NodeType>;
