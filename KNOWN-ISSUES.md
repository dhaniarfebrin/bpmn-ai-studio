# Known Issues

Living list of defects and gaps in the current codebase. Derived from the code on 2026-10-24, not carried over from older sprint notes. Backend-free improvements sourced from two reference repos are tracked in [REFERENCE-REPOS.md](REFERENCE-REPOS.md); the prioritized P0–P3 gap register is in [FUTURE.md](FUTURE.md). Corporate/backend items remain parked.

Baseline after P0–P2 + semantic validation + import + the reliability passes: all 16 `src/lib/*.selfcheck.ts` pass, 39 Vitest unit tests pass, `bun run build` and `bun run lint` succeed, and the last build emits a ≈800 KB main chunk, a lazy ≈1.5 MB canvas chunk, per-provider SDK chunks, and a separate ≈149 KB `layout.worker` chunk. CI runs build, lint, selfchecks, unit tests and Playwright Chromium on Node 22.20 (`.github/workflows/ci.yml`).

Severity: **P1** = produces a wrong or partial diagram, or loses user work. **P2** = UX or quality defect with a clear workaround. **P3** = dead weight and stale docs.

## Resolved (2026-10-24, plus the 2026-10-25 reliability pass)

Each item names the code that now handles it. These are code-path and fixture claims; the artifact/link path additionally has one recorded live run (see Resolved).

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
- **Multiline prompt** — `FloatingPromptCard` uses a `Textarea`: Enter submits, Shift+Enter inserts a newline, and the field auto-grows to 128 px and shrinks back.
- **Task/event/loop coverage** — `NodeType` now includes `ManualTask`, `SendTask`, `ReceiveTask`, `BusinessRuleTask`, `InclusiveGateway` and `ComplexGateway`, plus `isForCompensation` on activities; `eventDefinition` covers message/timer/signal/error/escalation/conditional/link/terminate/compensate; `timer` preserves duration/date/cycle; `loop` supports standard and sequential/parallel multi-instance. The emitter, importer, prompt and semantic matrix were updated together. Evidence: `richGraphSchema.selfcheck.ts`, `graphToXml.selfcheck.ts` and `bpmnImport.selfcheck.ts` cover each field and a graph→XML→graph round-trip; browser smoke imported a connected file with signal start, manual task loop, error boundary, inclusive gateway, timer detail, send/receive tasks and terminate end with no warning.
- **Provider SDK split** — `buildModelInstance` uses dynamic imports per provider, so OpenAI/Anthropic/Gemini SDKs no longer load on first paint. Main chunk dropped from ≈2.64 MB to ≈2.32 MB raw (≈633 KB gzip); `providers.selfcheck.ts` covers the async builders.
- **Participant message flows** — message flows may start or end at a participant id; the importer, normalizer, semantic validator, multi-pool emitter, DI and layout accept participant endpoints. Evidence: import/emitter round-trip and E2E multi-pool fixture.
- **Participant order guard** — `validateLayoutXml` rejects DI participant order that differs from collaboration declaration order. `participant-order.bpmn` combines a cross-pool message flow with a link pair; the selfcheck also proves a reversed hand-built XML fails.
- **Negative artifact/link cases** — deterministic mock runs cover a group reference with no frame (amber warning), three link events sharing one name (semantic block, graph unchanged), and a link pair across pools (amber `link-cross-pool` warning). `group-missing` and `link-cross-pool` were added. Live negative prompts remain optional model-behaviour evidence.
- **Nested lanes** — `RichGraphLane.parentLaneId` preserves `childLaneSet` hierarchy; import, normalization, emitter (recursive `childLaneSet`) and renderer row placement handle it; round-trip and E2E fixtures cover it.
- **Expanded subprocess geometry** — validation checks same-plane child containment and nested-plane child overlap; failure fixtures cover both branches.
- **Hosted/annotation incremental edits** — `applyGraphOps` creates boundary events, subprocess children and text annotations/associations without a full re-import; E2E proves manual moves survive these edits.
- **Manual canvas persistence** — `BpmnCanvas` saves the live XML after a debounced `commandStack.changed`, but only when it differs from the XML last written by the app (`markProgrammaticCanvasXml`). The draft is keyed by `richGraph.meta.updatedAt`; boot renders the canonical graph first, then imports the draft. E2E moves a shape, opens a fresh page, and checks the position survives.
- **Previous diagram restore** — the last five pre-edit graph/XML pairs are stored in `bpmn-studio.graphSnapshots.v1`; the prompt card exposes a restore button with a destructive confirmation. E2E adds a task, restores, and checks the task is gone.
- **Settings/provider hardening** — Settings starts from the stored provider, can clear the key, and says the key goes only to the selected provider. Anthropic model fetches now send the browser-access header; the prompt default follows the fetched model list and ignores a model id left over from another provider.
- **Security headers** — `public/_headers` supplies CSP, no-referrer, nosniff and a permissions policy for Cloudflare Pages; `DEPLOY.md` documents Access and the release smoke test. Access must still be enabled in the Cloudflare dashboard.
- **Privacy gate and onboarding** — first run shows a non-dismissible privacy notice (provider data flow, localStorage key, no revocation). Settings adds provider key links, explicit Test connection, Explore sample, and a supported-import help block; a failed model fetch no longer persists the key. The privacy acknowledgment is persisted in `useAppStore`.
- **Completion feedback** — successful generation, edit, answer, import and restore set a toast with an accessible live region; a hidden tab title is marked until the user returns.
- **Partial import diagnostic** — unsupported nodes/artifacts/event definitions and flows touching them are omitted with a `skipped` list; the import summary and amber warning surface the first entries instead of rejecting the whole file.
- **Browser E2E in CI** — CI installs Chromium and runs the 25-test Playwright suite after unit tests.
- **Storage quota and draft durability** — `saveRichGraph` reports write failure and appends a visible warning; the canvas keeps the last successfully saved XML for a synchronous `pagehide` flush and clears it on programmatic replacement.
- **Copy and dialog accessibility** — user-facing strings are English-only (intent detection still recognizes Indonesian prompts); the restore control renders without a key; Radix dialog descriptions are wired without the missing-description warning.
- **Fallback position preservation** — when containers are unchanged but an unsupported op forces a re-import, existing shape positions are captured and restored; connections are re-routed. Container changes still require explicit discard. Evidence: E2E timer-boundary fallback keeps a manual move.
- **Unit test runner** — Vitest + jsdom + Testing Library. `src/store/useAppStore.test.ts` covers configuration, persistence and warnings; `useChatLogic.test.tsx` covers persisted chat, draft input and the unconfigured submit guard; `autoLayout.test.ts` covers the inline fallback when no Worker exists; `llmTransport.test.ts` covers usage reporting and the length-truncated compact retry; `canvasDraftStorage.test.ts` and `graphSnapshotStorage.test.ts` cover draft revisioning, restore snapshots and malformed storage; `providerModels.test.ts` covers the Anthropic browser-access header. `richGraphStorage.test.ts` covers quota failure; `OnboardingGate.test.tsx` covers the privacy gate; `providerModels.test.ts` also covers connection checks. `bun run test` now runs the selfchecks and 28 unit tests; CI uses the same command.
- **Token budget signal** — `streamLLMResponse` emits provider usage on its finish event, and a unit test proves a `finishReason: 'length'` response is retried compactly and parsed. Live usage capture remains optional.
- **Canvas lazy split** — `App` loads `BpmnCanvas` with `React.lazy` + `Suspense`. The main chunk fell from ≈2.33 MB to ≈796 KB raw (≈218 KB gzip); bpmn-js, the properties panel and its CSS now load as a ≈1.5 MB canvas chunk. E2E still passes; further splitting inside that chunk is optional.
- **Lane-less flow-node contract** — `graphToXml` rejects a non-artifact node with no lane when lanes exist instead of emitting a shape without `flowNodeRef`; `graphToXml.selfcheck.ts` covers the throw.
- **Prompt auto-grow** — the prompt textarea grows up to 128 px and shrinks back, while Enter still submits and Shift+Enter inserts a newline. Evidence: E2E height check.
- **Event subprocess** — `bpmn:SubProcess` with `triggeredByEvent` imports and emits; exactly one start event with an allowed trigger is enforced, and sequence flows to the event subprocess are rejected. Evidence: import/emitter round-trip and semantic selfchecks, plus a Playwright fixture through the layout pipeline.
- **Transaction, CallActivity and nested boundary** — `bpmn:Transaction` imports with `method`/`protocol` and children; `bpmn:CallActivity` imports with `calledElement` and loops; boundary events attached to activities inside a subprocess now import and render in the host's scope. Evidence: `bpmnImport.selfcheck.ts` covers all three with graph→XML→graph round-trips; `e2e/app.spec.ts` imports nested-boundary and transaction fixtures through the layout pipeline.
- **Model-emitted ops** — `proposeGraphOps` returns a compact update/create/remove element/flow plan; `applyGraphEditPlan` applies it to a copy, validates schema and semantics, and falls back to full-graph editing for `needsFullGraph`, invalid ops or provider failure. Evidence: `richGraphOps.selfcheck.ts` covers update/create/remove/reject paths; E2E add-task makes exactly one model call; live DeepSeek rename returned one ops plan and applied in one API call.
- **Browser E2E** — Playwright starts Vite and a deterministic OpenAI-compatible mock server, then covers import, nested boundary import, transaction import, event-subprocess import, participant message flow import, nested lanes, prompt growth, negative artifact/link cases, incremental and fallback edit preservation, manual reload persistence, previous-state restore, settings key clearing, explain mode, the custom structural dialog (apply and cancel), one-shot semantic repair, incremental add-task apply, manual shape-move preservation, and the full-import fallback discard prompt. Evidence: `e2e/app.spec.ts`, 25 tests passing locally. CI runs selfchecks, unit tests and the browser E2E suite.
- **Incremental structural apply** — `diffGraphs` exposes `sameContainers`; when pools, lanes and process identity are unchanged, `useChatLogic` attempts `applyGraphOps` even for create/remove/reconnect ops instead of rebuilding the XML. Unsupported ops still return false and fall back to the full import path. Evidence: `graphDiff.selfcheck.ts` covers the container gate; live DeepSeek add-task edit rendered 26 shapes with the expected new service task. Manual-edit preservation is not yet browser-tested.
- **Agent loop safety** — `determineIntent` routes question-shaped prompts to read-only `explainRichGraph`; `repairRichGraph` runs once on semantic errors before blocking; structural diffs open a custom `ConfirmDialog` with a per-element summary, safe-action focus, Escape/overlay cancel, and the same dialog for manual-edit/import replacement. Evidence: live DeepSeek run on 2026-10-24: a question made exactly two API posts (classify + explain), returned an answer with element ids, and left the graph unchanged; a seeded invalid link StartEvent plus a rename made two posts (edit + repair), cleared the error and rendered 24 shapes; a lane-change prompt showed the dialog, **Apply change** added the `Legal` lane and moved the task, and **Keep current diagram** left the graph unchanged.
- **Semantic validation before render** — `validateGraphSemantics` (`src/lib/semanticValidate.ts`) runs on the normalized graph and blocks imports with duplicate ids, dangling flow/attachment/subprocess references, invalid event definitions, boundary events without an activity host/trigger, unpaired links, or gateways without in/out flows. No start, multiple starts, missing ends, boundary-without-trigger and one-out exclusive/event-based gateways are warnings. BPMN permits a process with no Start Event, so that case must not block. Evidence: `semanticValidate.selfcheck.ts` covers every rule; browser smoke confirmed warnings render and a valid graph renders clean.
- **Artifacts, groups, link events and a detached second pool** — the schema accepts `bpmn:TextAnnotation`, `bpmn:DataStoreReference` and `bpmn:Group` plus `eventDefinition: 'link'`, `text`, `linkName` and `group`. `graphToXml` emits the root `dataStore`, `category`/`categoryValue`, `textAnnotation`, `dataStoreReference`, `group`, `linkEventDefinition` and member `categoryValueRef` on the simple, lane and multi-pool paths. `normalizeRichGraph` skips artifacts in lane repair and warns `link-unpaired`; in a collaboration a lane-less artifact takes its pool from its association partner and a group from one of its members. Evidence: `richGraphSchema.selfcheck.ts`, `richGraphNormalize.selfcheck.ts` and `graphToXml.selfcheck.ts` assert the new elements and roots; `autoLayout.selfcheck.ts` lays out `fixtures/artifacts.bpmn`, `fixtures/two-pool-detached.bpmn` and `fixtures/link.bpmn`; `layoutValidate.selfcheck.ts` validates the laid-out XML of all three. Code-path and fixture evidence, not a live-model run.


