# Known Issues

Living list of defects and gaps in the current codebase. Derived from the code on 2026-10-24 and updated after the 2026-10-28 future-development and trust-and-precision rounds, not carried over from older sprint notes. Backend-free improvements sourced from two reference repos are recorded in [docs/archive/REFERENCE-REPOS.md](docs/archive/REFERENCE-REPOS.md) (historical); open decisions, parked items and deferred release gates are in [FUTURE.md](FUTURE.md); the layer model and next milestones are in [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md) and [docs/MILESTONES.md](docs/MILESTONES.md). Corporate/backend items remain parked.

Baseline after the trust-and-precision round (phases A–D, `feat/trust-precision`): `bun run test` passes 16 selfcheck files and 984 Vitest tests in 64 files, `npx playwright test` lists 85 E2E tests in 27 spec files, `bun run build` and `bun run lint` succeed, and the last build emits a ≈917 KB main chunk, a lazy ≈1.56 MB canvas chunk, per-provider SDK chunks, and a separate ≈152 KB `layout.worker` chunk. CI runs build, lint, selfchecks, unit tests and Playwright Chromium on Node 22.20 (`.github/workflows/ci.yml`). The live corpus (`bun run eval:live`) is manual and key-gated.

Severity: **P1** = produces a wrong or partial diagram, or loses user work. **P2** = UX or quality defect with a clear workaround. **P3** = dead weight and stale docs.

## Resolved (2026-10-28 trust-and-precision round)

The round's feature deliveries (typed container ops, scope freeze, name locks, highlighting, clarifying questions, templates, JSON mode, property tests and the precision eval) are described in the README Features list and in [the plan](docs/superpowers/plans/2026-10-28-trust-and-precision.md). The defects below were found and fixed on the way. Evidence is deterministic (mock LLM, unit and property tests); none of it is a live-model run.

- **A request that changed nothing was reported as an update** — `applyResult` treated an empty diff as a synced no-op: it still appended edit history, rewrote the stored graph, rebased the manual draft, cleared redo and posted the model's description with an "updated" toast. It now returns `no-change` when a base graph exists, the diff has no ops and no container change, and `sameEditableContent` holds (an edit to a field that never renders, such as the process goal or a description, keeps the applied path). The reply is `chat.noChange`, the toast is neutral (info icon, not the success check), and nothing is written. The scope freeze uses the same test, so a freeze can never turn a real edit into a false no-change. Commits `35d18c1`, `a49c290`, `c31d051`. Evidence: `e2e/honest-outcome.spec.ts`, `src/features/chat/submit/applyResult.noChange.test.ts`, `src/features/chat/components/CompletionToast.test.tsx`, `src/features/chat/submit/runModel.test.ts` (freeze safety valve).
- **The stored graph, the applied state and the canvas could drift apart without any sign** — nothing compared them after a programmatic canvas change. `checkAppliedState` (`src/lib/stateInvariant.ts`) now compares the live canvas with the expected render of the stored graph, and the stored graph with the applied graph, after an AI apply, undo, redo, import, image, template and boot render. `healIfDiverged` logs `State divergence`, re-renders from the stored graph (keeping manual positions when the containers are unchanged), heals each revision at most once and never throws, so a committed edit is never reported as failed because of the heal. Review fixes: the expected render avoids false heals on graphs whose pools have no lanes, and an import or image snapshot now keeps the manual edits made before it. Commits `35d18c1`, `a49c290`, `b8709be`, `73a79ab`. Evidence: `src/lib/stateInvariant.test.ts` (round-trips every `.bpmn` fixture), `src/features/chat/submit/healIfDiverged.test.ts`, `src/features/chat/hooks/useBpmnImport.test.tsx`.
- **A lone pool without lanes vanished on render** — `graphToXml` emitted no collaboration for exactly one pool and no lanes, so the pool and its name disappeared. A typed `create-pool` on a lane-less diagram produces exactly this graph. `normalizeRichGraph` rule 0 now gives that pool one unnamed lane (`Lane_<poolId>`), so the canvas and the stored graph agree. A lane-less pool next to laned pools is unchanged. Commit `46d6103`. Evidence: `src/lib/poolsWithoutLanes.test.ts`, `src/lib/roundTrip.property.test.ts`.
- **Ops results are no longer normalized, like full edits** — `applyGraphEditPlan` returned the normalized graph while the stored base and full-graph edits stay raw, so normalize-only repairs (the rule 0 lane, `kind` corrected to `collaboration`) looked like assistant changes. A one-word rename on a lone lane-less pool opened the structural review, skipped the incremental path, marked every shape as changed, and a rename to the same name was reported as an update. The plan is still validated on the normalized graph, but the parsed result is returned. Commit `4e468d6`. Evidence: `src/features/chat/submit/applyResult.opsRename.test.ts`, `src/lib/richGraphOps.containers.test.ts`.
- **Final review minors** — the freeze safety valve now uses the same no-change test as `applyResult` (`src/features/chat/submit/runModel.test.ts`); the live eval scores a clarify as a metric miss, not a transport error; the summary line names pool and process renames and shows old and new names (`src/features/chat/opsSummary.test.ts`, `src/features/bpmn/highlightChanges.test.ts`); an empty model description no longer leaves a leading space in the reply (`src/features/chat/hooks/useChatLogic.highlight.test.tsx`); arrowheads of a highlighted connection take the highlight colour (`e2e/highlight.spec.ts`). Commit `c31d051`.

## Resolved (2026-10-28 future-development round)

- **Pool, lane and process edits were silently dropped** — an edit that changed only containers (add an empty pool, rename a pool or lane, rename the process) produced no element/flow ops, so the canvas was treated as in sync and never re-rendered; the stored graph, the applied state and the canvas diverged, a stale manual draft was rebased onto the new revision and hid the change after reload, and the next edit's canvas re-import dropped it. `diffGraphs` now reports `containersChanged` (names included; lanes compared by pool, order and id; the process name only without pools), which drives render, snapshot, draft rebase, the review dialog and incremental eligibility; `sameContainerStructure` (names excluded) decides whether manual positions are preserved, so a rename over manual edits gets the gentle dialog. Unnamed pools and lanes now import and round-trip with an empty name instead of their ids, and an app render can no longer be saved as a manual draft (`runProgrammaticRender`). Evidence: `e2e/container-edits.spec.ts`, `e2e/app-render-draft.spec.ts`, `src/features/chat/submit/applyResult.test.ts`, `src/lib/graphDiff.selfcheck.ts`, `src/lib/bpmnImport.unnamedPool.test.ts`.

