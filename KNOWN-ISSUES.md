# Known Issues

Living list of defects and gaps in the current codebase. Verified against the code on 2026-10-24, not carried over from older sprint notes.

Baseline at time of writing: all 6 `src/lib/*.selfcheck.ts` pass, `bun run build` succeeds, bundle is 2,598 kB (694 kB gzip) in one chunk.

## Status after the optimization pass (2026-10-24)

Resolved or mitigated — see [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) for evidence:

- **1.** Per-provider output ceilings (`maxOutputTokens`) and a bounded continuation loop now exist; truncation is resumable instead of fatal. Not yet exercised against a live model.
- **2.** `normalizeRichGraph` prunes dangling flows deterministically before render, so a hallucinated id can no longer produce a silently broken arrow. The Zod schema still accepts them; the repair pass, not the validator, catches them.
- **3.** Elements without `laneId` are assigned to the lowest-order lane, lane boundaries are clamped monotonic, and gateway branches no longer cross lane bands. Verified in a browser fixture: 8/8 nodes inside their assigned lane.
- **10.** `MAX_CONTINUATION_ROUNDS` / `CONTINUATION_HINT` now have consumers; the unused-dependency list is unchanged.

Still open: 4, 5, 6, 7, 8, 9, 11, 12, 13, 14 and the ops/diff protocol.

## Multi-pool pass (2026-10-24, second)

Resolved:

- **Pools are now real BPMN participants.** One `<bpmn:participant>` + `<bpmn:process>` + `<bpmn:laneSet>` per pool, lanes grouped by `lane.poolId`, participant geometry derived from lane bands so pools stack without gaps. Previously only `pools[0]` was drawn and every lane landed in that single participant.
- **Cross-pool flows become `<bpmn:messageFlow>`.** Normalisation promotes a cross-pool `sequence` to `message` and downgrades a same-pool `message` to `sequence`; the emitter renders the former in the collaboration with its own DI edge.
- **Gateway `default` and flow `condition` reach the XML.** `default="<flowId>"` on the owning gateway, `<bpmn:conditionExpression>` on the flow.
- **Import warnings are visible.** A bpmn-js extension module forwards `importXML` warnings through the event bus into a store slice and an amber banner, instead of `console.warn` only.
- Lanes inside a pool now split equally, so lane heights no longer vary with content.

Still open in this area: node types stay at eight (no boundary events, subprocess, event-based gateway, data objects); edge routing has no obstacle avoidance; each AI response still replaces the whole diagram via `importXML`, so manual canvas edits and undo do not survive a prompt.


Severity: **P1** = produces a wrong or partial diagram, or loses user work. **P2** = UX or quality defect with a clear workaround. **P3** = dead weight and stale docs.

## P1

### 1. Truncated model output has no recovery

`MAX_TOKENS = 8192` is a hard ceiling (`src/lib/llmLimits.ts:1`) and the retry path reuses the same budget (`src/lib/llmTransport.ts:107-145`), so an oversized RichGraph truncates twice and then fails. The continuation machinery that was designed for this — `MAX_CONTINUATION_ROUNDS`, `COMMAND_BATCH_SIZE`, `CONTINUATION_HINT` (`src/lib/llmLimits.ts:2-5`) — has no consumers anywhere in `src/`.

Impact: large processes (many lanes, long attribute blocks) fail permanently. The chat shows an error and no diagram.

Fix direction: wrap `collectStream` in a bounded continuation loop that re-prompts with partial state, or shrink the payload (drop `description`/`attributes` from `[STATE]`, cap element count per request).

### 2. Dangling flow references are accepted silently

`RichGraph` validates shape but not referential integrity — no `superRefine` ties `flows[].from/to` back to `elements[].id` (`src/lib/richGraphSchema.ts:76-96`). `graphToXml` emits the semantic `<bpmn:sequenceFlow>` and then drops the DI edge when a bound is missing (`src/lib/graphToXml.ts:214-218`, `filter(Boolean)`).

Impact: a hallucinated id yields a diagram with a missing arrow and no error. Only an import warning appears in the console.

Fix direction: add a `superRefine` rejecting flows whose endpoints do not exist, so the existing retry hint fires instead of producing a silently broken diagram.

### 3. One element without `laneId` distorts every lane

In a collaboration diagram, nodes without `laneId` are excluded from `flowNodeRef` but still expand the pool bounds (`src/lib/graphToXml.ts:166-171` builds the map by `laneId` only, `:179` writes the refs, `:190-194` sizes the pool from every node). Measured with a single orphan node at `y=20`: lane heights came out `268px` and `1690px` instead of an even split.

Impact: lanes look broken and the orphan sits outside every lane box. **Fixed** by lane assignment in `normalizeRichGraph` plus the boundary clamp.

Remaining: lane heights stay content-driven, so a lane with two rows renders taller than its neighbours (265/362/265 px in the fixture). Cosmetic, not a correctness bug.

### 4. A failed render still persists the new graph

`setRichGraph(result)` runs outside the render `try` block (`src/features/chat/hooks/useChatLogic.ts:104-113`). If `importXML` throws, the canvas keeps the old diagram while localStorage and the next `editRichGraph` call use the new one.

