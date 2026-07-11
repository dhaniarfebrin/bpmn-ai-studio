# Semantic JSON Pipeline (RichGraph v1)

## Context

New pipeline architecture. Two "sources of truth":
1. **RichGraph JSON** — semantic model with element attributes/roles/descriptions. Stored in `localStorage`. Internal knowledge, NOT exposed to user (except `description` field).
2. **BPMN XML** — visual output rendered by bpmn-js. Derived from RichGraph.

User only sees the `description` field in chat. All element metadata is hidden.

Three stages:
1. **Analysis** — user prompt → RichGraph (LLM call, multimodal-capable)
2. **Editing** — user edit prompt + existing RichGraph → updated RichGraph (LLM call)
3. **Generation** — RichGraph → BPMN XML (deterministic code, no LLM)

## JSON Schema Draft (RichGraph v1)

Defined as Zod schema in `src/lib/richGraphSchema.ts`.

```ts
export const RichGraph = z.object({
  version: z.literal(1),

  // USER-FACING (only field shown in chat)
  description: z.string(),

  // Metadata (internal, persisted for history)
  meta: z.object({
    createdAt: z.string(),        // ISO 8601
    updatedAt: z.string(),        // ISO 8601
    originalPrompt: z.string(),
    editHistory: z.array(z.object({
      timestamp: z.string(),
      prompt: z.string(),
      summary: z.string(),        // 1-line diff summary
    })).default([]),
  }),

  // Process metadata
  process: z.object({
    id: z.string(),               // "Process_1"
    name: z.string(),             // "Leave Approval"
    kind: z.enum(['process', 'collaboration']),
    goal: z.string().optional(),  // What outcome the process achieves
  }),

  // Pools (optional, for collaboration diagrams)
  pools: z.array(z.object({
    id: z.string(),
    name: z.string(),
    role: z.string().optional(),          // e.g. "Vendor", "Customer"
    description: z.string().optional(),
  })).optional(),

  // Lanes (optional)
  lanes: z.array(z.object({
    id: z.string(),
    name: z.string(),
    order: z.number().int(),              // top-to-bottom order (0-based)
    poolId: z.string().optional(),
    role: z.string().optional(),          // Actor role in this lane
    responsibilities: z.array(z.string()).optional(),
  })).optional(),

  // Elements (nodes)
  elements: z.array(z.object({
    id: z.string(),
    type: NodeType,                       // reuse existing enum
    name: z.string(),
    label: z.string().optional(),         // display label (falls back to name)
    laneId: z.string().optional(),

    // Semantic description (internal — used by LLM for edit reasoning)
    description: z.string().optional(),

    // Type-specific attributes (all optional, LLM fills what applies)
    attributes: z.object({
      // Task attributes
      assignee: z.string().optional(),           // e.g. "HR Manager"
      inputs: z.array(z.string()).optional(),    // e.g. ["leave form", "employee id"]
      outputs: z.array(z.string()).optional(),   // e.g. ["approval decision"]
      duration: z.string().optional(),           // e.g. "2 hours", "1 day"
      system: z.string().optional(),             // e.g. "HRIS", "Slack" (for ServiceTask)

      // Event attributes
      trigger: z.string().optional(),            // "manual" | "timer" | "message" | ...

      // Gateway attributes
      condition: z.string().optional(),          // decision criteria
      branches: z.array(z.string()).optional(),  // possible outcomes

      // Free-form extension
      custom: z.record(z.string(), z.unknown()).optional(),
    }).optional(),

    // Layout hint (populated by generation stage; LLM may propose but code re-normalizes)
    layout: z.object({
      center: z.object({ x: z.number().int(), y: z.number().int() }),
      scale: z.number().min(0.5).max(2.0).default(1.0),
    }).optional(),
  })),

  // Flows (edges)
  flows: z.array(z.object({
    id: z.string(),
    from: z.string(),                     // source element id
    to: z.string(),                       // target element id
    kind: z.enum(['sequence', 'message']).default('sequence'),
    label: z.string().optional(),         // visible label
    condition: z.string().optional(),     // for conditional sequence flows
    description: z.string().optional(),   // internal reasoning
  })),
});
```

### Design decisions in the schema

- **`description` at top** — the only field the chat UI reads for the assistant message body.
- **`attributes` is a single flat object with optional fields per element type** — simpler than a discriminated union while still giving the LLM structured slots to fill.
- **`custom` map** — escape hatch for domain-specific attributes without schema churn.
- **`layout.center` is optional** — LLM can suggest coordinates, but the generation stage runs a deterministic layout pass to normalize (existing `coordSystem.normalizeCoords` + lane y-rule).
- **`flows` is a top-level array** (not `connections` per node) — clearer semantics; each flow is a first-class edge with its own metadata. Existing `Node.connections` in the current `FullGraph` becomes a rendering detail derived from `flows`.
- **`editHistory`** — audit trail. Cheap to store, useful for "undo last change" and debugging.

