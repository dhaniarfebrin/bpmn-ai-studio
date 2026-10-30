import { z } from 'zod';

/**
 * Shape of `ext`, the slot RichGraph keeps next to the fields it owns so that
 * BPMN data it does not model (engine extensions, foreign attributes, standard
 * properties not yet first-class) survives import, edit and export.
 *
 * Moddle-JSON throughout: a moddle value becomes a plain JSON value, and a
 * reference to another moddle element becomes `{ "$ref": id }`.
 */

const NC_NAME = /^[\p{L}_][\p{L}\p{N}._-]*$/u;

/** An XML name without a colon (a namespace prefix, a local name). */
export const isNCName = (value: string): boolean => NC_NAME.test(value);

/** An XML name with an optional prefix, e.g. `camunda:assignee`. */
export const isQName = (value: string): boolean => {
  const parts = value.split(':');
  return parts.length <= 2 && parts.every(isNCName);
};

const QNAME_MESSAGE = 'must be an XML name with an optional prefix, e.g. "camunda:assignee"';

/** Key of an attribute map: it is written into a tag, so it must be a valid XML name. */
export const QName = z.string().refine(isQName, QNAME_MESSAGE);

/** Prefix of a namespace declaration: a valid NCName, or '' for the default namespace. */
export const NamespacePrefix = z
  .string()
  .refine(
    (value) => value === '' || (isNCName(value) && value !== 'xml' && value !== 'xmlns'),
    'must be an XML name without a colon, or "" for the default namespace',
  );

