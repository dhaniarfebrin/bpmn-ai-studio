# Plan: Declarative Schema Pipeline (Phase 1)

Branch: `refactor/declarative-schema-pipeline`.
Prior exploration: `.kilo/plans/1783760800000-declarative-schema-exploration.md`.

## Locked decisions

- **No LangChain.** Use Vercel AI SDK `generateObject` (already installed) with Zod schema.
- **Agent I/O is JSON only.** Prompt, input state, and response — never raw BPMN XML.
- **Modes: `full` and `patch`.** Schema discriminated union. `full` replaces entire graph. `patch` emits `ops` list.
- **Coords: LLM-required.** LLM emits `center: {x,y}`, `scale`, and side-connections (`top/right/bottom/left`) per node. No layouter fallback.
- **Pipeline:** LLM JSON → validate + normalize → convert to BPMN 2.0 XML → `modeler.importXML()`.

## Risks acknowledged (per user's choice)

- Cheap models handle spatial reasoning poorly. LLM-required coords will produce overlaps/off-canvas nodes. Mitigation: coord normalizer clamps to canvas bounds and de-duplicates exact collisions, but does NOT do proper layout. User iterates via chat if layout is bad.
- >4 outgoing edges from one node don't fit the side-connection model. Schema allows overflow via optional `extraEdges: [...]` array; renderer treats them as extra sequence flows with auto-routed waypoints.

## Coord system

- Logical grid, 100×100 units per cell. Origin top-left.
- LLM works with small integers (e.g. `center: { x: 6, y: 2 }` means column 6, row 2).
- Converter: `pixel = logical * CELL_SIZE + offset`. `CELL_SIZE` default 100.
- `scale`: multiplier on default node size (Task 100×80, Event 36×36, Gateway 50×50). Range 0.5–2.0.
- Side connections: for each side present, waypoint anchor = midpoint of that side.

## Schema (Zod)

```ts
// src/lib/graphSchema.ts
const SideConnection = z.object({
  toId: z.string(),
  kind: z.enum(['sequence', 'message']).default('sequence'),
  label: z.string().optional(),
});

const NodeType = z.enum([
  'bpmn:StartEvent', 'bpmn:EndEvent',
  'bpmn:Task', 'bpmn:UserTask', 'bpmn:ServiceTask', 'bpmn:ScriptTask',
  'bpmn:ExclusiveGateway', 'bpmn:ParallelGateway',
]);

const Node = z.object({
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
  extraEdges: z.array(SideConnection).optional(), // overflow beyond 4 sides
});

const Lane = z.object({
  id: z.string(),
  name: z.string(),
  order: z.number().int(),
});

const Pool = z.object({
  id: z.string(),
  name: z.string(),
  laneIds: z.array(z.string()),
});

const FullGraph = z.object({
  mode: z.literal('full'),
  explanation: z.string(),
  pools: z.array(Pool).optional(),
  lanes: z.array(Lane).optional(),
  nodes: z.array(Node),
});

const PatchOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_node'), node: Node }),
  z.object({ op: z.literal('remove_node'), id: z.string() }),
  z.object({ op: z.literal('rename'), id: z.string(), name: z.string() }),
  z.object({ op: z.literal('move'), id: z.string(), center: z.object({x:z.number(),y:z.number()}) }),
  z.object({ op: z.literal('set_lane'), id: z.string(), laneId: z.string() }),
  z.object({ op: z.literal('connect'), fromId: z.string(), fromSide: z.enum(['top','right','bottom','left']), toId: z.string(), kind: z.enum(['sequence','message']).default('sequence'), label: z.string().optional() }),
  z.object({ op: z.literal('disconnect'), fromId: z.string(), toId: z.string() }),
  z.object({ op: z.literal('add_lane'), lane: Lane }),
  z.object({ op: z.literal('remove_lane'), id: z.string() }),
]);

const PatchGraph = z.object({
  mode: z.literal('patch'),
  explanation: z.string(),
  ops: z.array(PatchOp),
});

export const GraphResponse = z.discriminatedUnion('mode', [FullGraph, PatchGraph]);
```

## Files: create / rewrite / delete

### Create
- `src/lib/graphSchema.ts` — Zod schema above + inferred types.
- `src/lib/graphToXml.ts` — takes a `FullGraph`, emits BPMN 2.0 XML (semantic + DI). Uses `bpmn-moddle` (already in deps) for correctness.
- `src/lib/coordSystem.ts` — `logicalToPixel({x,y})`, `nodeBounds(node)`, `sideAnchor(node, side)`, `normalizeCoords(nodes)` (clamps + dedups).
- `src/lib/patchApply.ts` — pure function `(currentGraph, ops) => newGraph`. No bpmn-js dependency.
- `src/lib/graphExtract.ts` — invert of `graphToXml`: read live modeler → produce `FullGraph` for STATE injection. Replaces `bpmnSemantic.ts` for our purposes (or extends it).