## Pipeline stages

### Stage 1 — Analysis (new diagram)

```
User prompt
   ↓
[LLM call: analyzer]
   system: RICH_GRAPH_ANALYZE_PROMPT
   user: prompt
   ↓
Response text → parse JSON → RichGraph.parse
   ↓
Persist to localStorage as `richGraph`
   ↓
Deterministic render: RichGraph → FullGraph → graphToXml → modeler.importXML
   ↓
Chat shows only `description` field
```

### Stage 2 — Editing (existing diagram)

```
User edit prompt
   ↓
Load `richGraph` from localStorage
   ↓
[LLM call: editor]
   system: RICH_GRAPH_EDIT_PROMPT
   user: `[STATE]\n{RichGraph JSON}\n\n[REQ]\n{edit prompt}`
   ↓
Response → updated RichGraph (full replacement)
   ↓
Append edit to `meta.editHistory`
   ↓
Persist updated RichGraph to localStorage
   ↓
Deterministic render → modeler.importXML
   ↓
Chat shows only new `description`
```

**Note**: Stage 2 output is a full updated RichGraph, not a patch. Rationale: with a rich semantic model, "patch ops" become brittle (which attribute changed on which element?). Full-state replacement is simpler and the schema is small enough to fit comfortably in one LLM response.

**Fallback**: If response fails Zod validation, one retry with `RETRY_HINT` (same pattern as current `generateGraph`).

### Stage 3 — Generation (deterministic, no LLM)

```
RichGraph
   ↓
richGraphToFullGraph()
   - Map elements[] → nodes[] with connections derived from flows[]
   - Copy pools/lanes (dropping semantic-only fields like role, responsibilities)
   - Run normalizeCoords + lane y-rule to fix layout
   ↓
FullGraph
   ↓
graphToXml (existing)
   ↓
XML string
   ↓
modeler.importXML
```

This stage is pure code — no LLM cost, deterministic, testable. Reuses existing `graphToXml.ts` and `coordSystem.ts`.

## LocalStorage design

Single key: `bpmn-studio.richGraph.v1`

```ts
type Persisted = {
  version: 1;
  savedAt: string;   // ISO
  graph: RichGraph;
};
```

Namespaced by version so future schema migrations are safe.

Reset behavior: reset button in Settings clears both `richGraph` and the modeler XML.

## System prompts (draft)

### `RICH_GRAPH_ANALYZE_PROMPT`
- Instruct the LLM to output ONLY the JSON matching RichGraph schema, no fences.
- Emphasize `description` field is user-facing — write it in the user's language.
- List each `attributes` slot with when to fill it (task → assignee/inputs/outputs, gateway → condition/branches, etc.).
- Include node types allowed and layout coord rules (same as current `GRAPH_SYSTEM_PROMPT`).

