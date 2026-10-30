import { z } from 'zod';

/**
 * Shape of `ext`, the slot RichGraph keeps next to the fields it owns so that
 * BPMN data it does not model (engine extensions, foreign attributes, standard
 * properties not yet first-class) survives import, edit and export.
 *
 * Moddle-JSON throughout: a moddle value becomes a plain JSON value, and a
 * reference to another moddle element becomes `{ "$ref": id }`.
 */

/** A reference to another element by id, in place of the referenced moddle element. */
export const ExtRef = z.object({ $ref: z.string() });
export type ExtRef = z.infer<typeof ExtRef>;

/** A typed moddle element as JSON, e.g. `{ "$type": "zeebe:TaskDefinition", "type": "pay" }`. */
export const ExtObject = z.object({ $type: z.string() }).catchall(z.json());
export type ExtObject = z.infer<typeof ExtObject>;

const ExtBody = z.object({
  // Namespaced attributes as written in the file, e.g. `camunda:asyncBefore` -> "true".
  attrs: z.record(z.string(), z.string()).optional(),
  // Standard properties RichGraph does not own, keyed by moddle property name.
  props: z.record(z.string(), z.json()).optional(),
  // Typed children of `extensionElements`.
  extensions: z.array(ExtObject).optional(),
  // XML for content no registered package can type (a foreign namespace).
  raw: z.string().optional(),
});

export const Ext = ExtBody.extend({
  // Residual of children RichGraph owns itself, keyed by where they sit:
  // `eventDefinitions[0]`, `loopCharacteristics`, `conditionExpression`, `timer`.
  nested: z.record(z.string(), ExtBody).optional(),
});
export type Ext = z.infer<typeof Ext>;

const FLOW_ELEMENT = ['id', 'categoryValueRef'];
const FLOW_NODE = [...FLOW_ELEMENT, 'incoming', 'outgoing'];
const ACTIVITY = [...FLOW_NODE, 'name', 'loopCharacteristics', 'isForCompensation'];
const GATEWAY = [...FLOW_NODE, 'name'];
const DEFAULTABLE_GATEWAY = [...GATEWAY, 'default'];
const EVENT = [...FLOW_NODE, 'name', 'eventDefinitions'];
const SEQUENCE_FLOW = ['id', 'name', 'sourceRef', 'targetRef', 'conditionExpression'];
const SCOPE = ['flowElements', 'artifacts'];

/**
 * Moddle properties RichGraph maps today (importer in `bpmnImport/*`, exporter in
 * `graphToXml.ts`), per moddle type. Residual = everything else, so
 * residual and owned never overlap. `documentation` and `extensionElements` are
 * deliberately absent: they stay in `ext` until first-class fields take them.
 * `incoming`/`outgoing` are listed because the exporter regenerates them.
 * Keys are moddle types, so nested children (event definitions, loops,
 * expressions) have entries too.
 */
export const OWNED: Readonly<Record<string, readonly string[] | undefined>> = {
  'bpmn:StartEvent': EVENT,
  'bpmn:EndEvent': EVENT,
  'bpmn:IntermediateThrowEvent': EVENT,
  'bpmn:IntermediateCatchEvent': EVENT,
  'bpmn:BoundaryEvent': [...EVENT, 'attachedToRef', 'cancelActivity'],
  'bpmn:Task': ACTIVITY,
  'bpmn:UserTask': ACTIVITY,
  'bpmn:ServiceTask': ACTIVITY,
  'bpmn:ScriptTask': ACTIVITY,
  'bpmn:ManualTask': ACTIVITY,
  'bpmn:SendTask': ACTIVITY,
  'bpmn:ReceiveTask': ACTIVITY,
  'bpmn:BusinessRuleTask': ACTIVITY,
  'bpmn:CallActivity': [...ACTIVITY, 'calledElement'],
  'bpmn:SubProcess': [...ACTIVITY, ...SCOPE, 'triggeredByEvent'],
  'bpmn:Transaction': [...ACTIVITY, ...SCOPE, 'method', 'protocol'],
  'bpmn:ExclusiveGateway': DEFAULTABLE_GATEWAY,
  'bpmn:InclusiveGateway': DEFAULTABLE_GATEWAY,
  'bpmn:ComplexGateway': DEFAULTABLE_GATEWAY,
  'bpmn:EventBasedGateway': GATEWAY,
  'bpmn:ParallelGateway': GATEWAY,
  'bpmn:DataObjectReference': [...FLOW_ELEMENT, 'name', 'dataObjectRef'],
  'bpmn:DataStoreReference': [...FLOW_ELEMENT, 'name', 'dataStoreRef'],
  'bpmn:TextAnnotation': ['id', 'text'],
  'bpmn:Group': ['id', 'categoryValueRef'],
  'bpmn:SequenceFlow': SEQUENCE_FLOW,
  'bpmn:MessageFlow': ['id', 'name', 'sourceRef', 'targetRef'],
  'bpmn:Association': ['id', 'sourceRef', 'targetRef'],
  'bpmn:Lane': ['id', 'name', 'flowNodeRef', 'childLaneSet'],
  'bpmn:LaneSet': ['id', 'lanes'],
  'bpmn:Collaboration': ['id', 'name', 'participants', 'messageFlows', 'artifacts'],
  'bpmn:DataObject': ['id', 'name'],
  'bpmn:DataStore': ['id', 'name'],
  'bpmn:Participant': ['id', 'name', 'processRef'],
  'bpmn:Process': ['id', 'name', ...SCOPE, 'laneSets'],
  // Nested children RichGraph owns.
  'bpmn:MessageEventDefinition': ['id'],
  'bpmn:SignalEventDefinition': ['id'],
  'bpmn:ErrorEventDefinition': ['id'],
  'bpmn:EscalationEventDefinition': ['id'],
  'bpmn:TerminateEventDefinition': ['id'],
  'bpmn:CompensateEventDefinition': ['id'],
  'bpmn:LinkEventDefinition': ['id', 'name'],
  'bpmn:TimerEventDefinition': ['id', 'timeDuration', 'timeDate', 'timeCycle'],
  'bpmn:ConditionalEventDefinition': ['id', 'condition'],
  'bpmn:StandardLoopCharacteristics': ['id', 'testBefore', 'loopMaximum', 'loopCondition'],
  'bpmn:MultiInstanceLoopCharacteristics': [
    'id',
    'isSequential',
    'loopCardinality',
    'completionCondition',
  ],
  'bpmn:FormalExpression': ['body'],
  'bpmn:Expression': ['body'],
};

/** Whether RichGraph maps this moddle property of this moddle type; an unknown type owns nothing. */
export function isOwned(type: string, prop: string): boolean {
  return OWNED[type]?.includes(prop) ?? false;
}