- **Manual canvas reconciliation** — before an AI request, `useChatLogic` compares the live `saveXML` output with `appliedXmlRef`; on a mismatch it re-imports the canvas through `importBpmnXml`, uses that graph as the edit base, and keeps the app baseline for the destructive-fallback warning. Manual additions, renames and deletions therefore reach the model and persist with the next applied graph. Skipped unsupported items surface in the amber warning and diagnostics. Evidence: E2E keeps a manual canvas deletion through an assistant edit.
- **Coalesced draft saves** — `BpmnCanvas` serializes on the first `commandStack.changed` and sets a dirty flag for any change during that save; one follow-up pass runs on completion. `visibilitychange` flushes and `pagehide` writes the last successfully saved XML synchronously. Evidence: existing E2E reload restores the moved shape.
- **Restore redo and snapshot count** — `restorePrevious` captures the replaced graph/XML into a redo slot; `redoPrevious` swaps the two. The prompt row shows the snapshot count and renders with or without an API key. Evidence: E2E restores an AI edit, then redoes it.
- **Token usage visibility** — `normalizeUsage` accepts AI SDK v5 and legacy prompt/completion fields; `collectStream` records totals in the store; the prompt row shows the last request total. Evidence: `usage.test.ts` and an E2E assertion against the mock's usage chunk.
- **Local diagnostics** — `src/lib/diagnostics.ts` keeps a capped, persisted log and copies a plain-text report. Prompt, import, render, restore and layout-fallback failures record entries; error banners expose **Copy diagnostics**. Evidence: `diagnostics.test.ts` and an E2E failure-then-copy run.
- **Incremental artifact/event/flow creates** — `applyGraphOps` creates `bpmn:DataStoreReference` (plus its root `bpmn:DataStore`), `bpmn:Group` (plus `bpmn:Category`/`CategoryValue`), timer/conditional/link event definitions, standard and multi-instance loops, boundary `cancelActivity`, call-activity/transaction properties, and `bpmn:MessageFlow`. Participant endpoints resolve by pool name because the renderer emits `Participant_N` shape ids. Rejected ops record a diagnostic instead of failing silently. Evidence: E2E timer boundary, artifact/loop/conditional set, and cross-pool message flow.
- **Model fallback** — adapter defaults and last-resort presets refreshed; the prompt row marks built-in defaults when the provider list is unavailable. Fetched lists still win.
- **CSP and key copy** — `connect-src 'self' https:` is a recorded decision (Custom Router), documented in `DEPLOY.md`; Settings recommends a limited-spend key and notes that local clearing is not provider revocation.
- **Container id alignment** — `alignContainerIds` (`src/lib/containerIds.ts`) maps re-imported `Participant_N` pools to reference pool ids by unique name and restores the reference process id, so a manual canvas edit keeps `sameContainers` true instead of forcing a re-import. Evidence: `containerIds.test.ts` and E2E manual deletion on the two-pool fixture.