Impact: canvas and stored state diverge; the user's next prompt silently edits a diagram they cannot see.

Fix direction: persist only after a successful render, or persist and surface a "reload to resync" state.

### 5. No streaming feedback in the chat

`collectStream` drains the whole generator before anything is displayed (`src/lib/llmTransport.ts:92-99`); the UI only knows `isLoading`. A slow model plus a large diagram leaves the screen frozen for tens of seconds with no progress.

Fix direction: surface `text_delta` as a partial-JSON indicator, or show elapsed time and token count while the JSON streams.

## P2

### 6. Manual canvas edits are destroyed by the next prompt

The chat pipeline re-imports a complete XML document (`renderToModeler`, `src/features/chat/hooks/useChatLogic.ts:12-18`). Anything the user moved, renamed or added in bpmn-js is overwritten without warning, because `RichGraph` is the only source of truth.

Fix direction: on import, diff the modeler against the stored graph and warn, or disable direct canvas editing.

### 7. Parser errors surface raw

A truncated response produces e.g. `SyntaxError: Expected ',' or '}' after property value in JSON at position 54`, after two wasted LLM calls. `parseRichGraph` propagates the native JSON error (`src/lib/richGraphParse.ts:90-95`).

Fix direction: map `SyntaxError` to a "response was cut off — try a smaller change" message and reuse `lastFailedInput`.

### 8. Single 694 kB gzip chunk

`react`, `bpmn-js`, the properties panel and all four provider factories load on first paint; the build itself warns about chunk size. No dynamic imports exist.

Fix direction: lazy-load the properties panel and non-selected provider SDKs.

### 9. No diagram export

`saveXML` is only used for the local autosave key (`src/features/bpmn/BpmnCanvas.tsx:89`). There is no way to download the `.bpmn` file the app generates.

## P3

### 10. Dead code and unused dependencies

- `xmldom`, `bpmn-moddle`, `@ai-sdk/react`, `bpmn-auto-layout`: declared in `package.json`, zero imports under `src/`.
- `MAX_CONTINUATION_ROUNDS`, `COMMAND_BATCH_SIZE`, `CONTINUATION_HINT`: declared only.
- `handleLaneConversionConfirm` / `handleLaneConversionCancel` are no-op stubs kept alive by a modal that never opens (`showLaneConversionModal: false`).
- `bpmnLayout.ts`, `bpmnCommands.ts`, `bpmnParser.ts`, `bpmnSemantic.ts`: referenced by old sprint docs, deleted from the tree.

### 11. Two localStorage keys for one diagram

`bpmn-studio.richGraph.v1` (source of truth, `src/lib/richGraphStorage.ts:3`) and `bpmn-ai-saved-diagram` (canvas autosave, `src/features/bpmn/BpmnCanvas.tsx:13`) are written independently and can disagree after a failed render.

### 12. API key lives in localStorage

BYOK is a deliberate design constraint (`github-issue-setup.md`, strict rules), but the key is readable by any script on the origin via the persisted `bpmn-ai-storage` blob (`src/store/useAppStore.ts:87-92`). There is no backend, so there is also no way to scope or revoke a key server-side.

### 13. Documentation drift

`CLAUDE.md` previously described a 30/70 grid layout, a static ChatWindow and a planned Anthropic integration; all three are wrong as of the floating-UI and RichGraph cutover. Rewritten on 2026-10-24.

### 14. No test framework

Coverage is six hand-run `*.selfcheck.ts` scripts. Nothing enforces them in CI, and there is no test for the chat hook, the store, or `useChatLogic`'s failure paths.

## Document inventory

Historical, not a source of truth. Kept for context.

| File | Subject | Status |
|---|---|---|
| `github-issue-setup.md` | initial scaffold, 30/70 split | layout superseded; BYOK/storage rules still binding |
| `github-issue-sprint1-fix.md` | grid layout, component exports | superseded by floating UI |
| `github-issue-sprint1.5-ui-polish.md` | navbar, slate/indigo theme | navbar removed; palette still in use |
| `github-issue-sprint6-llm-refactor.md` | adopt Vercel AI SDK `streamText` | done (`src/lib/llmTransport.ts:73`) |
| `github-issue-sprint8-token-optimization.md` | token budgeting | partial — see issue 1 |
| `github-issue-sprint9-pool-lane-rendering.md` | pool/lane DI via `bpmn-auto-layout` | superseded — renderer writes DI directly |
| `github-issue-sprint10-incremental-json.md` | 100% incremental JSON commands | superseded by RichGraph full-state |
| `github-issue-sprint12-layout-fixes.md` | stacked lanes, missing names, duplicate nodes | old pipeline gone; see issue 3 for the current variant |
| `.kilo/plans/*.md` | dated design notes, 2026-07-10 → 07-12 | one open item: continuation design in the cheap-model plan |

## Verification commands

```bash
bun run build                                  # tsc -b + vite build
for f in src/lib/*.selfcheck.ts; do npx tsx "$f"; done
```
