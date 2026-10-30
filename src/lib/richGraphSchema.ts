import { z } from 'zod';
import { NodeType } from './graphSchema';
import { Ext, ExtObject, NamespacePrefix, QName, XmlFragment } from './extFormat';

const ElementAttributes = z.object({
  assignee: z.string().optional(),
  inputs: z.array(z.string()).optional(),
  outputs: z.array(z.string()).optional(),
  duration: z.string().optional(),
  system: z.string().optional(),
  trigger: z.string().optional(),
  condition: z.string().optional(),
  branches: z.array(z.string()).optional(),
  custom: z.record(z.string(), z.unknown()).optional(),
}).optional();

const Element = z.object({
  id: z.string(),
  type: NodeType,
  name: z.string(),
  label: z.string().optional(),
  laneId: z.string().optional(),
  description: z.string().optional(),
  attributes: ElementAttributes,
  eventDefinition: z.enum([
    'message', 'timer', 'signal', 'error', 'escalation',
    'conditional', 'link', 'terminate', 'compensate', 'cancel',
  ]).optional(),
  timer: z.object({
    type: z.enum(['duration', 'date', 'cycle']),
    value: z.string().min(1),
  }).optional(),
  loop: z.object({
    type: z.enum(['standard', 'sequential', 'parallel']),
    condition: z.string().optional(),
    testBefore: z.boolean().optional(),
    maximum: z.number().int().positive().optional(),
    cardinality: z.string().optional(),
    completionCondition: z.string().optional(),
  }).optional(),
  text: z.string().optional(),
  linkName: z.string().optional(),
  group: z.string().optional(),
  subprocessId: z.string().optional(),
  calledElement: z.string().optional(),
  isForCompensation: z.boolean().optional(),
  triggeredByEvent: z.boolean().optional(),
  // Start event of an event subprocess: false = non-interrupting (absent = interrupting).
  isInterrupting: z.boolean().optional(),
  // Id of the message, signal, error or escalation (see `messages`, `signals`, `errors`,
  // `escalations`) the event, send/receive task or message flow points to.
  ref: z.string().optional(),
  // Script task: the script body and its language (e.g. "javascript").
  script: z.string().optional(),
  scriptFormat: z.string().optional(),
  // Event-based gateway: starts a new instance, and whether it waits for one event (Exclusive,
  // the default) or for all of them (Parallel, only with instantiate).
  instantiate: z.boolean().optional(),
  eventGatewayType: z.enum(['Exclusive', 'Parallel']).optional(),
  transaction: z.object({
    method: z.enum(['##Compensate', '##Image', '##WebService']).optional(),
    protocol: z.string().optional(),
  }).optional(),
  attachedTo: z.string().optional(),
  cancelActivity: z.boolean().optional(),
  layout: z.object({
    center: z.object({ x: z.number().int(), y: z.number().int() }),
    scale: z.number().min(0.5).max(2.0).default(1.0),
  }).optional(),
  // BPMN data RichGraph does not model (engine extensions, foreign attributes); see extFormat.
  ext: Ext.optional(),
});

const Flow = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  kind: z.enum(['sequence', 'message', 'association']).default('sequence'),
  label: z.string().optional(),
  condition: z.string().optional(),
  default: z.boolean().optional(),
  description: z.string().optional(),
  // Message flow: id of the message it carries (see `messages`).
  ref: z.string().optional(),
  ext: Ext.optional(),
});

const Pool = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string().optional(),
  description: z.string().optional(),
  // An empty pool or an external party with unknown inner steps: no lanes, no elements.
  blackBox: z.boolean().optional(),
  // Id of the process behind the participant, and that process's own unmodelled data.
  processId: z.string().optional(),
  processExt: Ext.optional(),
  ext: Ext.optional(),
});

const Lane = z.object({
  id: z.string(),
  name: z.string(),
  order: z.number().int(),
  poolId: z.string().optional(),
  parentLaneId: z.string().optional(),
  role: z.string().optional(),
  responsibilities: z.array(z.string()).optional(),
  description: z.string().optional(),
  ext: Ext.optional(),
});

const EditEntry = z.object({
  timestamp: z.string(),
  prompt: z.string(),
  summary: z.string(),
});

const Meta = z.object({
  createdAt: z.string(),
  updatedAt: z.string(),
  originalPrompt: z.string(),
  editHistory: z.array(EditEntry).default([]),
  // Ids whose names the user edited on the canvas; never sent to the model.
  lockedNames: z.array(z.string()).optional(),
});

const Process = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['process', 'collaboration']),
  goal: z.string().optional(),
  // Documentation of the diagram's (first) process.
  description: z.string().optional(),
  // Id of the bpmn:process itself (the key an engine deploys it under), while the graph has no
  // pool. Once it has one the process belongs to a pool and the id is that pool's `processId`.
  processId: z.string().optional(),
  // Data of the bpmn:process itself, while the graph has no pool. Once it has one the
  // process belongs to a pool and its data moves to that pool's `processExt`.
  ext: Ext.optional(),
});

// Root elements events, tasks and message flows point to (`ref`). `code` is the error or
// escalation code an engine matches on. `ext` is the root's own engine data.
const NamedRoot = z.object({ id: z.string(), name: z.string(), ext: Ext.optional() });
const CodedRoot = NamedRoot.extend({ code: z.string().optional() });

// Root-level content of bpmn:definitions that is not a process, collaboration or one of the
// roots above (other roots, e.g. item definitions and resources).
const Definitions = z.object({
  roots: z.array(ExtObject).optional(),
  raw: z.array(XmlFragment).optional(),
});

// Namespaces and attributes of the bpmn:definitions element (exporter,
// `modeler:executionPlatform`, ...), prefixed names as written in the file.
const DocAttrs = z.object({
  namespaces: z.record(NamespacePrefix, z.string()).optional(),
  attrs: z.record(QName, z.string()).optional(),
});

export const RichGraph = z.object({
  version: z.literal(1),
  description: z.string(),
  meta: Meta,
  process: Process,
  pools: z.array(Pool).optional(),
  lanes: z.array(Lane).optional(),
  elements: z.array(Element),
  flows: z.array(Flow),
  messages: z.array(NamedRoot).optional(),
  signals: z.array(NamedRoot).optional(),
  errors: z.array(CodedRoot).optional(),
  escalations: z.array(CodedRoot).optional(),
  // Data of the bpmn:collaboration element; the processes keep their own.
  collaborationExt: Ext.optional(),
  definitions: Definitions.optional(),
  docAttrs: DocAttrs.optional(),
  // Execution platform of the diagram; absent reads as 'none'.
  target: z.enum(['none', 'c7', 'c8']).optional(),
});

export type RichGraphElement = z.infer<typeof Element>;
export type RichGraphFlow = z.infer<typeof Flow>;
export type RichGraphPool = z.infer<typeof Pool>;
export type RichGraphLane = z.infer<typeof Lane>;
export type RichGraphRoot = z.infer<typeof CodedRoot>;
export type RichGraphEditEntry = z.infer<typeof EditEntry>;
export type RichGraphMeta = z.infer<typeof Meta>;
export type RichGraphProcess = z.infer<typeof Process>;
export type RichGraph = z.infer<typeof RichGraph>;

export const EDIT_HISTORY_CAP = 20;
