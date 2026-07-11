# Exploration: Declarative Schema Pipeline Refactor

Goal: assess feasibility, scope, and trade-offs before committing. No code yet.
Branch: `refactor/declarative-schema-pipeline`.

## User's 6 proposals (summarised)

1. Limit context window to 128k.
2. Adopt LangChain as base framework (model init, prompt, structured JSON output).
3. Add a coordinate system to the canvas.
4. Agent output = declarative JSON: per element `{ center, scale, side-connections top/right/bottom/left }`.
5. Convert that JSON → BPMN XML, render via bpmn-js.
6. Simpler prompt/tools — agent only emits JSON, never full XML.

Points 3–6 are one coherent pipeline change. 1 and 2 are independent knobs.

## Current architecture snapshot (verified)

- LLM stack: Vercel AI SDK v6 (`ai`, `@ai-sdk/openai|anthropic|google`) + `createOpenAI` for router. Structured output NOT used yet — we hand-parse markdown JSON blocks.
- Output DSL: imperative commands (`APPEND_AFTER`, `CREATE_NODE`, `MOVE_TO_LANE`, `LAYOUT_PLAN`, etc). Applied to a live bpmn-js modeler via `applyCommands` in `src/lib/bpmnCommands.ts` (500+ LoC).
- Layout: custom `autoLayoutCanvas` for lane/pool cases + `bpmn-auto-layout` (`layoutProcess`) for plain processes. `bpmn-auto-layout` already installed and used in `src/lib/bpmnLayout.ts`.
- Continuation loop: state-diff continuation with 3 rounds, batch apply.
- Bundle today: ~2.56 MB minified, 683 KB gzip.

## Per-option feasibility

### 1) 128k context window limit
- Meaning options:
  - a) Cap **history messages** we send so input stays <128k. Currently `messages.slice(-10)` — no token counting.
  - b) Restrict model selection to those supporting ≥128k context.
- Feasibility: **easy**. Add rough token counter (4 chars ≈ 1 token) and trim history.
- Scope: ~30 LoC in `useChatLogic.ts` or a new `contextBudget.ts`.
- **Independent** of the schema refactor. Ship anytime.

### 2) LangChain as base framework
- Browser-safe: `@langchain/core`, `@langchain/openai`, `@langchain/anthropic`, `@langchain/google-genai` all publish ESM, work in Vite. Some deep utilities pull `node:crypto`/`node:fs` — for pure `ChatModel` + `withStructuredOutput`, works fine.
- Structured output: `model.withStructuredOutput(zodSchema)` returns parsed object, uses tool_choice on OpenAI/Anthropic/Gemini automatically.
- **But**: Vercel AI SDK v6 (already installed) has the same feature — `generateObject({ schema, ... })` and `streamObject`. Same Zod-based structured output with tool_choice under the hood.
- Bundle impact: LangChain core alone ≈ 400–600 KB minified; provider packages +150 KB each. Full stack likely +1.5–2 MB. Current bundle 2.56 MB → 4+ MB.
- Verdict: **feasible but low-value swap**. If the reason for LangChain is structured output, we get that without swapping frameworks. Recommend: **keep AI SDK, use `generateObject`**. Only migrate to LangChain if we need LangGraph agents, tool routing, or built-in memory abstractions — none of which apply here yet.

### 3) Coordinate system on canvas
- bpmn-js already uses standard BPMN DI coords (SVG pixels). "Add a coord system" interpretations:
  - a) Visible grid overlay (paper-like guides). Trivial — SVG overlay or existing `diagram-js-grid-bg` module.
  - b) Snapping to a grid so element positions round to nice numbers. Feasible via existing `diagram-js-grid-snapping`.
  - c) Abstract logical grid the LLM reasons about ("col 0–20, row 0–10"), we translate to pixels. Feasible — a mapping layer, ~50 LoC.
  - d) Replace bpmn-js renderer with a custom one. **Massive rewrite. Reject.**
- Best fit with option 4: (c) — LLM uses logical coords, we translate. Alt: LLM uses raw pixels directly.
- Verdict: **feasible, small scope**.

### 4) Declarative JSON with per-node center/scale + 4-side connections
- Schema sketch:
  ```ts
  {
    lanes?: [{ id, name, order }],
    nodes: [
      { id, type, name?, laneId?, center: {x,y}, scale?: number,
        connections?: {
          top?:    { toId, kind?: 'sequence'|'message', label? },
          right?:  { ... },
          bottom?: { ... },
          left?:   { ... }
        }
      }
    ]
  }
  ```
- Fit to BPMN:
  - Node types map 1:1.
  - Coords + scale: writeable as `<bpmndi:BPMNShape><dc:Bounds x=… y=… width=… height=…/></bpmndi:BPMNShape>`.
  - Edges (4-side): we compute waypoints from source-side + target-side. Handles most flows.
  - **Cap of 4 outgoing per node** could hurt gateways with 3+ branches — but a gateway rarely has >3, and the model can add a chained gateway. Acceptable.
- LLM-friendliness: **very high** — one flat structure, no imperative reasoning, no ID-invention hazard (schema forces consistency).
- Verdict: **feasible and cleaner than current commands**.

### 5) JSON → XML → render
- Two implementation options:
  - a) Hand-build BPMN 2.0 XML from JSON via string templating (`<bpmn:process>`, `<bpmn:sequenceFlow>`, `<bpmndi:BPMNDiagram>` w/ DI). Straightforward — ~200 LoC for full coverage.
  - b) Use `bpmn-moddle` (already in `package.json`, unused so far) to build a semantic model programmatically, then serialize. More robust.