const ENTITY_REFERENCE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/;
const TAG =
  /<(\/?)([\p{L}_][\p{L}\p{N}._:-]*)((?:\s+[\p{L}_][\p{L}\p{N}._:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/uy;

/**
 * Why an XML fragment cannot be inserted into a document, or undefined when it can.
 * A fragment is accepted only when it is well-formed on its own (every tag closed, none
 * closing an element outside it), so it cannot leave the element it is written into.
 * Declarations (DOCTYPE, ENTITY), processing instructions, entity references other than
 * the five predefined and numeric ones, and a top-level `definitions` element are refused.
 */
export function xmlFragmentError(raw: string): string | undefined {
  const open: string[] = [];
  let at = 0;
  while (at < raw.length) {
    const lt = raw.indexOf('<', at);
    const text = raw.slice(at, lt < 0 ? raw.length : lt);
    if (ENTITY_REFERENCE.test(text) || text.includes(']]>')) return 'text holds an unescaped "&" or "]]>"';
    if (lt < 0) break;
    const closer = raw.startsWith('<!--', lt) ? '-->' : raw.startsWith('<![CDATA[', lt) ? ']]>' : undefined;
    if (closer) {
      const end = raw.indexOf(closer, lt + 4);
      if (end < 0) return 'unterminated comment or CDATA section';
      at = end + closer.length;
      continue;
    }
    if (raw.startsWith('<!', lt)) return 'DOCTYPE and ENTITY declarations are not allowed';
    if (raw.startsWith('<?', lt)) return 'processing instructions are not allowed';
    TAG.lastIndex = lt;
    const tag = TAG.exec(raw);
    if (!tag) return `malformed tag near position ${lt}`;
    const [, closing, name, attributes, selfClosing] = tag;
    if (ENTITY_REFERENCE.test(attributes)) return `attribute of <${name}> holds an unescaped "&"`;
    if (closing) {
      if (attributes.trim() !== '' || open.pop() !== name) return `closing tag </${name}> does not match an open element`;
    } else {
      if (open.length === 0 && name.split(':').pop() === 'definitions') return 'a "definitions" element is not allowed';
      if (!selfClosing) open.push(name);
    }
    at = TAG.lastIndex;
  }
  return open.length > 0 ? `element <${open[open.length - 1]}> is not closed` : undefined;
}

/** XML written verbatim into a document; see `xmlFragmentError`. */
export const XmlFragment = z.string().superRefine((value, ctx) => {
  const error = xmlFragmentError(value);
  if (error) ctx.addIssue({ code: 'custom', message: error });
});

/** A reference to another element by id, in place of the referenced moddle element. */
export const ExtRef = z.object({ $ref: z.string() });
export type ExtRef = z.infer<typeof ExtRef>;

const RESERVED_KEYS = new Set(['$type', '$ref', '$body', '$attrs']);

/** First key of one moddle-JSON object that cannot be a property or attribute name (it is written into a tag). */
export function invalidKeyOf(record: object): string | undefined {
  for (const [key, child] of Object.entries(record)) {
    if (key === '$attrs') {
      const bad = typeof child === 'object' && child !== null ? Object.keys(child).find((name) => !isQName(name)) : undefined;
      if (bad !== undefined) return bad;
    } else if (!RESERVED_KEYS.has(key) && !isQName(key)) return key;
  }
  return undefined;
}

/** `invalidKeyOf` for every object inside a moddle-JSON value. */
export function invalidKey(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const bad = invalidKey(item);
      if (bad !== undefined) return bad;
    }
  } else if (typeof value === 'object' && value !== null) {
    const bad = invalidKeyOf(value);
    if (bad !== undefined) return bad;
    for (const [key, child] of Object.entries(value)) {
      if (key !== '$attrs') {
        const nested = invalidKey(child);
        if (nested !== undefined) return nested;
      }
    }
  }
  return undefined;
}

/** A typed moddle element as JSON, e.g. `{ "$type": "zeebe:TaskDefinition", "type": "pay" }`. */
export const ExtObject = z
  .object({ $type: z.string() })
  .catchall(z.json())
  .refine((value) => invalidKey(value) === undefined, 'property and "$attrs" keys must be valid XML names');
export type ExtObject = z.infer<typeof ExtObject>;

const ExtBody = z.object({
  // Namespaced attributes as written in the file, e.g. `camunda:asyncBefore` -> "true".
  attrs: z.record(QName, z.string()).optional(),
  // Standard properties RichGraph does not own, keyed by moddle property name.
  props: z
    .record(QName, z.json())
    .refine((value) => invalidKey(value) === undefined, 'property and "$attrs" keys must be valid XML names')
    .optional(),
  // Typed children of `extensionElements`.
  extensions: z.array(ExtObject).optional(),
  // XML for content no registered package can type (a foreign namespace).
  raw: XmlFragment.optional(),
});

export const Ext = ExtBody.extend({
  // Residual of children RichGraph owns itself, keyed by where they sit:
  // `eventDefinitions[0]`, `loopCharacteristics`, `conditionExpression`, `timer`.
  nested: z.record(z.string(), ExtBody).optional(),
});
export type Ext = z.infer<typeof Ext>;

const FLOW_ELEMENT = ['id', 'categoryValueRef', 'documentation'];
const FLOW_NODE = [...FLOW_ELEMENT, 'incoming', 'outgoing'];
const ACTIVITY = [...FLOW_NODE, 'name', 'loopCharacteristics', 'isForCompensation', 'default'];
const GATEWAY = [...FLOW_NODE, 'name'];
const DEFAULTABLE_GATEWAY = [...GATEWAY, 'default'];
const EVENT = [...FLOW_NODE, 'name', 'eventDefinitions'];
const SEQUENCE_FLOW = ['id', 'documentation', 'name', 'sourceRef', 'targetRef', 'conditionExpression'];
const SCOPE = ['flowElements', 'artifacts'];

/**
 * Moddle properties RichGraph maps today (importer in `bpmnImport/*`, exporter in
 * `graphToXml.ts`), per moddle type. Residual = everything else, so
 * residual and owned never overlap. `extensionElements` is deliberately absent: it stays in
 * `ext`. `documentation` is owned by every type that has a `description` (the importer keeps it
 * in `ext` only when it cannot be a plain text: several entries, or a format or id of its own).
 * The `documentation` of a process that is not the diagram's first one is kept in `ext` too.
 * `incoming`/`outgoing` are listed because the exporter regenerates them. The `name` of a
 * Process and of a DataObject is not: the exporter writes neither (the process name RichGraph
 * has is the diagram's title, the data object's name is its reference's), so each stays in `ext`.
 * Keys are moddle types, so nested children (event definitions, loops,
 * expressions) have entries too.
 */
export const OWNED: Readonly<Record<string, readonly string[] | undefined>> = {
  'bpmn:StartEvent': [...EVENT, 'isInterrupting'],
  'bpmn:EndEvent': EVENT,
  'bpmn:IntermediateThrowEvent': EVENT,
  'bpmn:IntermediateCatchEvent': EVENT,
  'bpmn:BoundaryEvent': [...EVENT, 'attachedToRef', 'cancelActivity'],
  'bpmn:Task': ACTIVITY,
  'bpmn:UserTask': ACTIVITY,
  'bpmn:ServiceTask': ACTIVITY,
  'bpmn:ScriptTask': [...ACTIVITY, 'scriptFormat', 'script'],
  'bpmn:ManualTask': ACTIVITY,
  'bpmn:SendTask': [...ACTIVITY, 'messageRef'],
  'bpmn:ReceiveTask': [...ACTIVITY, 'messageRef'],
  'bpmn:BusinessRuleTask': ACTIVITY,
  'bpmn:CallActivity': [...ACTIVITY, 'calledElement'],
  'bpmn:SubProcess': [...ACTIVITY, ...SCOPE, 'triggeredByEvent'],
  'bpmn:Transaction': [...ACTIVITY, ...SCOPE, 'method', 'protocol'],
  'bpmn:AdHocSubProcess': [...ACTIVITY, ...SCOPE],
  'bpmn:ExclusiveGateway': DEFAULTABLE_GATEWAY,
  'bpmn:InclusiveGateway': DEFAULTABLE_GATEWAY,
  'bpmn:ComplexGateway': DEFAULTABLE_GATEWAY,
  'bpmn:EventBasedGateway': [...GATEWAY, 'instantiate', 'eventGatewayType'],
  'bpmn:ParallelGateway': GATEWAY,
  'bpmn:DataObjectReference': [...FLOW_ELEMENT, 'name', 'dataObjectRef'],
  'bpmn:DataStoreReference': [...FLOW_ELEMENT, 'name', 'dataStoreRef'],
  'bpmn:TextAnnotation': ['id', 'documentation', 'text'],
  'bpmn:Group': FLOW_ELEMENT,
  'bpmn:SequenceFlow': SEQUENCE_FLOW,
  'bpmn:MessageFlow': ['id', 'documentation', 'name', 'sourceRef', 'targetRef', 'messageRef'],
  'bpmn:Association': ['id', 'documentation', 'sourceRef', 'targetRef'],
  'bpmn:Lane': ['id', 'documentation', 'name', 'flowNodeRef', 'childLaneSet'],
  'bpmn:LaneSet': ['id', 'lanes'],
  'bpmn:Collaboration': ['id', 'name', 'participants', 'messageFlows', 'artifacts'],
  'bpmn:DataObject': ['id'],
  'bpmn:DataStore': ['id', 'name'],
  'bpmn:Participant': ['id', 'documentation', 'name', 'processRef'],
  'bpmn:Process': ['id', 'documentation', ...SCOPE, 'laneSets'],
  // Root elements events, tasks and message flows point to (RichGraph `messages` ... `escalations`).
  'bpmn:Message': ['id', 'name'],
  'bpmn:Signal': ['id', 'name'],
  'bpmn:Error': ['id', 'name', 'errorCode'],
  'bpmn:Escalation': ['id', 'name', 'escalationCode'],
  // Nested children RichGraph owns.
  'bpmn:MessageEventDefinition': ['id', 'messageRef'],
  'bpmn:SignalEventDefinition': ['id', 'signalRef'],
  'bpmn:ErrorEventDefinition': ['id', 'errorRef'],
  'bpmn:EscalationEventDefinition': ['id', 'escalationRef'],
  'bpmn:CancelEventDefinition': ['id'],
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
