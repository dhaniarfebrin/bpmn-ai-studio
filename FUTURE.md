# Future Development

Review snapshot: 2026-10-28 (the record of the first two rounds; the status below is current to v0.11.0, 2026-11-02). Based on a full local run, a deterministic mock session, a live DeepSeek session and a code review of the current `main` (`b1bdab4`). This file replaces the previous backlog. `KNOWN-ISSUES.md` remains the defect list; the execution plan for everything below lives in [docs/superpowers/plans/2026-10-28-future-development.md](docs/superpowers/plans/2026-10-28-future-development.md).

The longer-term agent / self-hosted / SaaS architecture, its layer contracts and per-component status live in [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md); the milestone plan (M0–M6, MVP = M1 closed alpha) is in [docs/MILESTONES.md](docs/MILESTONES.md).

**Status at the end of the first round (2026-10-28):** roadmap phases 1–10 are done on `feat/future-development` (see the Roadmap for commits). Final run: `bun run test` passes 16 selfcheck files and 180 Vitest tests in 28 files; Playwright lists 67 E2E tests. Everything that needs an API key is deferred to the M1 release gate (see Deferred release gates). The review below is kept as the record of what was found; the fixes and their evidence are in [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

**Trust strategy (delivered 2026-10-29):** the follow-on round on `feat/trust-precision` made the assistant honest, precise and checkable, in phases A–D: honest no-change outcomes and a state invariant with heal, round-trip property tests, typed container ops with a scope freeze and name locks, change highlighting, a per-model precision eval, clarifying questions, process templates and provider JSON mode. The plan is [docs/superpowers/plans/2026-10-28-trust-and-precision.md](docs/superpowers/plans/2026-10-28-trust-and-precision.md); the defects it fixed and the limits it leaves are in [KNOWN-ISSUES.md](KNOWN-ISSUES.md). Final run: `bun run test` passes 16 selfcheck files and 984 Vitest tests in 64 files; Playwright lists 85 E2E tests. Two items need a key and stay with the product owner: `bun run eval:live` for the precision scenarios and a JSON mode smoke test on DeepSeek (see Deferred release gates).

**Status now (v0.11.0, 2026-11-02):** after those two rounds the app gained the Camunda engine selector with placeholders (v0.5.0), a floating layout (v0.6.0), forms for every User Task with AI generation and a walkthrough (v0.7.0), selection and screen context for the assistant (v0.8.0, v0.8.1), Decisions (DMN) with a Business Rule Task link and chat edits (v0.9.0, v0.10.1), forms created and edited from the chat, also in batches (v0.10.0, v0.10.1), the progressive reveal of AI changes (v0.10.0) and the technical Properties panel with live engine checks (v0.11.0); [CHANGELOG.md](CHANGELOG.md) has the detail. `bun run test` passes 16 selfcheck files and 3201 Vitest tests in 300 files; Playwright lists 432 E2E tests in 68 spec files. The next steps are the M1 release gate and the parked lists below.

**Goal of the future-development round:** make the app robust and usable by a non-technical person who can describe a process in their own words but has never heard of BPMN.

## Guardrails

- No required server, account, database or API proxy.
- LLM output is semantic only; layout stays deterministic. The model never owns coordinates.
- Unsupported BPMN structures are skipped or rejected with a visible report, never silently dropped.
- A feature enters this list only with a target user need and a fixture.
- Every automatic path has a safe fallback, and every fallback is recorded in local diagnostics.

## How this review was done

| Check | Result |
|---|---|
| `bun run build` | pass (main ≈805 KB, lazy canvas ≈1.56 MB) |
| `bun run lint` | pass |
| `bun run test` | 16 selfchecks + 39 Vitest tests pass (at review time) |
| `npx playwright test` | 31/31 pass |
| Mock session (Explore sample, explain, ops edit) | works; see findings |
| Live DeepSeek (`deepseek-chat`) | generate and edit work; see findings |

Environment notes: a stale `node_modules` (no `vitest`, no `@testing-library/react`) makes `tsc -b` fail; run `bun install` after pulling. Playwright needs `npx playwright install chromium` once per Playwright version.

Live DeepSeek numbers:

- **Generate** (Indonesian leave-request prompt): ≈95 s, 4,732 tokens. The result had 5 lanes, 3 gateways and a `P3D` timer boundary, and the semantics were correct.
- **Edit** ("add a service task after Send Confirmation Email"): <25 s, 1,819 tokens. It was applied through the ops path in place.

## Confirmed defects (all resolved)

Each item was reproduced in the browser. All five are fixed on `main`; [KNOWN-ISSUES.md](KNOWN-ISSUES.md) lists the commit and the test for each. The text below is the original finding.

### D1. Reset leaves stale chat state — P1 (resolved)

`handleResetDiagram` (`src/features/bpmn/BpmnCanvas.tsx`) clears the store and the canvas. However, `appliedGraphRef` and `appliedXmlRef` in `useChatLogic` still hold the old diagram. The first prompt after a reset then:

1. opens a false structural review ("13 elements removed, Removed lane Operations");
2. opens a false "Discard manual canvas edits?" dialog;
3. pushes a snapshot of the old diagram.

Reset also keeps the old chat history.

### D2. Incremental creates land in the wrong place — P1 (resolved)

`applyGraphOps` positions new shapes from the fallback renderer's grid (`node.center * CELL_SIZE`). The canvas shows `bpmn-auto-layout` coordinates, so the two disagree:

- mock: "Notify Legal" landed on top of an end event;
- live: "Arsipkan Dokumen Cuti" landed bottom-left, with its flows running backwards.

### D3. Floating chrome covers controls and the diagram — P2 (resolved)

At 1200×1027, the prompt card covers **Reset Diagram**. `fit-viewport` ignores the palette, the prompt card and the zoom toolbar.

### D4. Explore sample shows warnings on first contact — P2 (resolved)

**Explore sample** imports a test fixture that deliberately contains warnings.

### D5. Small polish — P3 (resolved)

The page title is `bpmn-ai-studio`. The send button has no accessible name. Summaries are always English, even for Indonesian prompts.

Correction to the first review pass: the API key field is already `type="password"`.

## Risks found by reading code

- **Partial incremental apply.** A throw midway through `applyGraphOps` leaves a half-changed canvas. That canvas then triggers a false "manual edits" dialog.
- **Every incremental apply re-routes every edge.** Manual bends are lost.
- **Snapshot before render.** A failed render leaves a no-op restore snapshot.
- **Edit history reset by a manual edit.** The reconciled base graph takes a fresh `meta` from `importBpmnXml`, so `editHistory` is wiped.
- **Stateless model context.** Only `[STATE]` and the new request are sent, so "undo that" cannot work.

## Deep analysis: robustness

| # | Finding | Evidence | Impact |
|---|---|---|---|
| R1 | The request timeout is a 120 s **total** budget, not an idle timeout | `REQUEST_TIMEOUT_MS` in `llmLimits.ts` starts once per request; the live generate already took ≈95 s | Larger processes and reasoning models fail after the user waited two minutes |
| R2 | DeepSeek output is capped at 8,192 tokens; a truncated graph is retried compactly, then fails with "Try a smaller change" | `deepseek.ts`, `generateRichGraph` | A big process costs two long calls and ends in jargon |
| R3 | **Cancel** resets `isLoading` immediately, but only the LLM call is abortable; validation, review dialogs and rendering keep running | `cancel()` in `useChatLogic` | A second prompt can start while the first still writes the canvas |
| R4 | Two tabs share the same `localStorage` keys with no `storage` listener | no listener in `src/` | The last tab to save silently overwrites the other; with multiple diagrams the risk grows |
| R5 | Provider errors reach the user as raw SDK text | `AlertBanners` prints `error.message` | "401", "Insufficient Balance" or "Failed to fetch" mean nothing to a non-technical user |
| R6 | All work lives only in this browser's storage; there is no backup | export is per-diagram `.bpmn`/`.svg` | Clearing site data or switching laptops loses every diagram and chat |
| R7 | Undo is split: Ctrl+Z covers manual edits only, and the icon-only restore button covers AI edits | `commandStack.clear()` after imports; `Undo2` icon with a count | Users do not find the way back after a bad AI edit |

## Deep analysis: non-technical users

| # | Finding | Evidence | Impact |
|---|---|---|---|
| U1 | The UI speaks in BPMN and internal ids | placeholder "Describe your BPMN diagram"; warnings like `element d1: no laneId`; review lines like `Added flow flow_3`; the explain prompt asks the model to "cite element ids" | Users cannot act on the messages and lose trust |
| U2 | The empty canvas gives no starting point | no example prompts anywhere in `src/` | Blank-page problem; users do not know what to type or how detailed to be |
| U3 | The properties panel is open by default | `propertiesPanelCollapsed: false` | 320 px of expert-only fields on a first visit |
| U4 | No image export for documents, slides or chat apps | only `.bpmn` and `.svg` | Non-technical users rarely know what to do with SVG |
| U5 | Auto-fixed issues show in the same amber banner as real problems | normalize warnings join the banner in `renderToModeler` | Users see warnings they cannot and need not fix |
| U6 | New users get no provider recommendation or key walk-through | `SettingsModal` defaults to OpenAI | BYOK is the biggest barrier for a non-technical user |
| U7 | The whole UI is English | project rule "user-facing strings are English-only" | Indonesian non-technical users may struggle; decided below |

## Improvements

| # | Improvement | Covers | Size |
|---|---|---|---|
| I1 | ~~Split `useChatLogic.ts` (1,111 lines) into canvas sync, op summary and the hook~~ Done: module split (2026-10-28), see `docs/superpowers/plans/2026-10-28-module-split.md` | maintainability | M |
| I2 | Streaming progress: elements received while the model writes | 95 s silent wait | S |
| I3 | Answer in the user's language | D5 | XS |
| I4 | Send the last edit prompts as `[HISTORY]` | stateless context | S |
| I5 | Record schema and truncation retries in diagnostics | evidence for later decisions | XS |
| I6 | Hybrid apply with verification (next section) | D2, partial apply, re-routing | L |
| I7 | Idle timeout, safe cancel, plain-language provider errors, truncation guidance | R1, R2, R3, R5 | M |
| I8 | Plain-language layer: names instead of ids, auto-fixes moved to details, clear restore label | U1, U5, R7 | M |
| I9 | Empty state with example prompts; properties panel collapsed by default; DeepSeek default with key steps | U2, U3, U6 | S |
| I10 | PNG export and workspace backup/restore | U4, R6 | S |
| I11 | Multi-tab guard | R4 | S |

## Hybrid apply: one semantic source, incremental where safe

Today two code paths turn RichGraph into BPMN:

- `graphToXml` builds the full XML, which is imported and laid out;
- `applyGraphOps` re-implements element creation through the bpmn-js `modeling` API.

The incremental path came first (2026-10-24). Position preservation for the full path arrived a day later. Both stayed, and they already disagree on coordinates, which caused D2.

**Design:**

1. **Build the target XML once.** Every edit goes through `graphToXml`, then auto-layout, then validation. This is the only place BPMN semantics and layout are produced.
2. **Patch the live canvas when containers are unchanged.** The data comes from the target XML:
   - **Semantics:** copy business objects with bpmn-js's built-in `moddleCopy.copyElement`. This replaces the per-type helpers `attachEventDefinition`, `attachLoop` and `formalExpression`.
   - **References:** `moddleCopy` skips references by design. Re-wire the three that matter: host (`attachedToRef`), `dataStoreRef` and `categoryValueRef`.
   - **Placement:** take the new shape's offset from an anchor neighbour in the target layout, and apply that offset to the anchor's live position. If the result collides, use `getNewShapePosition` or nudge the shape down.
   - **Updates:** property updates also come from the target business object. Type changes use `bpmnReplace`.
   - **Re-routing:** only connections touching changed elements are re-routed.
3. **Container changes** (pool, lane, process) keep the full import with position preservation. A restored position is kept only when it still sits inside its new lane.

**Safety net:**

1. **Verify after every incremental apply.** Read the live canvas back with `importBpmnXml(saveXML())`, align container ids, and compare it semantically with the target graph. On any difference, re-import the pre-apply XML, take the full path and record `incremental-mismatch`. The worst outcome is a full import, never a wrong canvas.
2. **Atomic.** A throw also restores the pre-apply XML (`incremental-threw`). The false "manual edits" dialog cannot appear.
3. **Coded diagnostics.** The codes are `incremental-unsupported`, `incremental-mismatch` and `incremental-threw`, each with the op list and the difference. Frequencies show where to invest.
4. **Kill switches.** `VITE_INCREMENTAL_APPLY=false` at build time, or `localStorage['bpmn-studio.debug.forceFullImport'] = '1'` at runtime.
5. **Differential tests in CI.** The same edit scenarios run through both paths, and the resulting diagrams must be semantically identical.
6. **Bug intake loop.** A user clicks **Copy diagnostics**. The report becomes a fixture in `e2e/fixtures/regressions/` and is added to the differential suite.

**Known pitfalls:**

- Parse the target XML with a separate `BpmnModdle` instance. `moddleCopy` refuses ids that are already claimed, so using the canvas's own moddle would produce elements without ids.
- Verification compares through `alignContainerIds` and `normalizeRichGraph`, with an explicit list of ignored fields. False positives only cause a safe fallback, and they show up in diagnostics.
- Auto-layout now runs on every edit (typically <1 s, capped at 5 s).

## Roadmap

Ordered; each phase shipped working software. All eleven phases are done.

1. **Fix and polish** — D1–D5, I1. Done: `42f0662` (I1 split), `40d97ac` and `7807934` (sample, title, send label, shared artifact list, canvas-ready import), `9e057a0` (D1 reset), `c255c1b` and `f4380f9` (D3 chrome).
2. **Hybrid apply** — I6 with its safety net and differential tests. Done: `7812cc5` and `a9e28e3` (target build and verification), `4902cc7` and `b27360a` (generic copy and placement), `f2b4907` and `dab1c51` (differential suite and regression intake).
3. **AI experience and request robustness** — I2–I5, I7. Done: `b61f147` and `ecbad02` (I2 streamed element count), `37a68cb` (I3 language, I4 `[HISTORY]`, I5 retry diagnostics), `4c922b5` and `0357fb0` (I7 idle timeout, safe cancel, provider errors, truncation guidance).
4. **Multi-diagram workspace.** Done: `bbe624a` and `1c1d4d9`.
   - A diagram list with a per-diagram graph, chat, snapshots and draft.
   - Storage stays in `localStorage` with per-diagram keys. The default diagram keeps today's keys, so no migration is needed.
   - A small diagram is ≈25 KB. Move to IndexedDB only when quota warnings appear in diagnostics.
5. **Image input** — photo, whiteboard or screenshot → RichGraph for vision-capable models. The control is disabled for models without image input (`modelCatalog.ts`; DeepSeek Flash counts as capable by owner decision, no live image run yet). Done: `9bb0ac5` and `c75cd3a`.
6. **Live evaluation corpus** — a manual, key-gated suite of real prompts with semantic and layout invariants. Never runs in CI. Done: `29251d7`. Run live once, on DeepSeek only (corpus 4/6, precision 10/10, per `CHANGELOG.md`); other providers pending, see Deferred release gates.
7. **Non-technical user layer** — I8, I9. Done: `4be6876` and `0531966` (I8), `1fc533b` (I9).
8. **Safety for local data** — I10, I11. Done: `a6014fa` and `f0719b8` (I10 PNG export, backup), `384c318` and `9abbf9a` (I11 multi-tab guard).
9. **Indonesian UI** — U7, following the decision below. Done: `f6e2a0a` and `6c5c519`.
10. **Documentation consolidation** — README, KNOWN-ISSUES and this file; historical plans moved to `docs/archive/`. Done: the commit `docs: consolidate backlog and archive historical plans`.
11. **Trust and precision** — phases A–D of [the plan](docs/superpowers/plans/2026-10-28-trust-and-precision.md), on `feat/trust-precision`. Done:
    - A, honest outcomes and state: `35d18c1`, `a49c290`, `b8709be` (no-change outcome, state invariant, heal); `d48107a`, `46d6103` (property tests, lone lane-less pool).
    - B, change one thing: `e9c55e1`, `4ba4b4b`, `0343657` (typed container ops, scope freeze, name locks), with safety valves in `47f8ddd`, `369e315`.
    - C, visible and measured: `8836612` (highlight), `6b5da62` (precision eval).
    - D, asking and starting: `9ac9cd5`, `687e233` (clarifying questions); `37f97a6`, `bae1af7` (templates); `b2d3088`, `4cba520`, `4711e44` (JSON mode).
    - Final review fixes: `4e468d6`, `c31d051`.

### Deferred release gates (user-owned, manual)

- ~~Activate the Cloudflare Pages deployment~~ Done: the `release` branch is live at https://bpmn-ai-studio.pages.dev (v0.1.0, 2026-10-28; see `DEPLOY.md`).
- ~~Enable Cloudflare Access~~ Dropped: the alpha is public and testers bring their own key (docs/MILESTONES.md, Decisions). Revisit if the link spreads.
- Smoke-test the deployed URL in a private window: key, generate, reload, restore, export.
- Live check with DeepSeek and one image-capable provider, and `bun run eval:live` with a key (the corpus and, since the trust round, the eight precision scenarios, run once per model you want to compare). Both are deferred to the M1 release gate ([docs/MILESTONES.md](docs/MILESTONES.md) M1 §6) because the coordinator holds no API key. The live check covers:
  1. generate from an example chip;
  2. edit;
  3. manual move plus edit;
  4. reset, then restore;
  5. image generate;
  6. new diagram, then switch back;
  7. backup and restore;
  8. two tabs.

  Diagnostics after the live check must show no `incremental-mismatch` or `incremental-threw` entries. `bun run eval:live` must pass every non-vague corpus entry, and its vague-prompt results feed the clarifying-questions decision. The precision results (`eval/results/<date>-<model>.md`) show per model how often an edit touches more than was asked; tune `eval/scenarios.json` after the first run.
- Smoke-test JSON mode on DeepSeek (generate, edit, ops edit, question) and check the diagnostics for `JSON mode unsupported`. The fallback is proven only against a fake `fetch`, so one real run per JSON-mode provider (OpenAI, DeepSeek, Gemini) is the evidence that is still missing.

## Decisions (product owner, 2026-10-28)

- **UI language (U7): English and Indonesian.** A small in-repo dictionary, no library. The locale comes from `navigator.language`, with a switch in Settings. Model prompts, diagnostics and ids stay English; model answers follow the user's language (I3).
- **Properties panel labels: English in v0.11.0, translated since (unreleased).** A dictionary (`src/i18n/panelLabels.id.ts`) behind the panel's `translate` service; the 18 help texts, the engine hint and the engine checks follow the screen language as before.
- **Clarifying questions for vague prompts: only for bare prompts.** The live eval (2026-11-04) gave sensible diagrams for both vague corpus prompts, so a vague prompt with a subject still draws. A first prompt that names no subject ("buat diagram") gets one question with four picks, decided in code with no model call. The trust round added model-asked questions only for ambiguous edits of an existing diagram (the ops path).

## Rabbit holes

1. **Growing the incremental path type by type.** Hybrid apply replaces this with a generic copy from the target XML plus verification. Do not add per-type code to `applyGraphOps` again; if verification reports mismatches for a type, fix the copy or rewiring rule, not a special case.
2. **Layout pixel-chasing.** Ragged participant edges, content-derived lane heights and cross-plane containment are cosmetic, and the layout library is a pinned alpha. Upgrade only to a stable 2.x after diffing every fixture.
3. **Full BPMN spec coverage.** Rare types add schema, prompt and emitter weight for no current user. Add a type only with a user and a fixture.
4. **Tuning the intent regex.** `looksLikeQuestion` is a cheap pre-filter; the LLM classifier decides.
5. **Structured-output mode across five providers.** Measure retries first (I5). The trust round shipped JSON mode for OpenAI, DeepSeek and Gemini behind a one-retry fallback; do not extend it to Anthropic or the router without a live measurement.
6. **Generating huge processes in one call.** Chunked or continued generation fights the output cap and the schema. Guide users to generate the main flow first, then refine (I7).
7. **Documentation as a second codebase.** Keep the living documents few (README, CHANGELOG, KNOWN-ISSUES, this file, `docs/INTERNALS.md`, `docs/AGENT-ARCHITECTURE.md`, `docs/MILESTONES.md`) and archive the rest.
8. **Collaboration without a backend.** Stays parked.
9. **Bundle trimming.** The 1.5 MB canvas chunk is lazy; further splitting has little user-visible gain.
10. **Cost estimation in money.** Provider prices change often. The app shows a session estimate only for models with a price verified on the provider's page (`src/lib/modelPricing.ts`, last checked 2026-10-29 and 2026-10-30), says when a model has none, and treats DeepSeek as an upper estimate (KNOWN-ISSUES #19). Keep the table small and dated; do not add unverified prices.

## Not doing (with reason)

- **Merging the intent classifier into the ops call** — it saves one call only for question-shaped prompts.
- **IndexedDB now** — localStorage covers the multi-diagram phase.
- **Mobile/touch pass** — no mobile user identified; the bpmn-js palette and properties panel are desktop-first.
- **Guided tour** — the empty state (I9), the privacy gate and Explore sample cover the first run.

## Parked without backend

- Server-scoped API keys, revocation, teams, audit log and shared projects.
- Central template/process library.
- Server-side AI proxy or analytics.

## Parked minors (from the task reviews)

Small findings accepted during the round. Pick them up only when a related file is touched again or diagnostics show a real cost.

- **Stale `onSubmit` state.** (The in-flight-request-across-a-diagram-switch hazard is fixed: the page diagram id is frozen and a stale tab stops writing and aborts its request.) `onSubmit` reuses `diff` after awaits even if `appliedGraphRef` changed mid-submit, and the snapshot gate may use a stale `previousGraph`/`diff`.
- **Apply and verification.** The annotation comparison ignores `label` (false mismatch, safe fallback); nested event-definition refs (`messageRef`, `signalRef`) would point at target-model objects; a partial-failure throw is labelled `incremental-unsupported`; unknown `laneId` falls back to the root; the rollback skip and the build-failure diagnostic have no dedicated unit tests; `describeOp` and `describeOps` names are close; `group` patches and lane moves stay `incremental-unsupported`.
- **Streaming and transport.** O(n²) regex rescan per delta for the element count; `cancel()` followed by a new submit can share refs during the old `finally`; "1 elements" plural; idle timer not re-armed at retry start; the 429-via-`onError` retry has no unit test; cancel during an open confirm dialog keeps loading until answered; the truncation diagnostic order is not pinned by call order and `[HISTORY]` is tested only for `editRichGraph`.
- **Provider errors.** Any 404 maps to "model not available", which misleads for a wrong router base URL; Gemini answers 400 for an invalid key and shows the raw "Gemini API error: Bad Request".
- **Request-level limits.** `REQUEST_MAX_MS` (5 min) bounds one model call, not one user request, so a chained intent, ops, edit and repair run can take longer in total while `errors.maxTime` says the request took over 5 minutes.
- **Stale-tab edges.** A tab that turns stale after a write was attempted can show a false "storage full" warning; the abort-on-stale wiring in `useChatLogic` has no unit test; the multitab E2E relies on the mock's 10 s slow delay and can miss (not falsely fail) on a stalled host; `loadCanvasDraft` still removes a mismatched draft without the stale gate.
- **Workspace and backup.** A PNG export failure has no user-visible message; corrupt stored entries export as `null`; fresh empty diagrams are skipped on import (counted); the name cap applies before the " (imported)" suffix (up to 91 characters); the storage-full message uses a plural for N=1; `scopedKey` parses workspace JSON per call; a stale multi-tab dialog may stack with Settings or Onboarding dialogs; another tab's rename leaves the header name stale until reload.
- **Image input.** The `as ModelMessage` cast loosens types; there are no unit tests for the `onSubmit` guards or E2E for the validation banner and replace confirm; an image replaces manual drawings without confirmation when `richGraph` is null; no unit test that a failed render leaves no snapshot; downscale landed later (`downscaleImage.ts`).
- **Plain-language layer.** The thrown "Semantic validation failed" error and auto-layout warnings still carry raw ids; id-like English words (for example `end`) could be replaced by names; dangling-flow sentences omit flow names; link names containing ": " truncate.
- **Localization.** `detectLocale` needs a global `navigator` on Node below 21; some tests use `spyOn` without restore; remaining English strings in the Indonesian UI: workspace restore/import errors, provider-model fetch errors (`API Key is required`, the `Skipped:` prefix), `bpmnImport` issue texts, `canvasSync` render errors, the usage `tok` unit, `Unknown error occurred`, unmapped semantic codes, and the bpmn-js properties panel; "router" and "boundary event" are unexplained in id copy.
- **Onboarding and layout polish.** The empty-state card at `bottom-44` can be overlapped by a tall prompt card; no unit tests for `ChatWindow` hide conditions or the Settings copy; the sample flow F5 routing is cosmetic; an up-to-10 s silent wait for `importBpmnFile` callers (no spinner); no test for the already-registered fast path.
- **Tests and eval.** `waitForTimeout(500)` before export in the differential suite and a fixed `waitForTimeout(300)` in `reset.spec.ts`; only the "Apply change" dialog is auto-handled in the differential suite; no comment at the `expectIncremental` parse; a second browser context leaks if the second `newContext` rejects; `eval/` is not type-checked by the build; the Worker stub is never restored; boundary assertions lack messages; no log line when `analyze` throws; the language heuristic is crude; the router provider is unsupported in the eval; stray blank lines in `richGraphNormalize.ts` and `tabSync.test.ts`; a long meta literal in `opsSummary.test.ts`; long unformatted lines in `applyVerify.test.ts`; triple-slash node types where `import.meta.glob` is an alternative.

## Parked after the trust and precision round

Findings from the task reviews and the final review that were accepted and not fixed, one line each. The three product-visible limits (participant order after layout, since resolved; pool name locks; no restore point on a hand-drawn canvas) are also in [KNOWN-ISSUES.md](KNOWN-ISSUES.md) (#13–#15).

- **Typed ops, lone `create-pool`.** On a graph with neither lanes nor pools it wraps the whole process in the new pool, which may not be what the user meant.
- **Typed ops, lane order.** Several lanes moved into a new pool in non-ascending emit order scramble their sibling order.
- **Typed ops, cross-pool parents.** A `parentLaneId` that points into another pool is accepted and then dropped by normalize, and a child lane moved alone to another pool loses its parent silently.
- **Freeze valve, custom attributes.** `stripForEdit` drops custom attributes, so a wrongly scoped element that carries them produces a spurious `update-element` and the safety valve misses.
- **Freeze valve, element descriptions.** For the same reason an edit that changes only an element description is treated as no-change by `applyResult`, and it trips the valve.
- **Freeze note after a skipped repair freeze.** A skipped second freeze resets `frozen` to `[]`, so the "Kept N other item(s) unchanged." note is hidden although the first pass froze items.
- **Name locks, pruning.** Ids of removed items stay in `meta.lockedNames` forever; harmless, but unbounded by anything except the number of renames.
- **Name locks, evidence.** `e2e/precise-edits.spec.ts` would still pass without the lock, because the freeze alone keeps the typed name; only a unit test proves a lane lock revert.
- **Reconciled snapshot graph.** It drops fields that are not in the XML (pool `role`, lane `responsibilities`, element and flow `description`), so undoing an import after manual edits restores the canvas without them. This was inherited from `reconcileCanvas`.
- **Heal once per revision.** The breaker key is `meta.updatedAt`, so a snapshot that shares a revision already healed in the session is checked but not healed again.
- **Submit during restore or redo.** The prompt is not locked, so a submit between the heal's render and its commit could reconcile a half-healed canvas. The window is tiny and the race pre-dates the round.
- **Templates, undo to empty.** A template or first diagram loaded onto an empty canvas leaves no Undo; Reset Diagram covers it. Supporting it needs a snapshot schema change and restore-to-null logic.
- **Clarify tests and size.** No unit test for a cancel during the ops call followed by a clarify, and `useChatLogic.ts` is about 640 lines, over the 300-line rule for new files.
- **Highlight, clearing.** Any `commandStack.changed` after marking clears the marks, and there is no way to tell a user command from a programmatic one.
- **Highlight, colour.** The canvas has no dark theme, so one orange is used for both; the arrowhead exemption matches inline style text (`fill: white`, `fill: none`), so a custom fill in another format would turn orange on a highlighted conditional diamond.
- **Summary line wording.** `Renamed start "…"` and `Renamed end "…"` use the bare kind label, and a process rename on a graph with pools prints a "Renamed process" line although the canvas shows no change.
- **Applied outcome type.** `changedIds` and `changedSummary` are optional on the `applied` outcome because `applyImage` returns neither.
- **Ops result warnings.** Normalize warnings with a visible code now reach the warning list (`syncWarnings`) for an ops result, as they already did for a full edit.
- **JSON mode, tests and naming.** No test distinguishes validating the normalized graph from the raw one in `applyGraphEditPlan`; the `'openai'` and `'gemini'` values of `jsonMode` are never branched on (a boolean would do); `llmTransport.ts` is about 385 lines, already over the limit before the round.
- **Property tests.** `graphDiff.property.test.ts` compares the raw applied result with `normalizeRichGraph(after)` and passes only because its bases are already normalized; a black-box pool (lane-less beside laned pools) gets a synthetic lane named after the pool when the canvas is re-imported.
- **Test size.** `runModel.test.ts` is 308 lines, and the I1 incremental-eligibility assertion is an inline boolean rather than a drive through `applyResult`.
- **Precision eval.** A move step checks that the element changed, not that it landed in the named lane; a same-day rerun with the same model overwrites its results file; the clarify scoring change has no automated red test because it needs a key.

## Follow-up ideas

None open from the earlier rounds. The participant-order restore that was listed here shipped (KNOWN-ISSUES #13).

- **Dark theme for the app** (parked 2026-11-10, owner: not before the alpha; not in the Brief's scope). Today only the docs page follows `prefers-color-scheme`; the app and its screenshots are light. What it takes:
  - The shell already uses tokens (`--surface`, `--hair`, `--canvas` in `src/index.css`, `float.css`, mapped in `tailwind.config.js`), but about 290 Tailwind colour utilities (`bg-white`, `text-slate-*`) in the components and about 120 hex literals in 12 source files are hard-coded.
  - bpmn-js, dmn-js, form-js and the Properties panel carry their own CSS (`bpmn-chrome.css` alone is 600 lines). The canvas and the SVG text colours need an inverted palette without changing the exports; the highlight colour assumes a light canvas (see "Highlight, colour" above).
  - Decide first whether PNG, SVG, PDF, Word and video exports follow the theme (default: they stay light).
  - Docs: a dark screenshot set (`docs.spec.ts` with `colorScheme: 'dark'`, 22 images) served through `<picture>` with a `prefers-color-scheme` source; then drop the `figure img` dimming in `docs.css` for the images that have one, and extend `docsPage.test.ts`.
  - Rough size: several sessions, estimated from the code, not planned yet.

## Parked after the technical Properties panel round

The panel round (v0.11.0) shipped guidance, validation and polish on the official panel (limits in KNOWN-ISSUES #24). Later, as separate tasks, in this order:

1. **Engine version picker.** A choice of Camunda 7.20 to 7.24 and 8.6 to 8.11 that writes `modeler:executionPlatformVersion` and selects the rule set; today the version comes from the diagram.
2. **Dependency upgrade** of `bpmn-js-properties-panel` (5.65), `zeebe-bpmn-moddle` (2) and `camunda-bpmn-moddle` (8), gated by the fixture round trip and the Docker smoke. Entry ids are internal to the panel package, so Show and the field errors need a re-check.
3. **FEEL variable autocomplete** with `@bpmn-io/variable-resolver`.
4. ~~Form tab to `formRef` / `formDefinition` link on export~~ Done (unreleased): Export > **BPMN + forms (.zip)**. Still open: proving the zip on a real engine (Docker smoke).
5. **Element templates and connectors.**
6. ~~Indonesian panel labels~~ Done (unreleased): a dictionary behind the panel's `translate` service. Still open: owner review of the wording.
7. **Fill engine settings from business hints**, such as a lane role becoming a candidate group. A suggestion the user accepts, never the model writing `ext`.

## Parked after the forms and decisions rounds

Open items from v0.7.0 to v0.11.0 (details and evidence in [KNOWN-ISSUES.md](KNOWN-ISSUES.md) #22 to #24 and the CHANGELOG known limits):

1. **A smoke run on Camunda 8.6**, the minimum version; only 7.22.0 and 8.8.5 are tested against real engines.
2. **A run of the live suites on a second provider** (forms, decisions, routing); everything measured so far is DeepSeek flash.
3. **Interface texts loaded per language**, which would recover most of the first-load growth that went past the 10 kB budget in v0.9.0.
4. **Walkthrough:** gateways whose condition is free text take the default branch (you can pick another), and branches that meet again before the end keep the previous layout order (v0.7.0).
5. **Decisions across documents:** changing a decision id does not rewrite the tasks that call it, and decisions are not shared between diagrams. Export BPMN carries them in the file (first process, `studio:decisions`); other tools may drop that element.
6. **Form requests:** a field-words-only prompt ("make the email required") reaches the forms path with a User Task selected, or with two field words when the diagram has forms, and needs a working router call (without one the assistant asks instead of editing); a request for more than 20 forms is refused.

## Parked after the requirements document round

The requirements document (unreleased, PRD and SRS, preview, PDF via print, Word, Markdown, AI narrative with Apply or Discard) is in; details and limits in [KNOWN-ISSUES.md](KNOWN-ISSUES.md) #25. Later:

1. ~~**A chat entry** ("make a PRD"): the assistant opens the workspace or drafts a section.~~ Done in v0.15.1: it opens the workspace with a button, with no AI call; a section draft is not part of it.
2. **HTML file export** of the document.
3. **Form mockup images** in the screens section (today a field table only).
4. **Document history**: a changelog per version of the document.
5. **Custom templates and branding** (logo, section lists, wording).
6. **Push to Google Docs or Confluence** (needs OAuth; see the connectors row in [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md)).
7. **Engine lint results in the SRS** (today a summary of the engine settings only).
8. **SLM per-item enrichment** once the small model is primary.
9. **Translation of user content** (names, labels and conditions stay as written; only headings and fixed phrases follow the document language).

## Requirements document round 2: the SRS as a journey, analyst notes and a developer handoff

Proposed 2026-11-07. Status: plan only, nothing built. Phase A goes first and alone (owner, 2026-11-07); B and C stay planned (see Decisions). Builds on the round above and on [KNOWN-ISSUES.md](KNOWN-ISSUES.md) #25; milestone entry in [docs/MILESTONES.md](docs/MILESTONES.md).

**Need.** The document is the hand-over from an analyst to a developer or a coding agent. Today the SRS is a catalogue by requirement kind: in `src/lib/reqdoc/__snapshots__/srs-leave-rich-id.md` the step "Review request" is spread over FR-03, UI-02, DATA-06/07, EXC-01, AC-01..04 and one traceability row, and the reader has to reassemble it. Wanted: the process read in order, one self-contained card per step (a user task shows its form and field list), and a pack a coding agent can read one step at a time.

**What the code already gives (checked 2026-11-07)**
- Every fact a card needs is derived already: screens and field tables (`derive/forms.ts`), gateway branches, events and integrations (`derive/graph.ts`), decision tables (`derive/rules.ts`), start-to-end paths (`derive/paths.ts`).
- `derivePaths` lists paths, repeats shared steps and skips subprocess insides, so it cannot give a reading order. A step-order walker is new work (NOTES: `computeWalk` does not narrate a whole diagram either).
- A free-text note per element exists: `description` in the RichGraph round-trips as `bpmn:documentation` (`graphToXml.ts`, `bpmnImport/documentation.ts`), the Properties panel shows it as "Element documentation", and `derive/graph.ts` appends it to the flow line. Phase B starts from it.
- Still blank in the leave-rich fixture, and the reason a card looks thin: service task input, output and failure handling; send task channel, recipient and content (INT-04..06, Q-01..03); every NFR target.

**Fixtures.** `srs-leave-rich-{en,id}` (user tasks with forms, DMN, service task, send tasks, timer and error boundary) plus new ones: a loop-back, a parallel gateway, a subprocess with a boundary event, two pools with a message flow.

### Phase A — journey layout (no new input)

Goal: the SRS reads as the process. Same facts, same requirement ids, new order.

1. **Model** (`src/lib/reqdoc/model.ts`): section id `journey`; `DocSection.steps?: DocStep[]` where a step holds element id, reading number, title, BPMN type, lane, requirement ids, ordered blocks (`DocItem`s) and `DocTable`s, and where the flow goes next.
2. **Reading order** (new `derive/journey.ts`): depth-first from the plain starts. At a gateway the default or yes-labelled branch comes first, then the others as grouped branches; a join already printed becomes "continues at step N"; a loop-back becomes "returns to step N". Subprocess insides nest under their card, boundary events attach to the host card, event subprocesses follow the main flow, and each further pool follows with its message-flow hand-over lines. Numbers are for reading only; identity stays the requirement id and element id.
3. **Card contents by type** (all from existing derivers, nothing guessed, a missing fact stays `[?]`):
   - User task: lane as actor, the element note as purpose, data shown from earlier steps, the form's field table (type, required, validation, show-when, options), variables it writes.
   - Service or script task: purpose, kind of implementation (never raw `ext` values), failure path from its error boundary, input and output as `[?]` until Phase B.
   - Send or receive task: channel, recipient, content as `[?]` with their Q ids.
   - Business rule task: the decision table in the card of the first task that uses it; later cards point to it.
   - Gateway: the question, a branch table (answer, condition, goes to), the default.
   - Events: trigger for start and intermediate, resulting state for end; timers with their duration.
   - Every card ends with its scenarios (AC ids that pass through it) and its open questions (Q ids), plus the next step.
4. **Template and build** (`templates/srs.ts`, `build.ts`): `journey` replaces `interfaces`, `functional` and `events` in the SRS; `data` stays as the consolidated data dictionary and `rules` keeps the decision tables; the gateway BR lines fold into the gateway cards. Ids come from the same registry in the same order, so PRD and SRS still share every number and the SRS ids do not change.
5. **Renderers:** `ReqDocPaper.tsx` with `reqdoc.css` (screen and print), `render/markdown.ts`, `render/docx.ts`. Step blocks are compact: empty rows are omitted and consecutive unnamed events merge.
6. **Text:** headings and fixed phrases in `templates/text.{en,id}.ts` and a `derive/journey.text.ts` (same keys in both languages, type-checked).
7. **Docs:** `docs/INTERNALS.md` requirements section, README line, CHANGELOG.

Tests (written first): every top-level element appears in exactly one card or in an "unreached" note; every FR, UI, INT, BR and EXC id of the old layout appears in a card (no requirement lost); the id registry after the build equals the one from the old layout; the PRD output is unchanged; loop, parallel, subprocess and two-pool fixtures give a stable order; the 14 SRS golden files are regenerated and the diff reviewed; `e2e/reqdoc.spec.ts` checks one user-task card (field table, timer exception, scenarios) in the preview and in the Word unzip.

Done when: in the leave-rich fixture "Review request" shows its form, its data from "Fill in leave form", the timer exception, the next gateway and AC-01..04 in one card.

### Phase B — analyst input, only where Phase A shows a gap

Goal: the analyst fills what the diagram cannot say, and the card changes from `[?]` to fact. Nothing is invented by the model; AI only drafts, and the user applies.

1. **Surface what exists:** the element note is already the card's purpose; add a one-line hint in the Properties panel that it feeds the document.
2. **Structured step notes** in the requirements record (`reqdocRecord.ts`, same storage key, inside the JSON backup, existing size caps), keyed by element id with a small fixed field set per type: service task (input, output, on failure, notes), send task (channel, recipient, content), user task (SLA, assignment rule). A filled field replaces the `[?]` on the card; a deleted element drops its notes with a notice.
3. **Answer open questions in place:** each Q row in the workspace gets an input. The answer is written to the matching step field, the question moves to "answered" and its number is retired, never reused (the registry already does this).
4. **NFR targets** get a value field per item instead of a whole-section override.
5. **Form wireframe** on the user-task card: a deterministic SVG drawn from the form spec (boxes by field type), PNG in Word, the same approach as `diagramSvg.ts`. This is parked item 3 above.
6. **AI draft per step** (optional, last): reuse `reqdocTransport` and `reqdocCheck` with the number guard; Apply or Discard as today.

Tests: filling a field flips the card and the readiness count; an answered question leaves the open list; a deleted element drops its notes; backup round-trip with notes; the AI draft never reaches the document without Apply.

### Phase C — developer and agent handoff

Goal: a coding agent understands the analysis without a person re-explaining it. A static pack, no server (Guardrails).

1. **Export → Spec pack (.zip):**
   - `README.md`: how to read the pack and the status legend.
   - `AGENTS.snippet.md`: a block to paste into the repo's `AGENTS.md` or `CLAUDE.md` (read `steps/` first; never implement an item marked `[?]`; ask or add to `open-questions.md`; cite requirement ids in tests and commits).
   - `steps/NN-<slug>.md`: one file per card, with front matter (requirement ids, element id, type, lane, next, scenarios).
   - `spec.json`: the whole document as data, with a schema version.
   - `process.bpmn` (decisions embedded) and `forms/*.json`, reusing the forms zip builder.
   - `acceptance/*.feature`: the AC items as Gherkin.
   - `open-questions.md`.
2. **Contract with the code:** requirement ids are the shared key (`// implements FR-03`, `describe('AC-02')`). Because ids are stable, two `spec.json` files can be diffed into a "what changed" list; that gives parked item 4 (document history) cheaply.
3. **Not now:** an MCP server or live sync (needs a backend, out of scope in the Brief); revisit when the harness API of M3 or M5 exists.

Tests: the pack's file list and a golden `steps/` file; every requirement id used in `steps/` exists in `spec.json`; the `.feature` files parse; the zip unzips in e2e like the Word test. Optional dry eval in `eval/reqdoc`: give the pack to a model and ask extraction questions (which fields does step 3 collect; where does the flow go on rejection).

### After B: a data model (parked, not a prerequisite)

An ERD or data model is not derived from the diagram: form fields are process variables, not entities, and keys, relations and cardinality appear nowhere in it, so a generated ERD would be guesses. It needs analyst input (entities, which fields belong to them, relations), as a new editor like Forms and Decisions. Revisit after Phase B; what Phase A and B already give is the data dictionary and, per step, the variables it reads and writes.

### Follow-up: one home for graph topology (owner, 2026-11-07)

Four walkers now read the same graph (`computeWalk`, `traceScenario`, `derivePaths`, and the journey order). They differ in output (one run with data, video tokens, all paths, structure cover) and are not merged into one engine. What they share is topology: the sequence-flow test, gateway sets, start selection, subprocess depth, boundary host and branch choice. These are copied across `walkPath.ts`, `derive/paths.ts`, `derive/rules.ts`, `derive/graph.ts` and `derive/questions.ts`. Phase A starts `src/lib/graphTopology.ts` (stage 0) and builds the journey on it. Afterwards, one behaviour-preserving commit per older walker moves it onto the module, with its existing tests as the safety net. Known divergence to settle there: `indexGraph` treats only `kind === 'sequence'` as a sequence flow, the others also accept a missing kind.

### Order and size

A (large: new walker, three renderers, golden churn, shared topology module) ships alone. B1 and B3 are small; B2 is medium and depends on A. C depends on A and is medium; Phase B is not required for it, only makes it fuller. The owner picks the version bump and when to release.

### Decisions (owner, confirmed 2026-11-07)

Confirmed: (1) replace the layout, (2) step notes in the sidecar, (3) Phase A first and alone. The options as first written:

1. **Replace or switch the layout.** Recommended: replace the SRS catalogue by the journey, because no testers hold stored documents. Edits on sections that leave the template (`interfaces`, `functional`, `events`) stay in the record but are not shown; say so in KNOWN-ISSUES. The alternative is a layout switch per document, which costs a second template path.
2. **Where step notes live** (Phase B). Recommended: the sidecar record. The alternative, keeping them in the `.bpmn` as extension elements, travels with the file but risks engine XSD rejection (see the NOTES entry on embedded decisions).
3. **Scope before the alpha:** A only, A and B, or all three.

### Risks

- Reading order on loops, parallel splits, merging branches and several pools is the hard part; the fixtures above exist to catch it.
- Three renderers for one structure; a golden test per renderer, not only Markdown.
- A document of 50 steps becomes long; compact cards and the omit-empty rule are part of Phase A, not polish.
- More fields invite filling gaps with plausible guesses. Keep `[?]` and the number guard; AI output never applies on its own.

## Definition of done for this round

- Generate, import, edit, explain, restore and export work end to end, live and with the mock.
- D1–D5, R1–R7 and U1–U6 are resolved, each with a test named in KNOWN-ISSUES.
- Incremental and full paths pass the differential suite; diagnostics record every fallback with a code.
- Build, lint, selfchecks, Vitest and Playwright pass (CI runs build and lint; the rest runs in the release check or the manual Full tests workflow); the live corpus passes on DeepSeek and one image-capable provider (deferred to the M1 release gate, see Deferred release gates).
