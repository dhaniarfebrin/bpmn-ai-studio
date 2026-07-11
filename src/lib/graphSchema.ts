import { z } from 'zod';

const SideConnection = z.object({
  toId: z.string(),
  kind: z.enum(['sequence', 'message']).default('sequence'),
  label: z.string().optional(),
});

export const NodeType = z.enum([
  'bpmn:StartEvent', 'bpmn:EndEvent',
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway',
]);

export const Node = z.object({
  id: z.string(),
  type: NodeType,
  name: z.string().optional(),
  laneId: z.string().optional(),
  center: z.object({ x: z.number().int(), y: z.number().int() }),
  scale: z.number().min(0.5).max(2.0).default(1.0),
  connections: z.object({
    top:    SideConnection.optional(),
    right:  SideConnection.optional(),
    bottom: SideConnection.optional(),
    left:   SideConnection.optional(),
  }).default({}),
  extraEdges: z.array(SideConnection).optional(),
});

export const Lane = z.object({
  id: z.string(),
  name: z.string(),
  order: z.number().int(),
});

export const Pool = z.object({
  id: z.string(),
  name: z.string(),
  laneIds: z.array(z.string()),
});

export const FullGraph = z.object({
  mode: z.literal('full'),
  explanation: z.string(),
  pools: z.array(Pool).optional(),
  lanes: z.array(Lane).optional(),
  nodes: z.array(Node),
});

export const PatchOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_node'), node: Node }),
  z.object({ op: z.literal('remove_node'), id: z.string() }),
  z.object({ op: z.literal('rename'), id: z.string(), name: z.string() }),
  z.object({ op: z.literal('move'), id: z.string(), center: z.object({ x: z.number(), y: z.number() }) }),
  z.object({ op: z.literal('set_lane'), id: z.string(), laneId: z.string() }),
  z.object({
    op: z.literal('connect'),
    fromId: z.string(),
    fromSide: z.enum(['top', 'right', 'bottom', 'left']),
    toId: z.string(),
    kind: z.enum(['sequence', 'message']).default('sequence'),
    label: z.string().optional(),
  }),
  z.object({ op: z.literal('disconnect'), fromId: z.string(), toId: z.string() }),
  z.object({ op: z.literal('add_lane'), lane: Lane }),
  z.object({ op: z.literal('remove_lane'), id: z.string() }),
]);

export const PatchGraph = z.object({
  mode: z.literal('patch'),
  explanation: z.string(),
  ops: z.array(PatchOp),
});

export const GraphResponse = z.discriminatedUnion('mode', [FullGraph, PatchGraph]);

export type SideConnection = z.infer<typeof SideConnection>;
export type NodeType = z.infer<typeof NodeType>;
export type Node = z.infer<typeof Node>;
export type Lane = z.infer<typeof Lane>;
export type Pool = z.infer<typeof Pool>;
export type FullGraph = z.infer<typeof FullGraph>;
export type PatchOp = z.infer<typeof PatchOp>;
export type PatchGraph = z.infer<typeof PatchGraph>;
export type GraphResponse = z.infer<typeof GraphResponse>;