## Open

### 1. API key in localStorage — P2

BYOK is a deliberate design constraint (`github-issue-setup.md`), but the key is readable by any script on the origin via the persisted `bpmn-ai-storage` blob (`src/store/useAppStore.ts`). There is no backend, so a key cannot be scoped or revoked server-side. Settings now labels the provider-bound flow correctly and can clear the stored key.

### 2. Full import remains for container and attribute-heavy changes — P3

`useChatLogic` attempts `applyGraphOps` for supported ops whenever pools, lanes and process identity are unchanged (`sameContainers`). The incremental path now covers element/flow updates, hosted shapes, subprocess children, annotations, data stores, groups, timer/loop/conditional/link events, and message flows, including participant endpoints. Attribute-heavy creates (`assignee`, `inputs`, `outputs`, custom attributes), `update-flow`, and any pool/lane/process change still rebuild the XML; same-container rebuilds preserve existing shape positions after confirmation, and container changes keep the explicit discard dialog. Manual canvas edits are re-imported before the request, so the AI base includes them.

Fix direction: apply attribute updates through `modeling.updateProperties`; keep the discard dialog for container changes.

### 3. Import skips BPMN types outside the RichGraph subset — P2

The importer accepts the 25 supported types, including event subprocesses, transactions, call activities, nested boundary events, nested lanes, participant message-flow endpoints, the four extra task types, inclusive/complex gateways, timer details, loops and all supported event definitions. Unsupported elements and flows touching them are now skipped with a visible list; hard structural errors still block. Rare types and unknown event definitions remain outside the subset.

