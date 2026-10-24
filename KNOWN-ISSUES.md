# Known Issues

Living list of defects and gaps in the current codebase. Derived from the code on 2026-10-24, not carried over from older sprint notes. Backend-free improvements sourced from two reference repos are tracked in [REFERENCE-REPOS.md](REFERENCE-REPOS.md); corporate/backend items there are parked, not scheduled.

Baseline after P0–P2 + semantic validation + import: all 16 `src/lib/*.selfcheck.ts` pass, `bun run build` and `bun run lint` succeed, and the last build emits a ≈2.32 MB main chunk, per-provider SDK chunks, and a separate ≈149 KB `layout.worker` chunk. CI runs the same build, lint and selfcheck loop on Node 22.12 (`.github/workflows/ci.yml`).

Severity: **P1** = produces a wrong or partial diagram, or loses user work. **P2** = UX or quality defect with a clear workaround. **P3** = dead weight and stale docs.

## Resolved (2026-10-24)

Each item names the code that now handles it. These are code-path and fixture claims; the artifact/link path additionally has one recorded live run (see #14).

- **Render-failure persistence** — the graph is persisted only when `synced` is true; a failed `importXML` sets `renderError` and `lastFailedInput` and leaves the stored graph untouched (`src/features/chat/hooks/useChatLogic.ts`).
- **Fit-viewport** — every import path calls `canvas.zoom('fit-viewport', 'auto')` (`renderToModeler`, `importDiagram`, reset, zoom-fit button).
- **Manual-edit discard warning** — before a full re-import the hook compares the last XML it wrote with the live `saveXML` output and asks for confirmation when they differ.
- **Boot StrictMode banner** — the boot render effect uses a `cancelled` flag, and `BpmnCanvas` cancels pending imports per effect run, so the second StrictMode pass cannot double-import.
- **Keyboard config** — the modeler is created with only the properties panel modules and `BpmnImporterModule`; no custom keyboard module remains.
- **Raw parse error** — `parseRichGraph` maps a `JSON.parse` failure to "Model returned malformed JSON. Please retry or rephrase the prompt." and keeps the cause.
- **Split storage keys** — `bpmn-studio.richGraph.v1` is the only diagram store; the canvas autosave key and its code path are gone.
- **Export** — the toolbar downloads the current diagram as `diagram.bpmn` (`saveXML`) and `diagram.svg` (`saveSVG`).
- **429/timeout/abort** — `llmLimits.ts` defines retryable statuses, a 120 s request timeout and an `AbortController`; a cancel is treated as a non-error and clears progress (`llmTransport.ts`, `useChatLogic.ts`).
- **Chat persistence** — the last 50 messages are stored under `bpmn-studio.chat.v1` (`src/features/chat/chatHistoryStorage.ts`).
- **Dead code/deps** — the legacy command pipeline, unused continuation constants, apply-guard plumbing, lane-conversion stubs and the no-op modal are gone; `xmldom` and `@ai-sdk/react` are no longer declared. `bpmn-auto-layout` is declared again, pinned at `2.0.0-alpha.2`.
- **Pool gap** — `autoLayoutXml` runs `bpmn-auto-layout@2.0.0-alpha.2`, whose output keeps pools at least 80 px apart on the fixtures; `validateLayoutXml` rejects a smaller gap (`pool-gap`). Evidence: `autoLayout.selfcheck.ts` lays out `fixtures/twoPool.bpmn` and `fixtures/rich.bpmn`; `layoutValidate.selfcheck.ts` passes `fixtures/twoPool.bpmn` and the checked-in alpha output `fixtures/rich-laid-out.bpmn`, and fails a hand-built zero-gap fixture. Code-path and fixture evidence, not a live-model run.
- **Gateway same-row branches** — the alpha's layered placement puts a gateway's outgoing targets on different rows; `validateLayoutXml` rejects a gateway whose outgoing targets all sit on one row (`gateway-same-row`). Evidence: `fixtures/rich-laid-out.bpmn` has gateway `g1` branching to `sub1` and `erej` at different y positions and passes `layoutValidate.selfcheck.ts`. The failure path has no dedicated fixture yet.
- **Diagonal message flows** — `validateLayoutXml` reports `edge-diagonal`, and the layered output is orthogonal. Evidence: `layoutValidate.selfcheck.ts` asserts a diagonal fixture fails and the laid-out fixtures pass.
- **Edges through shapes** — `validateLayoutXml` reports `edge-through-shape` using Liang–Barsky segment clipping. Evidence: `layoutValidate.selfcheck.ts` asserts an obstacle fixture fails and the laid-out fixtures pass. Layout failures fall back to the base XML with a warning, so a regression degrades rather than blocks.
- **BPMN import** — `importBpmnXml` (`src/lib/bpmnImport.ts`) parses a `.bpmn` file with `bpmn-moddle`, maps processes, pools, flat lanes, message flows, artifacts, boundary events, subprocesses, conditions, default flows and the supported event definitions to RichGraph, then reuses the normal normalize/semantic/layout path. Unsupported structures are rejected with a list rather than dropped; DI is ignored and recomputed. The toolbar exposes a hidden file input. Evidence: `bpmnImport.selfcheck.ts` covers two-pool, artifact, group, link, subprocess, data-object and round-trip cases; browser smoke imported `contract-laid-out.bpmn` (36 elements, 37 flows, 4 data objects, 7 subprocess children) without a fallback banner.
- **Multiline prompt** — `FloatingPromptCard` now uses a `Textarea`: Enter submits, Shift+Enter inserts a newline, and the composer keeps the same submit/cancel states.
- **Task/event/loop coverage** — `NodeType` now includes `ManualTask`, `SendTask`, `ReceiveTask`, `BusinessRuleTask` and `InclusiveGateway`; `eventDefinition` covers message/timer/signal/error/escalation/conditional/link/terminate/compensate; `timer` preserves duration/date/cycle; `loop` supports standard and sequential/parallel multi-instance. The emitter, importer, prompt and semantic matrix were updated together. Evidence: `richGraphSchema.selfcheck.ts`, `graphToXml.selfcheck.ts` and `bpmnImport.selfcheck.ts` cover each field and a graph→XML→graph round-trip; browser smoke imported a connected file with signal start, manual task loop, error boundary, inclusive gateway, timer detail, send/receive tasks and terminate end with no warning.
- **Provider SDK split** — `buildModelInstance` uses dynamic imports per provider, so OpenAI/Anthropic/Gemini SDKs no longer load on first paint. Main chunk dropped from ≈2.64 MB to ≈2.32 MB raw (≈633 KB gzip); `providers.selfcheck.ts` covers the async builders.
- **Participant message flows** — message flows may start or end at a participant id; the importer, normalizer, semantic validator, multi-pool emitter, DI and layout accept participant endpoints. Evidence: import/emitter round-trip and E2E multi-pool fixture.
- **Event subprocess** — `bpmn:SubProcess` with `triggeredByEvent` imports and emits; exactly one start event with an allowed trigger is enforced, and sequence flows to the event subprocess are rejected. Evidence: import/emitter round-trip and semantic selfchecks, plus a Playwright fixture through the layout pipeline.
- **Transaction, CallActivity and nested boundary** — `bpmn:Transaction` imports with `method`/`protocol` and children; `bpmn:CallActivity` imports with `calledElement` and loops; boundary events attached to activities inside a subprocess now import and render in the host's scope. Evidence: `bpmnImport.selfcheck.ts` covers all three with graph→XML→graph round-trips; `e2e/app.spec.ts` imports nested-boundary and transaction fixtures through the layout pipeline.
- **Model-emitted ops** — `proposeGraphOps` returns a compact update/create/remove element/flow plan; `applyGraphEditPlan` applies it to a copy, validates schema and semantics, and falls back to full-graph editing for `needsFullGraph`, invalid ops or provider failure. Evidence: `richGraphOps.selfcheck.ts` covers update/create/remove/reject paths; E2E add-task makes exactly one model call; live DeepSeek rename returned one ops plan and applied in one API call.
- **Browser E2E** — Playwright starts Vite and a deterministic OpenAI-compatible mock server, then covers import, nested boundary import, transaction import, event-subprocess import, participant message flow import, explain mode, the custom structural dialog (apply and cancel), one-shot semantic repair, incremental add-task apply, manual shape-move preservation, and the full-import fallback discard prompt. Evidence: `e2e/app.spec.ts`, 11 tests passing locally. The suite is intentionally local-only; CI runs selfchecks only.
- **Incremental structural apply** — `diffGraphs` exposes `sameContainers`; when pools, lanes and process identity are unchanged, `useChatLogic` attempts `applyGraphOps` even for create/remove/reconnect ops instead of rebuilding the XML. Unsupported ops still return false and fall back to the full import path. Evidence: `graphDiff.selfcheck.ts` covers the container gate; live DeepSeek add-task edit rendered 26 shapes with the expected new service task. Manual-edit preservation is not yet browser-tested.
- **Agent loop safety** — `determineIntent` routes question-shaped prompts to read-only `explainRichGraph`; `repairRichGraph` runs once on semantic errors before blocking; structural diffs open a custom `ConfirmDialog` with a per-element summary, safe-action focus, Escape/overlay cancel, and the same dialog for manual-edit/import replacement. Evidence: live DeepSeek run on 2026-10-24: a question made exactly two API posts (classify + explain), returned an answer with element ids, and left the graph unchanged; a seeded invalid link StartEvent plus a rename made two posts (edit + repair), cleared the error and rendered 24 shapes; a lane-change prompt showed the dialog, **Apply change** added the `Legal` lane and moved the task, and **Keep current diagram** left the graph unchanged.
- **Semantic validation before render** — `validateGraphSemantics` (`src/lib/semanticValidate.ts`) runs on the normalized graph and blocks imports with duplicate ids, dangling flow/attachment/subprocess references, invalid event definitions, boundary events without an activity host/trigger, unpaired links, or gateways without in/out flows. No start, multiple starts, missing ends, boundary-without-trigger and one-out exclusive/event-based gateways are warnings. BPMN permits a process with no Start Event, so that case must not block. Evidence: `semanticValidate.selfcheck.ts` covers every rule; browser smoke confirmed warnings render and a valid graph renders clean.
- **Artifacts, groups, link events and a detached second pool** — the schema accepts `bpmn:TextAnnotation`, `bpmn:DataStoreReference` and `bpmn:Group` plus `eventDefinition: 'link'`, `text`, `linkName` and `group`. `graphToXml` emits the root `dataStore`, `category`/`categoryValue`, `textAnnotation`, `dataStoreReference`, `group`, `linkEventDefinition` and member `categoryValueRef` on the simple, lane and multi-pool paths. `normalizeRichGraph` skips artifacts in lane repair and warns `link-unpaired`; in a collaboration a lane-less artifact takes its pool from its association partner and a group from one of its members. Evidence: `richGraphSchema.selfcheck.ts`, `richGraphNormalize.selfcheck.ts` and `graphToXml.selfcheck.ts` assert the new elements and roots; `autoLayout.selfcheck.ts` lays out `fixtures/artifacts.bpmn`, `fixtures/two-pool-detached.bpmn` and `fixtures/link.bpmn`; `layoutValidate.selfcheck.ts` validates the laid-out XML of all three. Code-path and fixture evidence, not a live-model run.


## Open

### 1. Main chunk is still ≈2.3 MB — P2

`react`, `bpmn-js` and the properties panel load on first paint. Provider SDKs are now dynamic imports (OpenAI/Anthropic/Gemini chunks), which cut the main chunk from ≈2.64 MB to ≈2.32 MB raw. Vite still warns about the remaining size.

Fix direction: lazy-load the properties panel and consider splitting the bpmn-js/properties-panel vendor pair.

### 2. No test framework — P2

Coverage is the 16 `*.selfcheck.ts` scripts (`bun run test`) plus a local Playwright suite (`bun run e2e`) that imports a BPMN file, imports a nested boundary, imports a transaction, imports an event subprocess, imports participant message flows, asks a read-only question, applies/cancels the structural dialog, repairs a semantic error, applies a supported structural edit, preserves a manual shape move, and checks the fallback discard prompt. There are still no unit tests for `useChatLogic`, `useAppStore`, or the layout worker.

Fix direction: add a runner (Vitest) around the selfchecks, then cover the chat hook and the store.

### 3. API key in localStorage — P2

BYOK is a deliberate design constraint (`github-issue-setup.md`), but the key is readable by any script on the origin via the persisted `bpmn-ai-storage` blob (`src/store/useAppStore.ts`). There is no backend, so a key cannot be scoped or revoked server-side.

### 4. Fallback full import still discards manual edits after confirmation — P3

`useChatLogic` attempts `applyGraphOps` for supported element/flow ops whenever pools, lanes and process identity are unchanged (`sameContainers`); a manual shape move survives this path. Pool/lane/process changes, hosted shapes, artifacts, timer/loop/conditional creates and non-sequence flows still rebuild the XML. For those, the custom discard dialog protects manual edits, but accepting it discards them and undo is reset.

Fix direction: widen `applyGraphOps` to hosted/artifact/event cases; until then, keep the discard dialog mandatory.

### 5. Import rejects BPMN types outside the RichGraph subset — P2

The importer accepts the 24 supported types, including event subprocesses, transactions, call activities, nested boundary events, participant message-flow endpoints, the four extra task types, inclusive gateway, timer details, loops and all supported event definitions. It still rejects unknown event definitions and BPMN types outside the subset (for example complex gateways and nested lanes). Rejection is intentional (no silent loss), but it limits some corporate files.

Fix direction: add the remaining activity types and event subprocess support only when a target needs them; each needs schema/emitter/importer/prompt coverage and a round-trip fixture.

### 6. Multi-diagram support — P3

One stored graph, one `bpmn-studio.richGraph.v1` key, one canvas. Starting a new diagram means resetting the current one.

### 7. Single-pool lane tiling is content-derived — P3

Multi-pool collaborations split each pool's height equally across lanes (`buildMultiPool` in `src/lib/graphToXml.ts`). The single-pool emitter (`buildWithLanes`) still places boundaries at content midpoints (`computeLaneBoundaries`), so a lane with two rows can render taller than its neighbours. Cosmetic. With auto-layout on, `bpmn-auto-layout` rewrites lane bounds, so this only shows when layout is disabled or falls back.

### 8. Auto-layout depends on a pre-release — P2

`bpmn-auto-layout@2.0.0-alpha.2` is the only layout engine and it is an alpha (MIT, pinned). Its output is gated by `validateLayoutXml`, but an algorithm regression would degrade every diagram to the base geometry with only an amber warning. No upgrade path has been tested beyond this version, and `rich-laid-out.bpmn` is a checked-in snapshot of its current output.

Fix direction: when a stable 2.x ships, diff its output on all fixtures in `src/lib/fixtures/` before bumping the pin.

### 9. Participant left edges can be ragged — P3

The alpha lays out each pool's contents independently, so lane bands and pool margins do not always share a left edge. `layoutValidate` checks containment (`node-outside-lane`, `lane-outside-participant`) but not alignment, so this passes validation. Cosmetic.

### 10. Old renderer still present as the fallback path — P3

`richGraphToRender.ts` + `graphToXml.ts` still produce base geometry and DI, and `renderToModeler` keeps them live for `VITE_AUTO_LAYOUT=false` and every layout failure. This is intentional redundancy, not dead code; it also means the base path cannot be deleted without losing the fallback.

### 11. Expanded subprocess layout has no failure-path fixture — P3

`validateLayoutXml` skips containment for expanded subprocesses. `fixtures/artifacts.bpmn` now contains an expanded subprocess with visible children and `autoLayout.selfcheck.ts` / `layoutValidate.selfcheck.ts` assert it lays out and validates, so the happy path is covered. There is still no fixture that pins the skipped-containment branch itself, and no fixture asserts layout *inside* the subprocess beyond "no issues".

Fix direction: extend `layoutValidate.selfcheck.ts` to assert the subprocess children are non-overlapping and inside the expanded bounds, and add a failing containment fixture.

### 12. Canvas overlays are out of scope — P3

There are no sticky notes, numbered badges, `+` markers, or any other non-BPMN overlay on the canvas. Notes are expressed as `bpmn:TextAnnotation` elements in the graph instead. This is a deliberate boundary, not a pending defect; the renderer must not grow an overlay layer without an explicit request.

### 13. Participant order can flip when a message flow and link events coexist — P2

When one collaboration carries both a cross-pool message flow and a paired `link` event, the participant order in the laid-out XML can differ from the order of `graph.pools`. `validateLayoutXml` checks pool gaps and containment but never compares participant DI order with the declared order, so a flip passes validation. No fixture combines the two shapes: `two-pool-detached.bpmn` has the message flow and `link.bpmn` has the pair.

Fix direction: add a fixture with both, then assert participant DI order equals `graph.pools` order in `layoutValidate.selfcheck.ts`.

### 14. Artifact/link handling is verified only on one live happy path — P2

A DeepSeek + Chromium run on 2026-10-24 produced a two-pool graph containing a text annotation, a data store, a group frame and a paired `link` throw/catch, with no fallback warning; the exported `.bpmn` re-parsed with the expected invariants (README: Live verification). That closes the "no live-model evidence" gap for the simple case. Still untested live: a model omitting an artifact it was asked for, setting `group` to a name with no matching frame, reusing one `linkName` across more than two events, or pairing a link across pools. `link-unpaired` and the pool-inference fallback are warnings/fallbacks, not hard errors.

Fix direction: capture negative-prompt runs (missing frame name, three events sharing a link name, cross-pool link pair) and assert the resulting warnings and render outcome.

### 15. Prompt composer does not auto-grow — P3

Multiline input is now supported (`Textarea`, Enter submits, Shift+Enter adds a line), but the field stays one row tall and scrolls once the text exceeds its max height. Long structured briefs are still awkward to review.

Fix direction: auto-size the textarea up to its max height, then scroll; keep Enter/Shift+Enter behavior unchanged.

### 16. No reference-image input — P2

The app accepts text and produces a RichGraph; there is no file input, drop handler, image attachment or vision path (`src/features/chat`, `src/features/bpmn`, `src/lib`). A hand-arranged reference diagram can only be transcribed into a prompt by a human. Adding an image without a design would also invite the model to own coordinates, which the architecture forbids.

Fix direction: image upload → semantic extraction only (elements, flows, lanes, artifacts, link pairs) → normal RichGraph → existing layout pipeline. Keep coordinates and DI out of the model response, same as the current text path.

### 17. Lane-less flow nodes are emitted without a lane and their layout is not asserted — P2

`buildWithLanes` adds a node to `laneNodeMap` only when `laneId` is set (`src/lib/graphToXml.ts:399`); `buildMultiPool` also skips lane-less nodes when building `flowNodeRef` lists (`:514`). A task or subprocess without `laneId` therefore has no lane membership in the process, yet its DI shape is still emitted; `validateLayoutXml` has no rule for this case. The current target workaround represents a detached lower box as a second pool, which is not the same semantics as a subprocess outside lanes.

Fix direction: choose one contract — reject lane-less flow nodes when lanes exist, assign them to an explicit synthetic lane, or support them with a dedicated layout/validation path — then add a fixture with a subprocess outside lanes and assert process membership, containment and participant bounds.

### 18. Remaining BPMN type coverage gaps — P3

`NodeType` (`src/lib/graphSchema.ts`) now covers 24 types: 8 task types plus `bpmn:Transaction` and `bpmn:CallActivity`, exclusive/inclusive/parallel/event-based gateways, all common event definitions, timer details and loop markers. Event subprocesses use `bpmn:SubProcess` with `triggeredByEvent`. Still absent: complex gateways, inline `bpmn:DataObject`, nested lanes and compensation handlers beyond the event definition.

Fix direction: add types only when a target prompt needs them, wiring schema, emitter, import, normalize and prompt together. Do not add a type without a fixture that round-trips it.

### 19. No full reference-diagram regression corpus — P3

Artifact coverage is four fixtures plus one live two-pool graph (README: Live verification); there is no recorded prompt/graph pair for the full hand-arranged reference (≈36 elements, multiple callouts) and no visual or semantic diff against it. A future change can therefore regress the target shape while all current checks stay green.

Fix direction: store the prompt and the expected RichGraph for the target (no coordinates), then assert semantic equality plus layout invariants. Pixel diff only becomes meaningful if the overlay layer is ever built.

### 20. Compact-output budget is not measured — P3

The analyze prompt asks for compact output, and the transport performs one compact retry when a response hits the output limit, but no check records completion tokens or proves the retry produces valid JSON. A 30+ element prompt can still exhaust the 8192-token budget with no regression signal.

Fix direction: capture usage from a live run and add a transport selfcheck that feeds a truncated response and asserts the retry path emits a parseable graph.

## Suggested order

1. **Correctness guards** — participant order (#13) and negative artifact/link runs (#14). Small, prevents silent wrong output.
2. **Authoring workflow** — multiline prompt (#15), `.bpmn` import (#5), reference image (#16). Unblocks realistic inputs.
3. **Semantics** — lane-less node contract (#17), on-demand node types (#18), reference corpus (#19).
4. **Engineering** — test runner/E2E CI (#2), bundle split (#1), alpha upgrade plan (#8), token budget (#20).

## Document inventory

Historical, not a source of truth. Kept for context.

| File | Subject | Status |
|---|---|---|
| `github-issue-setup.md` | initial scaffold, 30/70 split | layout superseded; BYOK/storage rules still binding |
| `github-issue-sprint1-fix.md` | grid layout, component exports | superseded by floating UI |
| `github-issue-sprint1.5-ui-polish.md` | navbar, slate/indigo theme | navbar removed; palette still in use |
| `github-issue-sprint6-llm-refactor.md` | adopt Vercel AI SDK `streamText` | implemented in `src/lib/llmTransport.ts` |
| `github-issue-sprint8-token-optimization.md` | token budgeting | implemented: limits + compact retry |
| `github-issue-sprint9-pool-lane-rendering.md` | pool/lane DI via `bpmn-auto-layout` | revived: 2.0 alpha now writes DI in the layout stage |
| `github-issue-sprint10-incremental-json.md` | 100% incremental JSON commands | superseded by RichGraph full-state |
| `github-issue-sprint12-layout-fixes.md` | stacked lanes, missing names, duplicate nodes | fixed in `normalizeRichGraph` |

## Verification commands

```bash
# Node 22.12+ (CI pins setup-node 22.12)
bun run build
bun run lint
for f in src/lib/*.selfcheck.ts; do npx tsx "$f" || exit 1; done
```