### Rewrite
- `src/lib/skill.ts` — new short prompt (~800 bytes). No XML mentions. Documents the schema at a high level; schema itself does the heavy lifting via `generateObject`.
- `src/lib/llmTransport.ts` — replace `streamText` with `generateObject({ schema: GraphResponse, ... })`. Continuation loop simplified: if result truncated/malformed, one retry with "compact your response".
- `src/features/chat/hooks/useChatLogic.ts` — new pipeline:
  1. Extract current graph via `graphExtract`.
  2. Build STATE (JSON of current graph) + REQ (user input).
  3. Call `generateObject` → get typed `GraphResponse`.
  4. If `mode: 'patch'`: apply ops to current graph → new graph. If `mode: 'full'`: use returned graph.
  5. Normalize coords.
  6. `graphToXml(graph)` → import via modeler.
  7. Push assistant message with `explanation`.

### Delete
- `src/lib/bpmnCommands.ts` — `applyCommands`, all executor cases, `autoLayoutCanvas`. **~500 LoC removed.**
- `src/lib/bpmnParser.ts` — tolerant parser and command validation. Schema validation replaces it. **~200 LoC removed.**
- `src/lib/bpmnLayout.ts` — no longer needed (LLM does coords). **~15 LoC removed.**
- `src/lib/bpmnParser.selfcheck.ts` — replaced by new self-check.

### Update
- `src/features/chat/hooks/useChatLogic.ts` — see rewrite above; also handles the lane conversion modal path.
- `src/lib/llmLimits.ts` — keep `CONTINUATION_HINT`, adjust `MAX_TOKENS` if needed.
- `package.json` — remove `bpmn-auto-layout` if truly unused after (verify).

## Prompt sketch (draft — ~750 chars)

```
You are a BPMN 2.0 assistant. Output MUST be a single JSON object matching the provided schema.

Rules:
- mode="full" replaces the whole diagram. mode="patch" emits ops for incremental edits. Choose "patch" for small edits (add/rename/move a few nodes). Use "full" for redesign or when the current diagram is empty.
- All coordinates are logical grid units (integers). Column x is horizontal, row y is vertical. Origin at top-left. Keep nodes 2 units apart minimum.
- Every node has a "connections" object mapping side (top/right/bottom/left) to its outgoing target. Use extraEdges only if a node has more than 4 outgoing flows.
- Every node with a lane MUST specify laneId. Lanes are stacked in `order`.
- Never invent node ids that aren't in the response. Reuse existing ids from [STATE].
- Never emit XML.

You will receive [STATE] (current graph as JSON) and [REQ] (user request).
```

## Continuation

- `generateObject` returns validated object or throws. If Zod validation fails or JSON was truncated:
  - **Full mode**: single retry with hint "your last response failed schema validation; keep it minimal and complete".
  - **Patch mode**: cheaper — retry same way, patch is small.
- No multi-round state-diff needed (a full graph in one shot avoids the truncation cliff we had with commands). Retain a 2-round retry cap.

## Testing

- `graphSchema` self-check: 3 fixture graphs (empty, single-lane, multi-pool). Assert `GraphResponse.parse` succeeds.
- `graphToXml` self-check: given a fixture full graph, run through `graphToXml` → parse resulting XML with `bpmn-moddle` → verify node count + edges + coord bounds.
- `patchApply` self-check: fixture patch ops → assert final graph matches expected.
- Manual: run dev server, cover: empty→build, add lane, rename, remove, redesign into pools, incremental single-task addition.

## Independent side-quest — Phase 0 (128k budget)

Not blocking. Small change in `useChatLogic.ts` (or new `contextBudget.ts`): rough token count (`text.length / 4`) of concatenated history; drop oldest messages until under 128000. Ship whenever.

## Migration order

1. Add Zod schema + types (`graphSchema.ts`). Compiles standalone.
2. Add `coordSystem.ts` + `graphToXml.ts` + tests. Compiles standalone.
3. Add `graphExtract.ts` (read modeler → graph). Compiles standalone.
4. Add `patchApply.ts` + tests. Compiles standalone.
5. Rewrite `llmTransport.ts` to `generateObject` behind a **feature flag** (`useNewPipeline`) in Zustand.
6. Rewrite `useChatLogic.ts` — dual-path (old commands path stays until flag flip).
7. Flip flag; smoke test.
8. Delete old files (`bpmnCommands.ts`, `bpmnParser.ts`, `bpmnLayout.ts`) + Phase 0 add.

Each step is a green commit. Old pipeline stays runnable during migration so any regression is a single flag flip.

## Estimated size

- +600 LoC new (schema, xml gen, coord, patch, extractor, tests).
- −715 LoC removed (commands executor, parser, layout).
- Net **−115 LoC**.
- Prompt −3 KB.
- Bundle: roughly flat (`bpmn-moddle` moves from unused-tree-shakable to included; `bpmn-auto-layout` drops out).

## Out of scope (defer to later phases)

- Multi-agent / LangGraph.
- LLM-provided waypoints (mid-edge bends). Renderer auto-routes straight side-to-side for now.
- Grid snapping UX in canvas.
- Layout auto-optimizer for overlap resolution beyond simple dedup.

## Confirm before implement

- Is a feature-flagged dual path OK for the migration (rollback insurance), or should we cut over hard in one commit?
- Any preferred cell size other than 100 px, or default fine?