Each item names the commit that fixed it and the spec or test that proves it. Evidence is deterministic (mock LLM, unit tests); none of it is a live-model run. Item ids come from the [FUTURE.md](FUTURE.md) review.

### Confirmed defects (D1–D5)

- **D1. Reset leaves stale chat state** — reset clears the applied graph and XML, keeps chat history, and takes a snapshot only after a successful render; the first prompt after a reset opens no false structural review or discard dialog. Commit `9e057a0`. Evidence: `e2e/reset.spec.ts` (`reset starts a clean session`, `restore after reset brings the diagram back`).
- **D2. Incremental creates land in the wrong place** — a new shape takes its offset from an anchor neighbour in the target layout and applies it to the anchor's live position; collisions are nudged, and a boundary event anchors on its host. Commits `7812cc5`, `4902cc7`, `b27360a`. Evidence: `e2e/placement.spec.ts` (`places a new task next to its source`, `keeps a new boundary event on its host after its successor was moved`) and `src/lib/incrementalPlacement.test.ts`.
- **D3. Floating chrome covers controls and the diagram** — controls stay reachable and `fit-viewport` fits inside the free area between the palette, prompt card and toolbar. Commits `c255c1b`, `f4380f9`. Evidence: `e2e/canvas-chrome.spec.ts` (`reset button is reachable with a plain click`, `fit to screen keeps every shape clear of the floating chrome`) and `src/lib/fitViewport.test.ts`.
- **D4. Explore sample shows warnings on first contact** — the sample diagram imports and validates without warnings and still shows lanes, a gateway, a timer boundary and a data object (a shared `ARTIFACT_TYPES` list lets the normalizer accept the data object). Commits `40d97ac`, `7807934`. Evidence: `src/lib/sampleFixture.test.ts` and `e2e/onboarding.spec.ts`.
- **D5. Small polish** — page title, labelled send button, and summaries that follow the user's language. Commits `40d97ac`, `37a68cb`. Evidence: `e2e/onboarding.spec.ts` and `src/lib/skill.test.ts` (`follow the user's language where they write text`).

### Risks found by reading code

- **Partial incremental apply** — a throw midway restores the pre-apply XML and records `incremental-threw`; the false manual-edits dialog cannot appear. Commits `7812cc5`, `a9e28e3`. Evidence: `src/lib/applyVerify.test.ts`, `src/lib/applyGraphOps.test.ts` (an unsupported op returns false before any mutation) and `e2e/differential.spec.ts`.
- **Every incremental apply re-routes every edge** — only connections touching changed elements are re-routed. Commit `4902cc7`. `applyGraphOps.ts` re-routes only the connections it touched. Evidence: `e2e/incremental.spec.ts` (`preserves a manual shape move through an incremental apply`) and the manual-move scenarios in `e2e/differential.spec.ts`.
- **Snapshot before render** — snapshots are taken only after the render succeeds, for text edits and image replacement alike. Commits `9e057a0`, `c75cd3a`. Evidence: `e2e/reset.spec.ts` (the first edit saves the snapshot the undo button counts); a unit test for a failed render leaving no snapshot is still missing (see FUTURE.md, Parked).
- **Edit history reset by a manual edit** — the reconciled base graph keeps `meta.editHistory`. Commit `9e057a0`. Evidence: `e2e/reset.spec.ts` (`a manual edit keeps edit history`).
- **Stateless model context** — each call is still stateless, but `[HISTORY]` now carries the recent conversation from the persisted chat: `User:` / `Assistant:` lines from each message's model-facing `payload`, oldest first, whitespace collapsed so a past message cannot fake a section marker (markers such as `[STATE]` are also rewritten to `(STATE)`), a request with no reply marked "Not done", the latest reply kept up to 1,200 characters, each cut to 240 characters, filled newest first up to 2,000 characters, never including the current request. Assistant lines say what happened (`Applied. Changed: …`, `Not applied: the user kept the current diagram.`, `No change was needed.`, `Asked: … Options: a | b`, or the explain answer), so "add that" after an answer and a typed reply to a question have something to refer to. The router gets a short tail (last two messages, 400 characters). An empty chat falls back to the last five edit prompts. The diagram state stays the source of truth. Evidence: `src/features/chat/conversationContext.test.ts`, `src/lib/llmTransport.history.test.ts`, `src/lib/llmTransport.test.ts` (`sends [HISTORY] between [STATE] and [REQ]`), `src/features/chat/hooks/useChatLogic.routing.test.tsx` (`gives the next edit the question, the explain answer and its own clarify question as [HISTORY]`), `src/lib/skill.test.ts` and `e2e/conversation-history.spec.ts`. Not done: the full transcript, LLM-based summaries, per-diagram notes for the AI.

### Robustness (R1–R7)

- **R1. Total request timeout** — an idle timeout (60 s without data) and a 5-minute cap replace the fixed 120 s budget. Commits `4c922b5`, `0357fb0`. Evidence: `src/lib/llmTransport.test.ts` (`request timeouts`).
- **R2. Truncated output ends in jargon** — a second truncated response explains how to split the request. Commit `4c922b5`. Evidence: `src/lib/llmTransport.test.ts` (`explains a second truncated response`).
- **R3. Cancel only stops the LLM call** — cancel aborts the call, checks the abort signal before validation and apply, and the prompt cannot race a still-writing request. Commits `4c922b5`, `0357fb0`. Evidence: `e2e/errors.spec.ts` (`cancelling a slow request frees the prompt and changes nothing`).
- **R4. Two tabs overwrite each other** — a `storage` listener warns the other tab and reload recovers. Commits `384c318`, `9abbf9a`. Evidence: `e2e/multitab.spec.ts` and `src/lib/tabSync.test.ts`.
- **R5. Raw provider errors** — status codes map to plain sentences with the provider name; Test connection uses the same mapping for all five providers. Commits `4c922b5`, `0357fb0`. Evidence: `src/lib/providerErrors.test.ts` and `e2e/errors.spec.ts` (`a 401 shows the key message with the provider name`, `a 402 shows the balance message`).
- **R6. No backup** — workspace backup exports every diagram with its chat to JSON and restores it atomically (invalid entries skipped and counted, no orphans on a full storage, no settings or key in the file). Commits `a6014fa`, `f0719b8`. Evidence: `src/lib/workspace.test.ts` (`workspace backup`) and `e2e/export.spec.ts` (`a downloaded backup restores as an imported diagram`).
- **R7. Split undo** — the AI undo control is a labelled **Undo AI change** button with the snapshot count, next to the redo control. Commit `4be6876`. Evidence: `e2e/reset.spec.ts` and `e2e/restore.spec.ts` (`restores the diagram before an applied AI edit`).

### Non-technical users (U1–U7)

- **U1. BPMN and ids in the UI** — messages use element names and plain words (`kindLabel`, `withElementNames`). Commit `4be6876`. Evidence: `src/lib/friendlyMessages.test.ts`.
- **U2. Empty canvas gives no starting point** — an empty state offers example prompt chips and hides after the first diagram. Commit `1fc533b`. Evidence: `e2e/empty-state.spec.ts` and `src/features/chat/components/EmptyState.test.tsx`.
- **U3. Properties panel open by default** — it starts collapsed. Commit `1fc533b`. Evidence: `src/store/useAppStore.test.ts` (`has beginner defaults`).
- **U4. No image export** — PNG export joins `.bpmn` and `.svg`. Commit `a6014fa`. Evidence: `e2e/export.spec.ts` (`PNG export downloads a real PNG`).
- **U5. Auto-fixes share the banner with real problems** — cosmetic normalize codes go to diagnostics only; content-affecting repairs stay visible as plain sentences. Commits `4be6876`, `0531966`. Evidence: `src/lib/friendlyMessages.test.ts` (`friendlyNormalizeWarning`).
- **U6. No provider recommendation** — DeepSeek is the default with key steps (hidden for the custom router). Commit `1fc533b`. Evidence: `src/store/useAppStore.test.ts` and `src/components/OnboardingGate.test.tsx`.
- **U7. English-only UI** — English and Indonesian dictionaries, browser-detected and switchable in Settings; semantic warnings, transport and workspace messages are localized, while prompts, diagnostics and ids stay English. Commits `f6e2a0a`, `6c5c519`. Evidence: `src/i18n/i18n.test.ts`, `src/lib/friendlyMessages.test.ts` and `e2e/i18n.spec.ts`.

### Other deliveries of the round

- **Hybrid apply with verification** — one target diagram per edit, in-place patching with `moddleCopy`, read-back verification, `incremental-unsupported` / `incremental-mismatch` / `incremental-threw` diagnostics, and the kill switches `VITE_INCREMENTAL_APPLY=false` and `localStorage['bpmn-studio.debug.forceFullImport'] = '1'`. Commits `7812cc5`, `4902cc7`, `b27360a`. Evidence: `src/lib/applyVerify.test.ts`, `src/lib/applyGraphOps.test.ts` and `e2e/differential.spec.ts`, which runs every edit scenario through both paths and requires identical diagrams (and proves each scenario really took the incremental path; `dab1c51`).
- **Multi-diagram workspace** — per-diagram graph, chat, snapshots and draft, with the default diagram keeping today's keys. Commits `bbe624a`, `1c1d4d9`. Evidence: `src/lib/workspace.test.ts` and `e2e/workspace.spec.ts`.
- **Image input** — attach an image, extract semantics only, repair once, and confirm before replacing an existing diagram; disabled for providers without vision. Commits `9bb0ac5`, `c75cd3a`. Evidence: `e2e/vision.spec.ts` and `src/features/chat/imageAttachment.test.ts`.
- **Streaming progress** — the prompt shows the number of elements streamed so far and restarts per attempt. Commits `b61f147`, `ecbad02`. Evidence: `src/lib/llmTransport.test.ts` (`onProgress`).
- **Retry diagnostics** — schema and truncation retries are recorded. Commit `37a68cb`. Evidence: `src/lib/llmTransport.test.ts` (`records a diagnostic before the truncation retry`, `records a diagnostic before the schema retry`).
- **Shared artifact list and sample import race** — one `ARTIFACT_TYPES` list (`src/lib/graphSchema.ts`), and `importBpmnFile` waits for the lazy modeler. Commit `7807934`. Evidence: `src/features/bpmn/BpmnModelerContext.test.tsx` and `e2e/errors.spec.ts` (`a prompt sent before the canvas mounts still renders`).
- **Live evaluation corpus** — four concrete and two vague prompts with semantic and layout invariants, key-gated, never in CI. Commit `29251d7`. Evidence: `eval/corpus.json`, `eval/live.eval.test.ts`. The corpus has not been run live yet; see FUTURE.md (Deferred release gates).

## Bug intake

A user-reported defect becomes a permanent regression test in three steps:

1. **Copy diagnostics.** The user clicks **Copy diagnostics** on the error banner; the plain-text report holds the recent diagnostic entries, including the coded fallbacks (`incremental-unsupported`, `incremental-mismatch`, `incremental-threw`), the op list and the difference.
2. **Regression JSON.** Turn the report into a fixture in `e2e/fixtures/regressions/` (see `example-notify-legal.json` for the shape: a `fixture` name from `e2e/fixtures/` and the `prompts` to replay).
3. **Differential suite.** `e2e/differential.spec.ts` picks up every file in that folder, runs it through the incremental and the full path, and requires semantically identical diagrams. Fix the generic copy or rewiring rule, not a per-type special case.

## Resolved (2026-10-24, plus the 2026-10-25 reliability pass)

Each item names the code that now handles it. These are code-path and fixture claims; the artifact/link path additionally has one recorded live run (see Resolved).

- **Render-failure persistence** — the graph is persisted only when `synced` is true; a failed `importXML` sets `renderError` and `lastFailedInput` and leaves the stored graph untouched (`src/features/chat/hooks/useChatLogic.ts`, `src/features/chat/submit/applyResult.ts`).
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
- **Manual canvas persistence** — `useCanvasDraft` saves the live XML after a coalesced `commandStack.changed` (the first change serializes immediately, later changes during that save run one follow-up pass; not debounced), but only when it differs from the XML last written by the app (`markProgrammaticCanvasXml`). The draft is keyed by `richGraph.meta.updatedAt`; boot renders the canonical graph first, then imports the draft. E2E moves a shape, opens a fresh page, and checks the position survives.
- **Previous diagram restore** — the last five pre-edit graph/XML pairs are stored in `bpmn-studio.graphSnapshots.v1`; the prompt card exposes a restore button with a destructive confirmation. E2E adds a task, restores, and checks the task is gone.
- **Settings/provider hardening** — Settings starts from the stored provider, can clear the key, and says the key goes only to the selected provider. Anthropic model fetches now send the browser-access header; the prompt default follows the fetched model list and ignores a model id left over from another provider.
- **Security headers** — `public/_headers` supplies CSP, no-referrer, nosniff and a permissions policy for Cloudflare Pages; `DEPLOY.md` documents Access and the release smoke test. Access must still be enabled in the Cloudflare dashboard.
- **Privacy gate and onboarding** — first run shows a non-dismissible privacy notice (provider data flow, localStorage key, no revocation). Settings adds provider key links, explicit Test connection, Explore sample, and a supported-import help block; a failed model fetch no longer persists the key. The privacy acknowledgment is persisted in `useAppStore`.
- **Completion feedback** — successful generation, edit, answer, import and restore set a toast with an accessible live region; a hidden tab title is marked until the user returns.
- **Partial import diagnostic** — unsupported nodes/artifacts/event definitions and flows touching them are omitted with a `skipped` list; the import summary and amber warning surface the first entries instead of rejecting the whole file.
- **Browser E2E in CI** — CI installs Chromium and runs the Playwright suite after unit tests.
- **Storage quota and draft durability** — `saveRichGraph` reports write failure and appends a visible warning; the canvas keeps the last successfully saved XML for a synchronous `pagehide` flush and clears it on programmatic replacement.
- **Copy and dialog accessibility** — user-facing strings were English-only at this point (intent detection also recognizes Indonesian prompts; the UI is now bilingual, see U7); the restore control renders without a key; Radix dialog descriptions are wired without the missing-description warning.
- **Fallback position preservation** — when containers are unchanged but an unsupported op forces a re-import, existing shape positions are captured and restored; connections are re-routed. Container changes still require explicit discard. Evidence: E2E timer-boundary fallback keeps a manual move.
- **Unit test runner** — Vitest + jsdom + Testing Library. `src/store/useAppStore.test.ts` covers configuration, persistence and warnings; `useChatLogic.test.tsx` covers persisted chat, draft input and the unconfigured submit guard; `autoLayout.test.ts` covers the inline fallback when no Worker exists; `llmTransport.test.ts` covers usage reporting and the length-truncated compact retry; `canvasDraftStorage.test.ts` and `graphSnapshotStorage.test.ts` cover draft revisioning, restore snapshots and malformed storage; `providerModels.test.ts` covers the Anthropic browser-access header. `richGraphStorage.test.ts` covers quota failure; `OnboardingGate.test.tsx` covers the privacy gate; `providerModels.test.ts` also covers connection checks. `bun run test` now runs the 16 selfcheck files and the Vitest suite (168 tests in 27 files after the 2026-10-28 round); CI uses the same command.
- **Token budget signal** — `streamLLMResponse` emits provider usage on its finish event, and a unit test proves a `finishReason: 'length'` response is retried compactly and parsed. Live usage capture remains optional.
- **Canvas lazy split** — `App` loads `BpmnCanvas` with `React.lazy` + `Suspense`. The main chunk fell from ≈2.33 MB to ≈796 KB raw (≈218 KB gzip) at review time; bpmn-js, the properties panel and its CSS now load as a ≈1.5 MB canvas chunk. E2E still passes; further splitting inside that chunk is optional.
- **Lane-less flow-node contract** — `graphToXml` rejects a non-artifact node with no lane when lanes exist instead of emitting a shape without `flowNodeRef`; `graphToXml.selfcheck.ts` covers the throw.
- **Prompt auto-grow** — the prompt textarea grows up to 128 px and shrinks back, while Enter still submits and Shift+Enter inserts a newline. Evidence: E2E height check.
- **Event subprocess** — `bpmn:SubProcess` with `triggeredByEvent` imports and emits; exactly one start event with an allowed trigger is enforced, and sequence flows to the event subprocess are rejected. Evidence: import/emitter round-trip and semantic selfchecks, plus a Playwright fixture through the layout pipeline.
- **Transaction, CallActivity and nested boundary** — `bpmn:Transaction` imports with `method`/`protocol` and children; `bpmn:CallActivity` imports with `calledElement` and loops; boundary events attached to activities inside a subprocess now import and render in the host's scope. Evidence: `bpmnImport.selfcheck.ts` covers all three with graph→XML→graph round-trips; `e2e/import.spec.ts` imports nested-boundary and transaction fixtures through the layout pipeline.
- **Model-emitted ops** — `proposeGraphOps` returns a compact update/create/remove element/flow plan; `applyGraphEditPlan` applies it to a copy, validates schema and semantics, and falls back to full-graph editing for `needsFullGraph`, invalid ops or provider failure. Evidence: `richGraphOps.selfcheck.ts` covers update/create/remove/reject paths; E2E add-task makes exactly one model call; live DeepSeek rename returned one ops plan and applied in one API call.
- **Browser E2E** — Playwright starts Vite and a deterministic OpenAI-compatible mock server, then covers import, nested boundary import, transaction import, event-subprocess import, participant message flow import, nested lanes, prompt growth, negative artifact/link cases, incremental and fallback edit preservation, manual reload persistence, previous-state restore, settings key clearing, explain mode, the custom structural dialog (apply and cancel), one-shot semantic repair, incremental add-task apply, manual shape-move preservation, and the full-import fallback discard prompt. Evidence: `e2e/import.spec.ts`, `e2e/edit-review.spec.ts`, `e2e/validation.spec.ts`, `e2e/incremental.spec.ts` and `e2e/restore.spec.ts`; the whole Playwright suite lists 69 tests. CI runs selfchecks, unit tests and the browser E2E suite.
- **Incremental structural apply** — `diffGraphs` exposes `sameContainers`; when pools, lanes and process identity are unchanged, or only existing elements are updated (all ops are `update-element`), `submit/applyResult.ts` attempts `applyGraphOps` even for create/remove/reconnect ops instead of rebuilding the XML. Unsupported ops still return false and fall back to the full import path. Evidence: `graphDiff.selfcheck.ts` covers the container gate; live DeepSeek add-task edit rendered 26 shapes with the expected new service task. Manual-edit preservation was later covered by `e2e/differential.spec.ts`.
- **Agent loop safety** — `determineIntent` routes question-shaped prompts to read-only `explainRichGraph`; `repairRichGraph` runs once on semantic errors before blocking; structural diffs open a custom `ConfirmDialog` with a per-element summary, safe-action focus, Escape/overlay cancel, and the same dialog for manual-edit/import replacement. Evidence: live DeepSeek run on 2026-10-24: a question made exactly two API posts (classify + explain), returned an answer with element ids, and left the graph unchanged; a seeded invalid link StartEvent plus a rename made two posts (edit + repair), cleared the error and rendered 24 shapes; a lane-change prompt showed the dialog, **Apply change** added the `Legal` lane and moved the task, and **Keep current diagram** left the graph unchanged.
- **Semantic validation before render** — `validateGraphSemantics` (`src/lib/semanticValidate.ts`) runs on the normalized graph and blocks imports with duplicate ids, dangling flow/attachment/subprocess references, invalid event definitions, boundary events without an activity host/trigger, unpaired links, or gateways without in/out flows. No start, multiple starts, missing ends, boundary-without-trigger and one-out exclusive/event-based gateways are warnings. BPMN permits a process with no Start Event, so that case must not block. Evidence: `semanticValidate.selfcheck.ts` covers every rule; browser smoke confirmed warnings render and a valid graph renders clean.
- **Artifacts, groups, link events and a detached second pool** — the schema accepts `bpmn:TextAnnotation`, `bpmn:DataStoreReference` and `bpmn:Group` plus `eventDefinition: 'link'`, `text`, `linkName` and `group`. `graphToXml` emits the root `dataStore`, `category`/`categoryValue`, `textAnnotation`, `dataStoreReference`, `group`, `linkEventDefinition` and member `categoryValueRef` on the simple, lane and multi-pool paths. `normalizeRichGraph` skips artifacts in lane repair and warns `link-unpaired`; in a collaboration a lane-less artifact takes its pool from its association partner and a group from one of its members. Evidence: `richGraphSchema.selfcheck.ts`, `richGraphNormalize.selfcheck.ts` and `graphToXml.selfcheck.ts` assert the new elements and roots; `autoLayout.selfcheck.ts` lays out `fixtures/artifacts.bpmn`, `fixtures/two-pool-detached.bpmn` and `fixtures/link.bpmn`; `layoutValidate.selfcheck.ts` validates the laid-out XML of all three. Code-path and fixture evidence, not a live-model run.


- **Manual canvas reconciliation** — before an AI request, `submit/reconcileCanvas.ts` compares the live `saveXML` output with `appliedXmlRef`; on a mismatch it re-imports the canvas through `importBpmnXml`, uses that graph as the edit base, and keeps the app baseline for the destructive-fallback warning. Manual additions, renames and deletions therefore reach the model and persist with the next applied graph. Skipped unsupported items surface in the amber warning and diagnostics. Evidence: E2E keeps a manual canvas deletion through an assistant edit.
- **Coalesced draft saves** — `useCanvasDraft` serializes on the first `commandStack.changed` and sets a dirty flag for any change during that save; one follow-up pass runs on completion. `visibilitychange` flushes and `pagehide` writes the last successfully saved XML synchronously. Evidence: existing E2E reload restores the moved shape.
- **Restore redo and snapshot count** — `restorePrevious` captures the replaced graph/XML into a redo slot; `redoPrevious` swaps the two. The prompt row shows the snapshot count and renders with or without an API key. Evidence: E2E restores an AI edit, then redoes it.
- **Token usage visibility** — `normalizeUsage` accepts AI SDK v5 and legacy prompt/completion fields; `collectStream` records totals in the store; the prompt row shows the last request total. Evidence: `usage.test.ts` and an E2E assertion against the mock's usage chunk.
- **Local diagnostics** — `src/lib/diagnostics.ts` keeps a capped, persisted log and copies a plain-text report. Prompt, import, render, restore and layout-fallback failures record entries; error banners expose **Copy diagnostics**. Evidence: `diagnostics.test.ts` and an E2E failure-then-copy run.
- **Incremental artifact/event/flow creates** — `applyGraphOps` creates `bpmn:DataStoreReference` (plus its root `bpmn:DataStore`), `bpmn:Group` (plus `bpmn:Category`/`CategoryValue`), timer/conditional/link event definitions, standard and multi-instance loops, boundary `cancelActivity`, call-activity/transaction properties, and `bpmn:MessageFlow`. Participant endpoints resolve by pool name because the renderer emits `Participant_N` shape ids. Rejected ops record a diagnostic instead of failing silently. Evidence: E2E timer boundary, artifact/loop/conditional set, and cross-pool message flow.
- **Model fallback** — adapter defaults and last-resort presets refreshed; the prompt row marks built-in defaults when the provider list is unavailable. Fetched lists still win.
- **CSP and key copy** — `connect-src 'self' https:` is a recorded decision (Custom Router), documented in `DEPLOY.md`; Settings recommends a limited-spend key and notes that local clearing is not provider revocation.
- **Container id alignment** — `alignContainerIds` (`src/lib/containerIds.ts`) maps re-imported `Participant_N` pools to reference pool ids by unique name and restores the reference process id, so a manual canvas edit keeps `sameContainers` true instead of forcing a re-import. Evidence: `containerIds.test.ts` and E2E manual deletion on the two-pool fixture.

## Open

### 1. API key in localStorage — P2

BYOK is a deliberate design constraint ([docs/archive/github-issue-setup.md](docs/archive/github-issue-setup.md)), but the key is readable by any script on the origin. There is no backend, so a key cannot be scoped or revoked server-side. Settings labels the provider-bound flow correctly and can clear the stored key. Settings also has "Remember key on this browser" (default on, no change for existing users). Turned off, the key is not written to `localStorage` but kept in `sessionStorage`, so it survives a reload in the same tab and is forgotten when the tab or browser closes; this suits shared computers. The option does not protect against XSS or a malicious browser extension, which can read either storage. A provider-side spending limit remains the real protection.

### 2. Full import remains for container changes and a few ops — P3

`submit/applyResult.ts` patches the live canvas from the target diagram whenever pools, lanes and process identity are unchanged (`sameContainers`) or only existing elements are updated (all ops are `update-element`), then verifies the result (`applyVerify.ts`). Pool/lane/process changes, `group` patches and lane moves still rebuild the XML (`incremental-unsupported`); same-container rebuilds preserve existing shape positions after confirmation (see the layout policy below), and container changes keep the explicit discard dialog. Any verification mismatch also takes the full path, and each fallback shows up in diagnostics with its code. Manual canvas edits are re-imported before the request, so the AI base includes them.

Layout policy (2026-10-29, after the leave-request regression): an edit that creates or removes a shape or flow, reconnects a flow, moves an element to another lane or changes the container structure is structural. On a diagram never arranged by hand (a per-diagram flag set when a manual canvas change is saved as a draft) it skips the incremental replay and the position restore and gets a fresh auto-layout. On an arranged diagram it keeps the positions (in place, else restored) and `layoutRegressions` compares `validateLayoutXml` before and after: a new `node-overlap` or `edge-through-shape` triggers a fresh layout and a note in the reply. Renames, types and properties keep positions either way. `update-flow` patches that change `from`/`to` now replay in place (`bpmn:SequenceFlow` and `bpmn:MessageFlow` only). A fresh layout is not forced when auto-layout would only fall back to the simple grid (`laidOut: false`): that edit keeps today's behavior. The **Tidy layout** toolbar button re-lays out the current graph through the replace path, clears the flag and snapshots the old arrangement for Undo. Limits: incremental placement avoids shapes but not existing edges, so on a dense arranged diagram a new step that lands on an edge ends in a fresh layout; the flag is set when the draft save runs (a prompt sent within milliseconds of a drag can still see an unarranged diagram); the pre-edit baseline means a problem the diagram already had never forces a re-layout.

Fix direction: watch the fallback code frequencies in real diagnostics; extend the generic copy or rewiring rule, never per-type code. Keep the discard dialog for container changes.

### 3. Import skips BPMN types outside the RichGraph subset — P2

The importer accepts the 25 supported types, including event subprocesses, transactions, call activities, nested boundary events, nested lanes, participant message-flow endpoints, black-box pools (a participant without `processRef` imports as a pool with `blackBox: true`, no lanes), the four extra task types, inclusive/complex gateways, timer details, loops and all supported event definitions. Unsupported elements and flows touching them are now skipped with a visible list; hard structural errors still block. Rare types and unknown event definitions remain outside the subset.

Fix direction: add the remaining activity types only when a target needs them; each needs schema/emitter/importer/prompt coverage and a round-trip fixture.

### 4. Workspace lives in one browser — P3

Multiple diagrams are supported (`workspace.ts`), but they live in this browser's `localStorage`. There is no sync between devices or browsers; workspace backup and restore is the transfer path. A small diagram is ≈25 KB, so IndexedDB becomes relevant only when quota warnings appear in diagnostics. The app asks the browser for persistent storage at start (the result is logged in diagnostics, and Safari may still clear storage after 7 days without a visit), and a dismissible reminder asks for a backup when none was downloaded in the last 7 days (3 days for a new workspace).

### 5. Single-pool lane tiling is content-derived — P3

Multi-pool collaborations split each pool's height equally across lanes (`buildMultiPool` in `src/lib/graphToXml.ts`). The single-pool emitter (`buildWithLanes`) still places boundaries at content midpoints (`computeLaneBoundaries`), so a lane with two rows can render taller than its neighbours. Cosmetic. With auto-layout on, `bpmn-auto-layout` rewrites lane bounds, so this only shows when layout is disabled or falls back.

### 6. Auto-layout depends on a pre-release — P2

`bpmn-auto-layout@2.0.0-alpha.2` is the only layout engine and it is an alpha (MIT, pinned). Its output is gated by `validateLayoutXml`, but an algorithm regression would degrade every diagram to the base geometry with only an amber warning. No upgrade path has been tested beyond this version, and `rich-laid-out.bpmn` is a checked-in snapshot of its current output.

Fix direction: when a stable 2.x ships, diff its output on all fixtures in `src/lib/fixtures/` before bumping the pin.

### 7. Participant left edges can be ragged — P3

The alpha lays out each pool's contents independently, so lane bands and pool margins do not always share a left edge. `layoutValidate` checks containment (`node-outside-lane`, `lane-outside-participant`) but not alignment, so this passes validation. Cosmetic.

After the library and the participant-order restore, `polishLayout` (`src/lib/polishLayout.ts`) places the labels of events, gateways and data objects below their shape (else above, right, left or beside the gateway line) with room for the wrapped text, and gives all but the straightest branch of a gateway that leaves by the right vertex its own L from the top or bottom vertex. It is deliberately conservative: a branch whose vertex is taken (an incoming flow, or a second branch on the same side) keeps the library's shared line, so some forks still overlap; the label size is an Arial 11 px estimate of what bpmn-js draws (CJK and emoji are approximate); and a result that adds a label clash or a `validateLayoutXml` issue is dropped, first the re-routes, then everything.

### 8. Old renderer still present as the fallback path — P3

`richGraphToRender.ts` + `graphToXml.ts` still produce base geometry and DI, and `renderToModeler` keeps them live for `VITE_AUTO_LAYOUT=false` and every layout failure. This is intentional redundancy, not dead code; it also means the base path cannot be deleted without losing the fallback.

### 9. Canvas overlays are out of scope — P3

There are no sticky notes, numbered badges, `+` markers, or any other non-BPMN overlay on the canvas. Notes are expressed as `bpmn:TextAnnotation` elements in the graph instead. This is a deliberate boundary, not a pending defect; the renderer must not grow an overlay layer without an explicit request.

### 10. Image input quality on real sketches is unmeasured — P3

Image input exists (png/jpeg/webp up to 20 MB, semantic extraction only, no coordinates). Since this round `src/features/chat/downscaleImage.ts` shrinks the long side to 1568 px and re-encodes as JPEG quality 0.85 before sending (transparent PNGs are painted on white; images already within 1568 px and 1 MB pass through; any decode or encode failure sends the original). Providers without vision (DeepSeek) still cannot use image input. Quality on real hand-drawn sketches after the downscale is unmeasured; the live evaluation has no image case.

Fix direction: add an image case to the live corpus when a vision provider is available and check that 1568 px / 0.85 keeps thin pencil lines legible.

### 11. Remaining BPMN type coverage gaps — P3

`NodeType` (`src/lib/graphSchema.ts`) now covers 25 types: 8 task types plus `bpmn:Transaction` and `bpmn:CallActivity`, exclusive/inclusive/complex/parallel/event-based gateways, all common event definitions, timer details and loop markers. Event subprocesses use `bpmn:SubProcess` with `triggeredByEvent`. Black-box pools (an empty pool, or an external party with unknown steps) are a pool flag, `blackBox`, not a type: no process, lanes or elements, a full-width band, message flows by pool id (`src/lib/richGraphBlackBox.ts`, `src/lib/blackBoxLayout.ts`). Still absent: inline `bpmn:DataObject` and other rare types.

Fix direction: add types only when a target prompt needs them, wiring schema, emitter, import, normalize and prompt together. Do not add a type without a fixture that round-trips it.

### 12. No full reference-diagram regression corpus — P3

Artifact coverage is four fixtures plus one live two-pool graph (README: Live verification), and `eval/corpus.json` now holds four concrete prompts with semantic and layout invariants that have not yet been run live. There is still no recorded prompt/graph pair for the full hand-arranged reference (≈36 elements, multiple callouts) and no visual or semantic diff against it. A future change can therefore regress the target shape while all current checks stay green.

Fix direction: store the prompt and the expected RichGraph for the target (no coordinates), then assert semantic equality plus layout invariants. Pixel diff only becomes meaningful if the overlay layer is ever built.

### 13. Auto-layout rejected some multi-pool diagrams on participant order — resolved

`bpmn-auto-layout@2.0.0-alpha.2` reorders pools by message-flow score, so its output could list participants in a different order than the collaboration declares. `validateLayoutXml` rejected that (`participant-order`) and the app fell back to the base geometry with the amber warning. In a seeded run of 3000 generated pooled graphs, 854 laid-out results had the wrong order.

`autoLayoutXml` now runs `restoreParticipantOrder` (`src/lib/restoreParticipantOrder.ts`, routing in `src/lib/messageRoute.ts`) on every library result. It restacks the pool bands in declared order with the gaps the library drew, moves each pool's shapes, labels and sequence flows with its band, and reroutes the message flows that cross pools (a straight line, one jog in the gap between pools, or the cheapest orthogonal detour; the label position of a rerouted message flow is dropped and bpmn-js places it). Validation then runs on the restored XML as before. Anything it does not fully understand (an element with no known pool, overlapping pool bands, no clear route) comes back unchanged, so the old rejection and fallback still apply. In the same seeded run all 854 wrong-order layouts were restored with no new validation issue, as were 922 more in runs that add data objects, annotations, subprocesses and boundary events. Evidence: `src/lib/restoreParticipantOrder.test.ts`, `src/lib/messageRoute.test.ts`, and `src/lib/roundTrip.property.test.ts`, which no longer allows `participant-order`.

Still open, and not an order problem: elements placed directly in a parent lane of nested lanes, where the engine overlaps shapes in about 4% of generated nested graphs and can route an edge through a gateway (`edge-through-shape`). Those fall back to the base geometry with the amber warning; the generator keeps elements in leaf lanes to avoid the overlap.

### 14. Pool name locks do not work — P3

A hand-typed name is kept through a full-graph edit by `meta.lockedNames` (`src/features/chat/submit/reconcileCanvas.ts`, `src/lib/editScope.ts`). Element and lane locks work. Pool locks do not: the renderer writes `Participant_N` ids, `alignContainerIds` matches pools to the stored graph by unique name, and a pool renamed on the canvas therefore no longer matches its stored id, so no lock is recorded. A later full-graph edit can therefore overwrite the pool name.

Fix direction: carry the stored pool ids through render and import so a rename can still be matched.

### 15. A hand-drawn canvas without a stored graph gets a confirm but no restore point — P3

Loading a template over shapes that were drawn by hand, with no stored RichGraph behind them, asks for confirmation (`loadTemplate` in `useBpmnImport.ts`). Snapshots need a RichGraph, so the replacement cannot be undone, and the confirm is the only protection. For the same reason a template or first diagram loaded onto an empty canvas leaves no Undo; **Reset Diagram** returns to the empty state.

Fix direction: import the drawn canvas into a RichGraph and snapshot it before replacing; support restoring to an empty canvas.

### 16. Clarifying questions run only on the ops path — P3

The model can ask a clarifying question only inside the ops plan, so only for a follow-up edit of an existing diagram with `VITE_OPS_EDIT` not set to `false`. A first prompt, an image prompt, an edit after an invalid ops plan (which falls back to the full-graph edit) and every edit with the ops path disabled never ask. Whether vague first prompts should ask too is still an open decision (see FUTURE.md, Decisions); the two vague prompts in `eval/corpus.json` are meant to inform it.

### 17. The JSON mode rejection memory lasts per session only — P3

When a provider answers 400 or 422 naming a JSON option, the call retries once without it and the rejection is remembered per `provider:model` in a module-level set. A reload forgets it, so the first call after a reload pays one rejected request and one `JSON mode unsupported` info diagnostic. Changing the API key does not clear it. A 400 that names none of the known option names or "JSON mode is not enabled/supported" phrasings does not trigger the fallback and surfaces as a normal provider error.

Fix direction: persist the rejection per model in `localStorage`, once a live run shows which providers refuse the option.

### 18. Live-provider verification of JSON mode and of the precision eval is pending — P2

JSON mode is verified at the request-body level against the real AI SDK with a fake `fetch` (`src/lib/providers/jsonMode.test.ts`, `src/lib/llmTransport.jsonMode.test.ts`). No real OpenAI, DeepSeek or Gemini endpoint has accepted or rejected it yet, and the error texts the fallback matches come from recollection of the providers' messages, not from a live response. The precision eval (`eval/scenarios.json`, `eval/bases.json`) has only run as a key-free dry run, so its expected names and loose matching are untested against a real model. Both are M1 release-gate items for the product owner ([docs/MILESTONES.md](docs/MILESTONES.md), M1 §6).

Fix direction: run `bun run eval:live` with a key per model, smoke-test JSON mode on DeepSeek, then tune `scenarios.json` from the first results.

### 19. Session cost uses the model selected now — resolved

`recordUsage` (`src/store/useAppStore.ts`) now prices each call when it finishes, with the provider and model that served it (`estimateCost` in `src/lib/modelPricing.ts`), and adds it to `sessionCost` (USD, not persisted). A call on a model without a verified price adds nothing and sets `sessionUnpriced`; `ChatWindow` then shows "… this session, models without a price not counted". Switching model or provider mid-session no longer reprices earlier calls.

Cached input is priced at a cache-read rate verified on the official pricing pages on 2026-10-29 (OpenAI, Anthropic, Gemini, DeepSeek); a model without a verified cache rate prices cached tokens at its full input rate, an upper estimate. Anthropic cache writes use the verified 5-minute write rate. DeepSeek rows still use peak rates (off-peak is half), so for DeepSeek the figure stays an upper estimate. Evidence: `modelPricing.test.ts`, `sessionUsage.test.ts`, `llmTransport.usage.test.ts`, `e2e/session-cost.spec.ts`.

Still open: the DeepSeek cache-hit count is read from `prompt_tokens_details.cached_tokens` (the AI SDK drops `prompt_cache_hit_tokens`), which DeepSeek's API reference documents as equal; no live DeepSeek response has confirmed it yet. If it is missing, the cost stays an upper estimate and the diagnostics line shows a 0% hit ratio.

### 20. Participant-order restore runs on the main thread — P3

`restoreParticipantOrder` runs after the layout worker returns, outside its 5 s timeout, and the message-flow detour search checks every shape. It stayed under 300 ms on 440 generated diagrams; a very large real diagram is unmeasured.

Fix direction: move the restore into `layout.worker.ts`, or limit the detour check to shapes near the route, if diagnostics show slow renders.

### 21. Layout policy: known limits (review of the layout round) — P3

The "arranged by hand" flag follows the canvas: it is stored with each snapshot and redo state, so Undo, Redo and Undo after Tidy restore the flag the restored canvas had (a snapshot from before the flag keeps the restored layout as arranged). Boot clears it when no manual draft is restored, and a backup import sets it only together with a kept draft, because hand-made positions live only in the draft. Tidy layout holds `assistantBusy` while it runs, so chat, Undo, import and reset wait. Black boxes: a canvas whose only participants are black boxes imports and renders back, and the pool that normalize adds for the process next to black-box-only pools is written into the stored graph too (`withProcessPool` in `src/lib/richGraphBlackBox.ts`, called from `applyGraphEditPlan` and `runModel`), with the lanes that had no pool moved into it. Ops results stay otherwise unnormalized. Open limits:

- The regression guard (`layoutRegressions`) reports only the first node an edge crosses, so a second node crossed by an edge that already crossed one is missed. It does not watch `node-outside-lane` or `subprocess-child-overlap`, and two flows on one segment have no validator code at all.
- On an arranged diagram that falls back to the full path, `restoreCanvasPositions` re-routes every connection. An unrelated edge can then cross a shape and show as a new issue, which triggers a fresh layout the edit did not cause.
- A fresh layout is not forced when auto-layout fell back to the simple grid (`laidOut: false`), but if the kept positions then regress, the tidy path renders that same grid (amber banner, flag cleared) instead of keeping the kept positions.
- Tidy cannot tell unsynced manual edits from a canvas that fails to import: if reconcile fails it re-lays out the stored graph without the discard dialog. Undo restores the old canvas.
- Any manual canvas change sets the flag (a rename, a property edit, a delete), not only moves or resizes.
- "Delete a step and reconnect around it" diffs to remove-flow, remove-element and a retargeted `update-flow`. The retarget would touch a connection bpmn-js removes with the step, so validation rejects it (`update-flow …: connection removed with its endpoint …`) and the edit takes the full path.
- A graph of black boxes only has no process to hold: it imports with the placeholder process `Process_1` (kind `collaboration`, named after the file), no elements, and message flows between the pools. Collaboration-level artifacts (annotations, groups) have no process to join and are listed as skipped. A file with no process and no participants still fails with `no bpmn:process found`.
- A lane-less pool still gets its unnamed lane only in render and compare (`Lane_<pool id>`), so the first manual edit on such a canvas reconciles one lane as a container change. This predates black boxes and also holds for a plain lane-less pool.

Fix direction: compare guard issues per changed id, key the edge check on the set of crossed nodes, and set the flag only when shape bounds differ from the last app-written XML.

## Suggested order

1. **Engineering** — alpha upgrade plan (#6), fallback-code frequencies (#2). (#13, participant order after layout, is resolved.)
2. **Authoring workflow** — on-demand import types (#3), measured sketch quality for image input (#10), live verification of JSON mode and the precision eval (#18).
3. **Semantics** — on-demand node types (#11), reference corpus (#12).

## Document inventory

Historical files live in [docs/archive/](docs/archive/). They are not a source of truth and are kept for context.

| File | Subject | Status |
|---|---|---|
| `docs/archive/github-issue-setup.md` | initial scaffold, 30/70 split | layout superseded; BYOK/storage rules still binding |
| `docs/archive/github-issue-sprint1-fix.md` | grid layout, component exports | superseded by floating UI |
| `docs/archive/github-issue-sprint1.5-ui-polish.md` | navbar, slate/indigo theme | navbar removed; palette still in use |
| `docs/archive/OPTIMIZATION-PLAN.md` | earlier optimization plan | superseded by FUTURE.md and the Resolved list above |
| `docs/archive/REFERENCE-REPOS.md` | backend-free ideas from two reference repos | historical input to FUTURE.md |

The later sprint issue drafts (LLM refactor, token optimization, pool/lane rendering, incremental JSON, layout fixes) were never committed; their outcomes are in the Resolved list (Vercel AI SDK transport, limits and compact retry, 2.0 alpha layout stage, RichGraph full-state, `normalizeRichGraph`).

## Verification commands

```bash
# Node 22.20+ (CI pins setup-node 22.20.0)
bun run build
bun run lint
for f in src/lib/*.selfcheck.ts; do npx tsx "$f" || exit 1; done
```