Fix direction: add the remaining activity types only when a target needs them; each needs schema/emitter/importer/prompt coverage and a round-trip fixture.

### 4. Multi-diagram support — P3

One stored graph, one `bpmn-studio.richGraph.v1` key, one canvas. Starting a new diagram means resetting the current one.

### 5. Single-pool lane tiling is content-derived — P3

Multi-pool collaborations split each pool's height equally across lanes (`buildMultiPool` in `src/lib/graphToXml.ts`). The single-pool emitter (`buildWithLanes`) still places boundaries at content midpoints (`computeLaneBoundaries`), so a lane with two rows can render taller than its neighbours. Cosmetic. With auto-layout on, `bpmn-auto-layout` rewrites lane bounds, so this only shows when layout is disabled or falls back.

### 6. Auto-layout depends on a pre-release — P2

`bpmn-auto-layout@2.0.0-alpha.2` is the only layout engine and it is an alpha (MIT, pinned). Its output is gated by `validateLayoutXml`, but an algorithm regression would degrade every diagram to the base geometry with only an amber warning. No upgrade path has been tested beyond this version, and `rich-laid-out.bpmn` is a checked-in snapshot of its current output.

Fix direction: when a stable 2.x ships, diff its output on all fixtures in `src/lib/fixtures/` before bumping the pin.