### `RICH_GRAPH_EDIT_PROMPT`
- Input contains `[STATE]` (current RichGraph) and `[REQ]` (user's edit request).
- Output: full updated RichGraph.
- Reuse existing element ids when unchanged. Only new elements get new ids.
- Append 1-line summary to `meta.editHistory`.
- Update `description` to reflect the new state (not the diff).

## Locked decisions

1. **Pipeline UX** — Semantic is the ONLY pipeline. Commands and Declarative modes are deleted. No feature flag.
2. **Edit strategy** — full-state replacement.
3. **Multimodal image input** — deferred (schema stays compatible, added later).
4. **`description` language** — always English.
5. **`editHistory` cap** — bounded to last 20 entries, drop oldest.

## Files to delete (Commands + Declarative pipelines)

**Commands pipeline artifacts:**
- `src/lib/bpmnCommands.ts`
- `src/lib/bpmnParser.ts`
- `src/lib/bpmnParser.selfcheck.ts`
- `src/lib/bpmnSemantic.ts`
- `src/lib/bpmnLayout.ts`

**Declarative pipeline artifacts:**
- `src/lib/graphExtract.ts`     (no longer needed — RichGraph in localStorage is the state)
- `src/lib/patchApply.ts`
- `src/lib/patchApply.selfcheck.ts`

**Prompts:**
- `SYSTEM_PROMPT` (commands) — remove from `src/lib/skill.ts`
- `GRAPH_SYSTEM_PROMPT` (declarative) — remove from `src/lib/skill.ts`

**Transport:**
- `generateGraph` and its helpers in `llmTransport.ts` — replaced by `analyzeRichGraph` and `editRichGraph`.

**Schema:**
- `src/lib/graphSchema.ts` — collapse: keep only `NodeType` (referenced by RichGraph). Delete `FullGraph`, `PatchGraph`, `PatchOp`, `Node`, `Lane`, `Pool`, `SideConnection`, `GraphResponse` — none are used in the semantic pipeline.

## Files to KEEP and refactor

- `src/lib/coordSystem.ts` — reused by renderer.
- `src/lib/graphToXml.ts` — refactor input type from `FullGraph` to a lightweight `RenderGraph` (subset built from RichGraph). Lane tiling fix from previous PR carries over.
- `src/lib/graphToXml.selfcheck.ts` — update to new input type.
- `src/lib/llmTransport.ts` — keep `streamLLMResponse`, `extractJson`, `collectStream`. Replace `generateGraph`/`preprocessGraph`/`parseGraphResponse` with `analyzeRichGraph`/`editRichGraph`.
- `src/lib/skill.ts` — replace with `RICH_GRAPH_ANALYZE_PROMPT` + `RICH_GRAPH_EDIT_PROMPT`.
- `src/store/useAppStore.ts` — remove `useNewPipeline` and `setUseNewPipeline`. Add `richGraph` slot + persist.
- `src/features/chat/hooks/useChatLogic.ts` — rewrite the entire pipeline branch to single semantic path.
- `src/components/SettingsModal.tsx` — remove pipeline toggle.

## Implementation phases

### Phase 1 — Delete + schema + storage
1. Create `src/lib/richGraphSchema.ts` with Zod schema above.
2. Update `src/store/useAppStore.ts`:
   - Remove `useNewPipeline` / `setUseNewPipeline`.
   - Add `richGraph: RichGraph | null`, `setRichGraph(g)`, `clearRichGraph()`.
   - Persist `richGraph` in `localStorage` under key `bpmn-studio.richGraph.v1`, load on init.
   - Enforce `editHistory` cap (20) inside `setRichGraph`.
3. Delete all files listed under "Files to delete".
4. Remove pipeline toggle from `src/components/SettingsModal.tsx`.

### Phase 2 — Deterministic renderer
5. Refactor `src/lib/graphToXml.ts`:
   - Define a small internal `RenderGraph` type (nodes with layout + flows + lanes/pools).
   - Add exported `richGraphToRenderGraph(rich: RichGraph): RenderGraph` that maps RichGraph → RenderGraph. Runs `normalizeCoords` + lane y-rule to fix layout.
   - `graphToXml` takes `RenderGraph`.
6. Update `src/lib/graphToXml.selfcheck.ts` to construct `RichGraph` inputs (or `RenderGraph` directly) and re-verify lane tiling invariants.
7. Add `src/lib/richGraphRender.selfcheck.ts` — round-trip check: RichGraph → RenderGraph → XML contains all element ids and lane refs.

### Phase 3 — LLM prompts + transport
8. Replace `src/lib/skill.ts` contents with `RICH_GRAPH_ANALYZE_PROMPT` + `RICH_GRAPH_EDIT_PROMPT`. Both English-only. Prompts explicitly document the RichGraph schema and require raw JSON output (no fences).
9. Refactor `src/lib/llmTransport.ts`:
   - Keep: `streamLLMResponse`, `extractJson`, `collectStream`.
   - Add: `analyzeRichGraph(prompt: string, customModel?: string): Promise<RichGraph>` — single LLM call + Zod parse + one retry.
   - Add: `editRichGraph(currentRichGraph: RichGraph, prompt: string, customModel?: string): Promise<RichGraph>` — sends `[STATE]\n{JSON}\n\n[REQ]\n{prompt}` + Zod parse + one retry.
   - Delete: `generateGraph`, `preprocessGraph`, `parseGraphResponse`, `RETRY_HINT` reused with new wording.

### Phase 4 — Chat integration
10. Rewrite the AI branch of `useChatLogic.ts`:
    - Load `richGraph` from store.
    - If `null` → `analyzeRichGraph(prompt)`.
    - Else → `editRichGraph(current, prompt)`.
    - Append `{ timestamp, prompt, summary }` to `meta.editHistory` (client-side, in `setRichGraph`).
    - Save via `setRichGraph`.
    - Render: `richGraphToRenderGraph` → `graphToXml` → `modeler.importXML`.
    - Push chat message with `richGraph.description` as display + payload.

### Phase 5 — Verification
11. Run `npx tsc --noEmit`, `bun run lint`, and all `*.selfcheck.ts` files.
12. Manual test: fresh diagram request, then 3 sequential edits. Verify:
    - Chat shows only the `description` field (no JSON).
    - localStorage `bpmn-studio.richGraph.v1` updates each time.
    - `editHistory` grows correctly and caps at 20.
    - Lane rendering has no gaps.

## Non-goals for this iteration

- No image input (deferred).
- No server-side storage — localStorage only.
- No collaboration/multi-user features.
- No migration of existing localStorage state — users start fresh.
- No "view internal JSON" debug panel (nice-to-have, not needed for MVP).

## Rollback

Each phase is a separate commit. Phase 1's deletion commit can be reverted alone to restore old pipelines. But since we're moving forward, the plan is one PR with all phases squashed.

## Branch

`refactor/semantic-pipeline` off `main`.