- Coord handling:
  - LLM-provided coords → written directly into `dc:Bounds` + `di:waypoint`.
  - OR: emit semantic-only XML (no coords) and let `bpmn-auto-layout` (`layoutProcess`) add them — the library we already use in `bpmnLayout.ts`. **Downside:** ignores option 4's spatial intent.
  - **Recommended default**: try LLM coords first; fall back to `bpmn-auto-layout` if LLM omits or produces overlapping coords.
- Rendering: `modeler.importXML(xml)` — already the code path used for `replace_xml`.
- Verdict: **feasible, small–medium scope**.

### 6) Simpler prompt / tools instead of full-XML output
- Same insight as (4). Once structured output (Zod schema) is enforced, the prompt drops all the "output must be JSON commands / never XML / here are 12 command shapes" scaffolding. Estimated prompt shrink: 4 KB → ~800 bytes.
- Verdict: **falls out naturally from (4)+(5)**.

## Scope of change — code delta estimate

### Files replaced or heavily rewritten
- `src/lib/skill.ts` — new short prompt, ~-80% length.
- `src/lib/llmTransport.ts` — switch to `generateObject` (or `streamObject`) with Zod schema. Continuation may still be needed but far rarer since output is bounded by schema.
- `src/lib/bpmnParser.ts` — mostly deletable; schema validation replaces tolerant parsing. Keep small XML fallback path if desired.
- `src/lib/bpmnCommands.ts` — `applyCommands` and all command executors become obsolete. `autoLayoutCanvas` also mostly obsolete. **~-500 LoC delete.**
- `src/features/chat/hooks/useChatLogic.ts` — replace command-apply branch with "generate XML → import". Continuation loop simplifies.

### Files added
- `src/lib/schema.ts` — Zod schema for the new DSL (nodes, connections, lanes).
- `src/lib/schemaToXml.ts` — JSON → BPMN 2.0 XML (semantic + DI) generator.
- `src/lib/coordSystem.ts` — optional logical coord translation.

### Files unchanged
- `src/features/bpmn/BpmnCanvas.tsx` — bpmn-js still renders.
- Router provider, Zustand store, floating layout — untouched.

**Rough diff**: ~+500 LoC new, ~-700 LoC removed. Net **smaller** codebase.

## Risks and open questions

1. **LLM spatial reasoning is weak.** Asking cheap models for pixel-perfect coords is unreliable. Practical fix: LLM emits logical grid coords (`{col: 3, row: 1}`); we translate. Overlapping cells → snap to next free cell.
2. **Multi-branch gateways** (>4 outgoing) don't fit the side model. Detect at schema time and fall back to chained gateways or explicit `edges: [...]` array override.
3. **Incremental edits** ("add one task") become "regenerate whole diagram" unless we add a diff mode. Currently the app's chat is edit-heavy — losing incremental updates is a UX regression.
   - Mitigation: schema supports both `full` (replace) and `patch` (add/remove/move nodes) shapes. Keep continuation loop for patch mode.
4. **`bpmn-moddle` vs string templating.** `bpmn-moddle` gives correctness guarantees but adds bundle weight (it's already installed but currently tree-shaken — actual usage will pull it in fully). String templating is smaller but easier to get wrong. Preference: `bpmn-moddle` for correctness.
5. **Bundle size** stays roughly the same or shrinks (we drop command executor + custom layout, add schema/xml generator). **Adding LangChain would bloat bundle to ~4 MB.** Recommend against LangChain.
6. **Continuation still needed** if output truncated (cheap models). Structured output helps because partial JSON via `streamObject` yields typed partials — resumption is easier than today.

## Recommendation

Do the following as a phased refactor:

**Phase 0 (independent, ship anytime)**
- Add 128k input budget (option 1). Simple token-count + history trim.

**Phase 1 — Structured output on current stack, no framework swap**
- Add Zod schema for a new declarative DSL (option 4).
- Use AI SDK `generateObject` (already installed) — do NOT adopt LangChain (option 2 rejected as low value / high cost).
- Emit semantic XML from JSON (option 5), let `bpmn-auto-layout` add coords initially.
- Drop `applyCommands`/`autoLayoutCanvas` code.
- Retain a small XML raw-import fallback for edge cases.

**Phase 2 — LLM-controlled coords (option 4 in full)**
- Add logical grid coord system (option 3c).
- Extend schema with `center` + `scale` + side connections.
- Renderer prefers LLM coords, falls back to `bpmn-auto-layout` if missing/invalid.

**Phase 3 — Patch mode (retain incremental UX)**
- Add `mode: 'full' | 'patch'` in schema. Patch operations: add/remove/rename/relocate nodes, add/remove edges.

## What "no" looks like

If phasing feels too big:
- Stop after Phase 1. Same bpmn-js rendering, way simpler prompt, structured output, +delete 500 LoC. Wins already.
- Skip Phase 2 unless spatial control demonstrably improves lane assignments beyond what the current LAYOUT_PLAN provides.
- Reject LangChain entirely unless we later add multi-agent flows.

## Next step

Confirm this direction (or push back on the phasing). Then I'll write a concrete implementation plan for Phase 0 + Phase 1 and start the branch work. This exploration file lives on `refactor/declarative-schema-pipeline` for reference.