### 7. Participant left edges can be ragged — P3

The alpha lays out each pool's contents independently, so lane bands and pool margins do not always share a left edge. `layoutValidate` checks containment (`node-outside-lane`, `lane-outside-participant`) but not alignment, so this passes validation. Cosmetic.

### 8. Old renderer still present as the fallback path — P3

`richGraphToRender.ts` + `graphToXml.ts` still produce base geometry and DI, and `renderToModeler` keeps them live for `VITE_AUTO_LAYOUT=false` and every layout failure. This is intentional redundancy, not dead code; it also means the base path cannot be deleted without losing the fallback.

### 9. Canvas overlays are out of scope — P3

There are no sticky notes, numbered badges, `+` markers, or any other non-BPMN overlay on the canvas. Notes are expressed as `bpmn:TextAnnotation` elements in the graph instead. This is a deliberate boundary, not a pending defect; the renderer must not grow an overlay layer without an explicit request.

### 10. No reference-image input — P2

The app accepts text and produces a RichGraph; there is no file input, drop handler, image attachment or vision path (`src/features/chat`, `src/features/bpmn`, `src/lib`). A hand-arranged reference diagram can only be transcribed into a prompt by a human. Adding an image without a design would also invite the model to own coordinates, which the architecture forbids.

Fix direction: image upload → semantic extraction only (elements, flows, lanes, artifacts, link pairs) → normal RichGraph → existing layout pipeline. Keep coordinates and DI out of the model response, same as the current text path.

### 11. Remaining BPMN type coverage gaps — P3

`NodeType` (`src/lib/graphSchema.ts`) now covers 25 types: 8 task types plus `bpmn:Transaction` and `bpmn:CallActivity`, exclusive/inclusive/complex/parallel/event-based gateways, all common event definitions, timer details and loop markers. Event subprocesses use `bpmn:SubProcess` with `triggeredByEvent`. Still absent: inline `bpmn:DataObject` and other rare types.

Fix direction: add types only when a target prompt needs them, wiring schema, emitter, import, normalize and prompt together. Do not add a type without a fixture that round-trips it.

### 12. No full reference-diagram regression corpus — P3

Artifact coverage is four fixtures plus one live two-pool graph (README: Live verification); there is no recorded prompt/graph pair for the full hand-arranged reference (≈36 elements, multiple callouts) and no visual or semantic diff against it. A future change can therefore regress the target shape while all current checks stay green.

Fix direction: store the prompt and the expected RichGraph for the target (no coordinates), then assert semantic equality plus layout invariants. Pixel diff only becomes meaningful if the overlay layer is ever built.

## Suggested order

1. **Engineering** — alpha upgrade plan (#6).
2. **Authoring workflow** — `.bpmn` import (#3), reference image (#10).
3. **Semantics** — on-demand node types (#11), reference corpus (#12).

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
# Node 22.20+ (CI pins setup-node 22.20.0)
bun run build
bun run lint
for f in src/lib/*.selfcheck.ts; do npx tsx "$f" || exit 1; done
```
