# Future Development

Review snapshot: 2026-10-28 (the record of the first two rounds; the status below is current to v0.11.0, 2026-11-02). Based on a full local run, a deterministic mock session, a live DeepSeek session and a code review of the current `main` (`b1bdab4`). This file replaces the previous backlog. `KNOWN-ISSUES.md` remains the defect list; the execution plan for everything below lives in [docs/superpowers/plans/2026-10-28-future-development.md](docs/superpowers/plans/2026-10-28-future-development.md).

The longer-term agent / self-hosted / SaaS architecture, its layer contracts and per-component status live in [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md); the milestone plan (M0–M6, MVP = M1 closed alpha) is in [docs/MILESTONES.md](docs/MILESTONES.md).

**Status at the end of the first round (2026-10-28):** roadmap phases 1–10 are done on `feat/future-development` (see the Roadmap for commits). Final run: `bun run test` passes 16 selfcheck files and 180 Vitest tests in 28 files; Playwright lists 67 E2E tests. Everything that needs an API key is deferred to the M1 release gate (see Deferred release gates). The review below is kept as the record of what was found; the fixes and their evidence are in [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

**Trust strategy (delivered 2026-10-29):** the follow-on round on `feat/trust-precision` made the assistant honest, precise and checkable, in phases A–D: honest no-change outcomes and a state invariant with heal, round-trip property tests, typed container ops with a scope freeze and name locks, change highlighting, a per-model precision eval, clarifying questions, process templates and provider JSON mode. The plan is [docs/superpowers/plans/2026-10-28-trust-and-precision.md](docs/superpowers/plans/2026-10-28-trust-and-precision.md); the defects it fixed and the limits it leaves are in [KNOWN-ISSUES.md](KNOWN-ISSUES.md). Final run: `bun run test` passes 16 selfcheck files and 984 Vitest tests in 64 files; Playwright lists 85 E2E tests. Two items need a key and stay with the product owner: `bun run eval:live` for the precision scenarios and a JSON mode smoke test on DeepSeek (see Deferred release gates).

**Status now (v0.11.0, 2026-11-02):** after those two rounds the app gained the Camunda engine selector with placeholders (v0.5.0), a floating layout (v0.6.0), forms for every User Task with AI generation and a walkthrough (v0.7.0), selection and screen context for the assistant (v0.8.0, v0.8.1), Decisions (DMN) with a Business Rule Task link and chat edits (v0.9.0, v0.10.1), forms created and edited from the chat, also in batches (v0.10.0, v0.10.1), the progressive reveal of AI changes (v0.10.0) and the technical Properties panel with live engine checks (v0.11.0); [CHANGELOG.md](CHANGELOG.md) has the detail. `bun run test` passes 16 selfcheck files and 3201 Vitest tests in 300 files; Playwright lists 432 E2E tests in 68 spec files. The next steps are the M1 release gate and the parked lists below.

**Goal of the future-development round:** make the app robust and usable by a non-technical person who can describe a process in their own words but has never heard of BPMN.

## Guardrails

- No required server, account, database or API proxy, up to and including the alpha. Decided 2026-11-14: after the alpha gate an optional cloud layer may be added in the order of [Cloud phase](#cloud-phase-after-the-alpha-gate). The app keeps working with no account, and an API key is never sent to our server.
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
   - Storage moved to IndexedDB in release N (see CHANGELOG), with the localStorage copy kept for one release.
   - A small diagram is ≈25 KB. Move to IndexedDB only when quota warnings appear in diagnostics.
5. **Image input** — photo, whiteboard or screenshot → RichGraph for vision-capable models. The control is disabled for models without image input (`modelCatalog.ts`; DeepSeek Flash counts as capable by owner decision, no live image run yet). Done: `9bb0ac5` and `c75cd3a`.
6. **Live evaluation corpus** — a manual, key-gated suite of real prompts with semantic and layout invariants. Never runs in CI. Done: `29251d7`. Run live once, on DeepSeek only (corpus 6/6 and precision 10/10 on 2026-11-04, files in `eval/results/`; the earlier 4/6 is in `CHANGELOG.md`); other providers pending, see Deferred release gates.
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
8. **Collaboration without a backend.** Stays parked. Sharing and several devices move to the [Cloud phase](#cloud-phase-after-the-alpha-gate); live co-editing is not part of it.
9. **Bundle trimming.** The 1.5 MB canvas chunk is lazy; further splitting has little user-visible gain.
10. **Cost estimation in money.** Provider prices change often. The app shows a session estimate only for models with a price verified on the provider's page (`src/lib/modelPricing.ts`, last checked 2026-10-29 and 2026-10-30), says when a model has none, and treats DeepSeek as an upper estimate (KNOWN-ISSUES #19). Keep the table small and dated; do not add unverified prices.

## Not doing (with reason)

- **Merging the intent classifier into the ops call** — it saves one call only for question-shaped prompts.
- **IndexedDB now** — localStorage covers the multi-diagram phase. Superseded: shipped as the default storage, see CHANGELOG.
- **Mobile/touch pass** — no mobile user identified; the bpmn-js palette and properties panel are desktop-first.
- **Guided tour** — the empty state (I9), the privacy gate and Explore sample cover the first run.

## Cloud phase (after the alpha gate)

Postponed (2026-12-26): the local version ([local/README.md](local/README.md)) comes first.

Decided with the owner on 2026-11-14 (see `NOTES.md` Memory). Goal: wider features, namely sharing and using the app on several devices. The closed alpha (M1) opens after slice 1, so the alpha build already has the login.

Architecture, API, data model and decisions: [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md).

**Order (locked):**
0. Pre-cloud items: `NOTES.md` Open "Alpha gate". Items that need the final build (evals, smokes, tester kit, feedback link, exit numbers) are closed right before the alpha, after slice 1.
1. **Data service.** Login required. Save a diagram and open it on another device; a read-only share link (replaces P7 "without a server" when a login exists). Sync payload = the existing workspace backup JSON (it never holds settings or the API key); one version number per diagram, last write wins, no CRDT. The app still works without an account on local storage.
2. **Managed AI mode.** A separate slice, so cost and abuse risk do not delay slice 1. DeepSeek is the default model, free with a quota. Login is required (decided): quota per account, a global budget with a kill switch, no prompt text in logs. It replaces the Turnstile-only Worker sketched in `docs/MILESTONES.md` M2. The privacy dialog must say that prompts and diagram content pass through our server to DeepSeek.
3. **Later:** a model on the user's machine through `router` (Ollama, LM Studio; needs CORS on their side); bpmn-slm in the browser once it is ready; a client-side encrypted copy of the API key for several devices only if testers ask for it.

**Bring your own key stays.** The browser calls the provider directly (CSP `connect-src 'self' https:`, `public/_headers`). A subscription login (Claude Free/Pro/Max) is not an option: Anthropic bars those OAuth tokens from third-party products; OpenAI's position is unchecked.

**Stack (assumed, from `latih-seleksi`):** Go API + PostgreSQL, OIDC login with JWT checked by JWKS, Vite SPA on Cloudflare Pages, Cloud Run + Neon. Layout, requirements document, video and walkers stay in the client; do not port them to Go. Free-tier limits are unverified (Cloud Run needs a Google billing account).

**Costs to plan for:** privacy text and tester kit rewrite; migrations, backups and abuse handling; tests that need Postgres or a fixture; KNOWN-ISSUES #1 (key in `localStorage`) and #4 (one browser) change meaning.

## Parked without backend

Still parked after slice 1 and 2; they are not part of the Cloud phase:
- Server-scoped API keys, revocation, teams, audit log and shared projects (teams, not single shares).
- Central template/process library.
- Analytics. (The server-side AI proxy moved to Cloud phase slice 2.)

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

## Priority: working with AI (highest, before every candidate below)

Decided 2026-11-10 by the owner: the product is agentic, so the chat must reliably tell "change the diagram" from "answer, review, analyse or advise". This comes before every candidate in the sections below.

- Found 2026-11-10: advice, review and analysis requests without a question word ("kasih saran perbaikan", "review diagram ini", "analisa bottleneck", "rangkum proses ini", "suggest improvements") skip the intent classifier and go to the edit path; "apakah" is not read as a question; a failed classifier edits; the edit call cannot say "this is not a change"; general BPMN questions without "?" on an empty canvas may be drawn; no test covers any of it.
- Fix, in order: (1) the question shape covers advice, review and analysis words, and the classifier decides; (2) a failed classifier answers; (3) the edit call may reply `{"talk": true}`; (4) empty-canvas "what is" questions; (5) a routing test table and a live intent eval; (6) answers end with up to three suggestions the user applies with one click (the base for P6 "Fix with AI" and the F3 accept action).
- Rule: a wrong "talk" costs one retry; a wrong "modify" changes the diagram. When unsure, answer.
- Every new chat capability in the candidates below adds its prompts to the intent eval of step (5).

## Agentic design (candidates)

Proposed 2026-11-10 from a market and research scan of "agentic BPMN". Status: candidates only. Nothing here is planned or built, and nothing here is part of the alpha scope.

### How to read this section (for agents and models)

- Each candidate below has the same fields: Goal, Build, Starting points, Depends on, Done when, Do not, Model fit. "Model fit" uses the levels and rules of "Model fit (all candidates)" at the end of the candidate sections.
- "Starting points" are files that exist today. They show where similar code lives. Open them before you write code; if one has moved, search for the named function or type.
- Before you build any candidate, run the `plan-task` skill and wait for the owner's OK. F1 changes the RichGraph shape, so it always needs a plan.
- Build one candidate per task. Respect the "Depends on" field: do not start a candidate before the ones it depends on exist.
- The Guardrails at the top of this file apply to every candidate: no server, the model never owns coordinates, every fallback is logged.

### Words used in this section

- **AI step**: a task in the diagram that an AI agent performs, not a person or a plain system.
- **Autonomy level**: how much an AI step may do on its own. Exactly three values: `suggests` (a person decides), `acts-after-approval` (a person approves first), `acts-alone` (no person in the loop).
- **Tool**: an action an AI step is allowed to take, such as "look up the employee" or "send an email".
- **Escalation**: handing the case to a person when the AI is unsure or a rule says stop.
- **Irreversible action**: a step whose effect cannot be undone by the process, such as a payment, a sent email or a deleted record.
- **Ad-hoc sub-process**: a BPMN sub-process whose inner tasks have no fixed order. Camunda 8.8+ uses it as the agent's toolbox: each inner task is one tool.

### Why this matters

- "Agentic BPMN" means using BPMN to set the limits of AI agents inside a process: where an agent may act, which tools it may use, and when a person must approve.
- Products that *run* agents already exist: Camunda 8.8+ (AI Agent connector on an ad-hoc sub-process), UiPath Maestro, SAP Signavio with Joule.
- The step before the build is not served well: a business person deciding which steps an AI may take, with what authority and which human checks. This app works at that step. It also serves the Brief's goal: a lay stakeholder reads the flow and spots what does not match ("here the AI decides alone").
- Camunda's own BPMN Copilot (8.9 docs) is SaaS only, does not support pools, lanes or collaborations, overwrites the diagram when it generates, and does not officially support editing diagrams it did not create. This app already supports all four. Camunda's `/new-agent` agent generator is a command-line skill for developers, not for business users.

### Owner direction (2026-11-10)

- Feature quality comes first: make each candidate complete and polished before collecting user feedback on it. Demand is not validated yet, and that is the owner's choice.
- "Polished" means: it works in English and Indonesian, it has a mock-LLM path so it can be shown without a key, it shows up in the video walkthrough and the requirements document where it applies, and it has the tests named in "Done when".

### F1. AI agent as an actor

- **Goal:** a reader sees at a glance which steps an AI performs and how much it may do alone.
- **Build:**
  1. Add an optional performer kind to a task: `person`, `system` or `ai`.
  2. Add an optional autonomy level for `ai` tasks: `suggests`, `acts-after-approval` or `acts-alone` (see "Words used").
  3. Show a small robot marker on AI tasks on the canvas, and the autonomy level in the reply text and the Properties panel.
  4. The chat can set both values ("let the AI pre-check the documents, HR approves").
  5. Save both values in the `.bpmn` file under the app's own `studio:` extension namespace, so the file stays valid BPMN. Also write one plain sentence into the task's `documentation` (for example "Performed by an AI agent; acts after approval.") so tools that drop unknown attributes still keep the meaning.
- **Starting points:** `src/lib/richGraphSchema.ts` (the `ElementAttributes` object holds per-task fields such as `assignee` and `system`); `src/lib/dmn/dmnEmbed.ts` (an existing use of the `studio:` namespace); `src/lib/bpmnDecorate.ts` (canvas decoration).
- **Depends on:** nothing.
- **Done when:** a test fixture (the leave-request template plus an "AI pre-checks the documents" step) survives export and import with both values intact, and a chat request sets them.
- **Do not:** change the BPMN task type (an AI task stays a normal task or service task); invent a new BPMN element; let the model write the `studio:` XML directly.
- **Model fit:** C1. The chat sets the performer kind and autonomy level through the normal edit path; code writes the `studio:` XML. Flash in edit mode is enough. Add one English and one Indonesian eval case that set both values.

### F2. Agent checks

- **Goal:** warn about unsafe AI placement while the diagram is being designed.
- **Build:** a list of deterministic checks (plain code, no model call), shown next to Engine checks with the same Show button. Each check produces one warning:
  1. An AI step is followed by an irreversible action with no person reviewing in between.
  2. An AI step has no escalation or exception path (no boundary event, no "unsure" branch).
  3. An ad-hoc sub-process contains no task (an agent with no tools).
  4. A tool task inside an ad-hoc sub-process has an empty `documentation` field. (Camunda uses this field as the tool description the AI reads.)
  5. A person approves an AI result but the approval task has no form and no input data to judge from.
- **Starting points:** `src/lib/engineLint/engineLint.ts` (the `EngineIssue` shape and the "never blocks anything" rule); `src/features/bpmn/EngineIssues.tsx` (the list UI). Agent checks must also run when the engine is None, so put them in their own module (for example `src/lib/agentChecks/`), not inside the Camunda rule set.
- **Depends on:** F1 (checks 1, 2 and 5 need the performer kind). Checks 3 and 4 can ship without F1.
- **Done when:** one small `.bpmn` fixture per check exists, and a test shows each fixture produces exactly its expected warning and the clean fixture produces none.
- **Do not:** block export or save; call a model; mark anything as a legal or compliance failure.
- **Model fit:** C0. No model call.

### F3. "Where could AI help?"

- **Goal:** help a business person decide which steps to automate, before anyone builds anything.
- **Build:** a read-only question the user can ask in chat. The answer rates every task with one of three labels and a one-line reason:
  - `rule-based`: fixed rules decide; better as a decision table (DMN).
  - `ai-candidate`: needs judgment on unstructured input such as documents or free text.
  - `keep-human`: needs accountability or a signature; stays with a person.
  Each label also gets a risk note. The ratings show as an overlay on the canvas. The user accepts or rejects each suggestion. An accepted `ai-candidate` sets F1's performer kind to `ai`.
- **Starting points:** `src/lib/routing/routeRequest.ts` (how a question is told apart from an edit); `src/features/chat/submit/runModel.ts` (where a read-only question is answered).
- **Depends on:** F1 for the accept action. The read-only answer alone needs nothing.
- **Done when:** live eval cases on two templates exist with the expected label per task, and the overlay can be cleared.
- **Do not:** change the diagram without the user accepting; present the ratings as facts.
- **Model fit:** C2. Use MF1 (analysis profile), MF2 (digest in, labels out) and MF3 (batches). Code adds hints per step to the digest: has a form, has free-text or file fields, linked decision, lane, irreversible verb. The model returns only `{id, label, reason, risk}` per step. MF6 eval cases come before the overlay UI.

### F4. Agent card

- **Goal:** write down an AI step's authority, which today exists only in people's heads.
- **Build:** a tab for each AI step, placed like the Form tab. Fields:
  - Goal (one sentence).
  - Inputs and outputs (data names).
  - Allowed tools (a list).
  - Rules, each of exactly one kind: `handle` (the AI does it), `escalate` (stop and hand over to a person), `never` (the AI must not do it).
  - Escalation triggers (when to hand over).
  The chat can create and edit the card, using the same draft-then-Apply flow as forms.
- **Starting points:** `src/features/forms/FormTab.tsx` and `src/features/forms/FormWorkspace.tsx` (tab and workspace pattern).
- **Depends on:** F1.
- **Done when:** a schema test covers the card, and one chat-edit eval case passes.
- **Do not:** generate runtime prompts here (that is F8); require every field.
- **Model fit:** C1, one call per AI step. Code fills every field it can derive (tools from connected service tasks, inputs from form fields, escalation from the gateway after the step); the model drafts only the purpose and instruction text. Edit mode.

### F5. Oversight plan in the requirements document

- **Goal:** give a risk or compliance reviewer a readable summary of where people stay in control.
- **Build:** a new section in the requirements document: one table row per AI step with these columns: step, autonomy level, who reviews, how to override or stop, what is recorded. The framing follows the human-oversight ideas of EU AI Act Article 14.
- **Starting points:** `src/lib/reqdoc/build.ts`, `src/lib/reqdoc/compose.ts`, `src/lib/reqdoc/templates/`.
- **Depends on:** F4 (the card supplies the reviewer and the rules).
- **Done when:** a golden Markdown snapshot exists for a diagram with two AI steps.
- **Do not:** claim the document makes anyone compliant with any law.
- **Model fit:** C0 for the oversight table (derived from F1 and F4). The optional narrative uses the existing Write with AI path (C1).

### F6. AI scenes in the video walkthrough

- **Goal:** the strongest demo for a stakeholder: they watch where the AI works and where a person steps in.
- **Build:** AI steps get their own marker and caption (for example "AI checks the documents, HR approves"). Add one what-if scenario: "AI is unsure → escalate to a person".
- **Starting points:** `src/lib/video/storyboard.ts`, `src/lib/video/scenarios.ts`, `src/lib/video/notation.ts`. Text goes through the `tr` argument (see the video convention in NOTES.md).
- **Depends on:** F1; the escalation scenario also needs F4.
- **Done when:** a storyboard test on the F1 fixture shows the marker and the caption.
- **Do not:** add new render dependencies.
- **Model fit:** C0. Narration keeps the existing video narration path (`src/lib/video/narration.ts`, C1, unchanged).

### F7. Camunda 8.8+ AI Agent export

- **Goal:** technical users get a deployable agent skeleton, also in diagrams with pools and in imported diagrams.
- **Build:** when the engine is Camunda 8.8 or later, export an AI step that has tools as:
  - an ad-hoc sub-process with the AI Agent Sub-process connector template;
  - one inner task per tool, where the task id is the tool name and the task `documentation` is the tool description;
  - tool inputs as FEEL `fromAi(toolCall.<name>, "<description>")` expressions;
  - each escalation rule as a user task tool inside the sub-process.
- **Starting points:** `src/lib/enginePlaceholders.ts`, `src/lib/engineTarget.ts`, `scripts/smoke/README.md` (Docker smoke on 8.8.5). Camunda docs: "Add tools to an AI agent".
- **Depends on:** F1, F4, and the item "Element templates and connectors" (Parked after the technical Properties panel round, item 5). Move that item up when F7 is chosen.
- **Done when:** the exported file deploys and starts on Camunda 8.8.5 in the Docker smoke.
- **Do not:** store or ask for LLM provider keys for Camunda; target Camunda 7 (it has no AI Agent connector).
- **Model fit:** C0. A missing tool description is an engine check, not something the model writes silently; an optional "Draft description" button is C1.

### F8. Agent handoff pack

- **Goal:** a developer or coding agent builds and tests the AI step without asking the analyst again.
- **Build:** extend the spec pack (Phase C of "Requirements document round 2" above). For each AI step, add:
  - a draft `SKILL.md` or system prompt written from the agent card;
  - a JSON schema of its tools;
  - its rules as a guardrail list (handle / escalate / never);
  - test scenarios taken from the video scenario walker: the main path, each what-if and each exception.
  Reusing the walker's paths as test scenarios is the part no other tool offers.
- **Starting points:** `src/lib/reqdoc/specPack.ts`, `src/lib/video/trace.ts` (`pickBranch`), `src/lib/video/scenarios.ts`.
- **Depends on:** F4.
- **Done when:** a spec pack snapshot exists for the F1 fixture.
- **Do not:** call a model to write the test scenarios; they come from the walker.
- **Model fit:** C0 for packaging, tool schemas and test scenarios. The draft `SKILL.md` is C1 per AI step, and its input is the F4 card, not the diagram.

### F9. Organisation rules

- **Goal:** one policy applies to every process, for example "an AI never approves a payment above X".
- **Build:** rules stored once (in the Brain's long-term memory, see Phase C of docs/AGENT-ARCHITECTURE.md) and checked by F2 on every diagram.
- **Starting points:** docs/AGENT-ARCHITECTURE.md (Phase C, Brain); `src/lib/agentChecks/` from F2.
- **Depends on:** F2 and milestone M4.
- **Done when:** a rule-check test over two diagrams passes.
- **Do not:** build this before M4.
- **Model fit:** C0 in version one: only structured rules (who, action, condition, for example `ai` + `approve payment` + `amount > X`), checked by code. Free-text rules would be C2 and are out of version one.

### T. Agentic templates

- **Goal:** show the pattern without an API key.
- **Build:** one or two process templates, for example "AI document check with HR escalation".
- **Starting points:** `src/features/chat/templates/index.ts`.
- **Depends on:** F1, so the template can carry the AI marker.
- **Done when:** the template opens without a key and passes the existing template tests.
- **Do not:** add more than two before the M2 template gallery decision.
- **Model fit:** C0 at runtime. Authoring may use a cheap bulk model offline; the template tests are the check.

### Order

F1, F2, T → F3 → F4, F6 → F5, F8 → F7 (after element templates) → F9.

### Not adopted, with reason

- **Notations from research papers** (an "AgenticLane" with trust scores, voting or debate gateways, letter codes inside shapes): they are not standard BPMN, no engine runs them, and they confuse lay readers. Only the idea of a human review loop is kept, as a template.
- **Running agents, process mining, an MCP runtime:** they need a server, which the Guardrails forbid. Engines run agents; this app designs them.
- **Several agents in one diagram** before single AI steps work well: see rabbit hole 1 in docs/AGENT-ARCHITECTURE.md.

### Risks

- Demand is not validated yet; the owner chose to build polished features first (see Owner direction).
- Most sources are vendor material. Describe F2 and F5 as clarity of authority and oversight, never as regulatory compliance.
- Other tools (for example Signavio) may drop custom extension attributes. F1 writes the `documentation` sentence as a fallback and needs a round-trip test.

### Sources

[Camunda AI agents](https://docs.camunda.io/docs/components/agentic-orchestration/ai-agents/), [Add tools to an AI agent](https://docs.camunda.io/docs/components/agentic-orchestration/add-tool-to-ai-agent/), [BPMN Copilot](https://docs.camunda.io/docs/components/early-access/alpha/bpmn-copilot/), [Build with AI](https://docs.camunda.io/docs/guides/build-with-ai/overview/), [UiPath Maestro](https://docs.uipath.com/maestro/automation-cloud/latest/user-guide/value-proposition), [Joule with SAP Signavio](https://news.sap.com/2026/02/process-conversation-joule-sap-signavio-solutions-generally-available/), [Agentic BPM manifesto](https://www.inf.unibz.it/~calvanese/papers-html/IS-2026.html), [A-BPMS (arXiv 2601.18833)](https://arxiv.org/abs/2601.18833v1), [Process constitutions (arXiv 2610.05942)](https://papers.cool/arxiv/2610.05942), [Human-agentic BPMN extension (arXiv 2412.05958)](https://arxiv.org/html/2412.05958v3), [BPMN4CAI (arXiv 2608.27149)](https://arxiv.org/pdf/2608.27149), [PwC on agentic BPM](https://www.pwc.in/blogs/how-agentic-ai-is-reinventing-business-process-management-for-emerging-enterprises.html), [EU AI Act Article 14](https://www.artificialintelligenceact.eu/article/14/), [SOP to agent skills](https://www.trupeer.ai/blog/sop-to-ai-agent-skills).

## Process improvement and sharing (candidates)

Proposed 2026-11-10. Status: candidates only. Nothing here is planned or built, and nothing here is part of the alpha scope. Owner direction: polish features first; demand is not validated yet (same as "Agentic design (candidates)" above).

### How to read this section (for agents and models)

- The rules of "How to read this section" in "Agentic design (candidates)" apply here too: fixed fields per candidate, open the starting points first, run `plan-task` and wait for the owner's OK, one candidate per task, respect "Depends on", follow the Guardrails.
- "Polished" has the same meaning as in "Owner direction (2026-11-10)" above: English and Indonesian, a mock-LLM path, video and requirements document where it applies, and the tests named in "Done when".
- Every candidate here works without a server.

### Words used in this section

- **Lead time**: the total time one case takes from start event to end event.
- **Cost per case**: the sum of the cost of every step one case passes through.
- **Volume**: how many cases start per month.
- **Bottleneck**: the step that limits throughput, usually the one where cases wait longest.
- **As-is / to-be**: the process as it runs today, and the improved process being proposed.
- **RACI**: for each step, who is Responsible (does it), Accountable (owns the result), Consulted (asked before) and Informed (told after).
- **SOP**: standard operating procedure, a step-by-step instruction for the people who do the work.

### P1. Time and cost simulation

- **Goal:** turn a diagram into a business case: how long a case takes, what it costs, and where it gets stuck.
- **Build:**
  1. Per task, optional inputs: work time, wait time, cost per execution. Per process: volume per month. Per gateway branch: share of cases in percent (default: equal split; the yes-labelled branch rule in `pickBranch` is not used here).
  2. A deterministic calculation (no model call, no random numbers) of expected lead time, cost per case and monthly cost, weighted by the branch shares.
  3. A heatmap overlay on the canvas: the step with the largest share of lead time is red. A small results panel lists the top three bottlenecks.
  4. What-if questions in chat ("what if the manager approval is removed?"): the model proposes the change, the app recalculates on a copy and shows before and after numbers; nothing is applied until the user accepts.
- **Starting points:** `src/lib/richGraphSchema.ts` (`ElementAttributes.duration` exists today as free text); `src/lib/graphTopology.ts` (shared graph walking); `src/lib/video/trace.ts` and `src/lib/video/scenarios.ts` (how paths through gateways are enumerated).
- **Depends on:** nothing.
- **Done when:** unit tests cover a linear process, an exclusive split with shares, a parallel split (lead time is the longest branch, cost is the sum) and a loop with a fixed repeat count; the heatmap clears; a what-if eval case passes.
- **Do not:** use random (Monte Carlo) simulation in the first version; model resource queues or calendars; present the numbers as measured data (they are estimates from the user's inputs, and the panel says so).
- **Model fit:** C0 for the calculation. What-if questions are C1 through the normal edit path on a copy.

### P2. As-is vs to-be

- **Goal:** show what an improvement changes, which is the core job of a process analyst.
- **Build:**
  1. Mark a diagram version as "as-is" and fork a "to-be" copy from it.
  2. A compare view: steps added (green), removed (red), changed or moved to another lane (amber), on one canvas or side by side.
  3. A summary list in plain words ("Approval by the manager is removed; HR now checks documents").
  4. If P1 data exists in both versions, show the difference in lead time and cost per case.
  5. The comparison can be exported into the requirements document as a "Changes" section.
- **Starting points:** `src/lib/graphDiff.ts` (`diffGraphs`); `src/lib/graphSnapshotStorage.ts` (stored versions); `src/lib/workspace.ts` (several diagrams per browser).
- **Depends on:** nothing. The numbers part depends on P1.
- **Done when:** a diff test on two template variants lists every added, removed and moved step correctly, and the compare view opens and closes without changing either diagram.
- **Do not:** merge the two versions automatically; build a full version history UI (only the two marked versions).
- **Model fit:** C0. The plain-words summary comes from fixed sentence templates per diff kind; no model in version one.

### P3. Meeting notes to diagram

- **Goal:** start from the place processes are actually described: a meeting.
- **Build:**
  1. Paste or upload a meeting transcript or notes (`.txt`, `.md`, `.vtt`, `.srt`). Version one is text only.
  2. The model drafts the diagram and, separately, a list of open questions ("Who approves when the manager is absent?"). The open questions appear in chat as buttons the user can answer or skip.
  3. Long input is cut at a stated limit with a visible message; never silently truncated.
  4. Audio upload is a later step, only for providers that offer transcription, and only after the text version works.
- **Starting points:** `src/features/chat/components/Composer.tsx` (attach control); `src/features/chat/submit/applyImage.ts` (how an attachment becomes a diagram); `src/lib/reqdoc/derive/questions.ts` (open questions in the document).
- **Depends on:** nothing.
- **Done when:** a live eval case with one Indonesian and one English transcript passes, and the open questions also land in the requirements document's open questions.
- **Do not:** store the transcript beyond the session unless the user saves it; send audio anywhere in version one.
- **Model fit:** C2, the riskiest candidate for a cheap model. Use MF4 (chunk, extract per chunk with the analysis profile, merge and deduplicate in code), then one C1 draft through the normal generate path from the merged step list. Open questions come from the extraction step. Run MF6 evals on two transcripts before building the UI.

### P4. RACI matrix

- **Goal:** give managers and HR a table they already know, built from the diagram.
- **Build:**
  1. Derive a first RACI per task: the lane of the task is Responsible; the rest is empty.
  2. The user fills Accountable, Consulted and Informed in a table, or asks the chat ("HR is always informed").
  3. Warnings: a task with no Accountable, or with more than one Accountable.
  4. The matrix appears in the requirements document and exports as CSV.
- **Starting points:** `src/lib/reqdoc/tables.ts`, `src/lib/reqdoc/build.ts`; `src/lib/reqdoc/reqdocRecord.ts` (where per-step notes are stored today).
- **Depends on:** nothing.
- **Done when:** a derive test on a three-lane template and a golden Markdown snapshot exist.
- **Do not:** add fields to `DocItem` (see the 2026-11-10 convention in NOTES.md: it changes section hashes).
- **Model fit:** C0 for the derived matrix. Chat fills ("HR is always informed") are C1.

### P5. SOP per role

- **Goal:** a document for the people who do the work, not only for developers.
- **Build:** export "what do I do" for one chosen lane or role: the steps in order, the form to fill at each step, the decisions that affect the role, when to escalate and to whom. Same export formats as the requirements document (PDF via print, Word, Markdown), English and Indonesian.
- **Starting points:** `src/lib/reqdoc/templates/` (template pattern, `text.en.ts` / `text.id.ts`); `src/lib/reqdoc/render/docx.ts`, `src/lib/reqdoc/render/markdown.ts`; the journey reading order of the SRS (Requirements document round 2, Phase A).
- **Depends on:** nothing. Uses P4's RACI when it exists.
- **Done when:** a golden Markdown snapshot exists for one role of the leave-request template in both languages.
- **Do not:** include steps of other roles except as one-line hand-over notes ("then HR checks the documents").
- **Model fit:** C0 in version one (built from the diagram, forms and decisions). Optional wording polish is C1 per role through the Write with AI pattern.

### P6. Process quality score

- **Goal:** a lay user knows whether the diagram is good and how to make it better.
- **Build:**
  1. A deterministic score from 0 to 100 (no model call) based on known modeling guidelines (for example the Seven Process Modeling Guidelines, 7PMG): number of elements, unnamed or unclear labels (not verb + object), unlabeled gateway branches, more than one start or end without reason, dead ends, very long paths.
  2. Each lost point has a plain-language reason and a Show button, like Engine checks.
  3. A "Fix with AI" button per finding sends a prepared chat request; the user still accepts the change.
- **Starting points:** `src/lib/semanticValidate/` (structural rules); `src/lib/layoutQuality/` (readability metrics); `src/features/bpmn/EngineIssues.tsx` (list with Show).
- **Depends on:** nothing.
- **Done when:** one fixture per rule shows the expected deduction, and all six built-in templates score at least 80 (or the template is fixed).
- **Do not:** block export; score layout coordinates the model does not own.
- **Model fit:** C0 for the score. "Fix with AI" is C1 through the normal edit path, one finding per request.

### P7. Read-only share link without a server

- **Goal:** a stakeholder opens a link and sees the diagram, without an account or a file.
- **Build:**
  1. Compress the diagram (and optionally its forms and decisions) into the URL fragment (`#...`), which the browser never sends to the host.
  2. Opening the link shows a read-only view with the walkthrough; "Open a copy" imports it into the visitor's own workspace.
  3. Above a stated size, say the link is too long and offer the `.bpmn` file instead.
  4. A clear notice that anyone with the link can read the content.
- **Starting points:** `fflate` (already a dependency, in `package.json`); `src/lib/workspace.ts` (import path for a workspace); `src/lib/bpmnImport.ts`.
- **Depends on:** nothing.
- **Done when:** an e2e test opens a generated link in a fresh context and sees the same diagram; a test proves the size limit message; the CSP still passes the keyless smoke.
- **Do not:** add a server, a short-link service or analytics; put API keys or settings in the link.
- **Model fit:** C0. No model call.

### Order

P6, P4 (small, deterministic) → P1 → P2 → P5 → P7 → P3. The owner may reorder; P1 and P2 are the strongest showcase pair.

### Risks

- P1 numbers look precise but are only as good as the user's estimates; the panel must say so.
- P3 transcripts can hold personal data; the privacy notice must cover it, and nothing is stored by default.
- P7 links can be forwarded without control; the notice is not optional.

## More product candidates

Proposed 2026-11-10. Status: candidates only. Nothing here is planned or built, and nothing here is part of the alpha scope. The reading rules, the meaning of "polished" and the owner direction from "Agentic design (candidates)" apply here too.

### Words used in this section

- **Process map**: one top-level diagram whose boxes each stand for a whole process with its own detailed diagram.
- **Call activity**: the BPMN element that calls another process. Here it is the link from a box on the process map to its detailed diagram.
- **Sign-off**: a stakeholder's recorded "I agree with this version".

### N1. Interview mode

- **Goal:** a lay user who does not know what to type still ends with a diagram.
- **Build:**
  1. An "Interview me" choice on the empty start screen and in chat.
  2. The model asks one question at a time, in a fixed order: who starts the process, what happens first, what happens next, who decides, what happens when the answer is no, how it ends. Each question offers two to four suggested answers as buttons plus free text.
  3. After each answer the diagram grows by that part, using the normal incremental apply path, so the user sees progress.
  4. The user can stop at any time ("that is enough") and keep what exists. A question cap (for example 12) ends the interview with a summary.
- **Starting points:** `src/features/chat/submit/runModel.ts` and `src/features/chat/submit/routeOfOutcome.ts` (existing clarifying questions with buttons); `src/features/chat/conversationContext.ts`; the 2026-11-10 decision on vague prompts in NOTES.md (`isConcreteRequest`).
- **Depends on:** nothing.
- **Done when:** a mock-LLM e2e test runs a full interview to a finished diagram, and a live eval case in Indonesian ends with a valid diagram within the question cap.
- **Do not:** ask more than one question per turn; redraw the whole diagram after each answer.
- **Model fit:** C1. Code owns the question order and picks the next missing slot; the model only phrases the question with two to four suggestions and turns the answer into an incremental edit. Context per turn: the MF2 digest of the diagram so far plus the last answer, not the whole history. Edit mode.

### N2. Company process map

- **Goal:** move from "one diagram" to a catalogue of an organisation's processes.
- **Build:**
  1. A process map diagram whose boxes are call activities, each linked to one diagram in the same workspace.
  2. Double-click or "Open" on a box opens the linked diagram; a breadcrumb leads back.
  3. The chat can create the map from the existing diagrams ("make a map of all our HR processes") and can create an empty linked diagram for a new box.
  4. Export: the map plus every linked diagram as one zip of `.bpmn` files with working `calledElement` references.
- **Starting points:** `src/lib/workspace.ts` (several diagrams per browser); `src/lib/bpmnImport/nodes.ts` and `src/lib/engineLint/c7Rules.ts` (call activity handling); `src/features/forms/exportFormsZip.ts` (zip export pattern).
- **Depends on:** nothing.
- **Done when:** a test exports a map with three linked diagrams and re-imports it with all links intact; the video walkthrough still treats a call activity as one step (known limit, stated in the UI).
- **Do not:** merge the linked diagrams into one file; follow call activities into other diagrams during simulation (P1) in the first version.
- **Model fit:** C2 only for "make a map from our diagrams": one MF2 digest per diagram (name, lanes, start, end, at most 8 key steps), at most 40 diagrams per call, analysis profile, the model only groups and names. Creating links and boxes is C0.

### N3. Stakeholder review mode

- **Goal:** close the approval loop with stakeholders without a server.
- **Build:**
  1. The share link (P7) gains a "Review" variant: the visitor can pin comments to shapes and press "Agree" or "Request changes".
  2. The visitor's review is sent back as a small file or a reply link (comments compressed into the URL fragment, like P7).
  3. The author imports the review: comments appear on the shapes, and the chat can act on them ("apply the comments from Budi").
  4. A sign-off record (name typed by the reviewer, date, diagram version) is added to the requirements document.
- **Starting points:** P7's link format; `src/lib/reqdoc/reqdocRecord.ts` (per-step notes); `src/lib/graphDiff.ts` (to warn when a review was made on an older version).
- **Depends on:** P7.
- **Done when:** an e2e test round-trips a review (author link → reviewer comments → author import) and shows the comments on the right shapes; a review of an older version shows a warning.
- **Do not:** claim the typed name is a verified identity or a legal signature; add accounts or a server.
- **Model fit:** C1, at most 10 comments per request through the normal edit path. Matching a comment to its shape is C0 by element id.

### N4. Indonesian process templates

- **Goal:** the app feels made for Indonesian organisations.
- **Build:** four templates in Indonesian and English, using local terms: procurement of goods and services (pengadaan barang/jasa), a permit or licence request (perizinan), an employee health-insurance claim (klaim BPJS karyawan), and an expense reimbursement (reimburse). Each comes with forms for its user tasks and one decision table where it fits.
- **Starting points:** `src/features/chat/templates/` (`index.ts` and the JSON template files such as `leave-request.json`); `src/features/chat/templates/templates.test.ts`.
- **Depends on:** nothing.
- **Done when:** each template opens without a key, passes the existing template tests, and scores at least 80 on P6 once P6 exists.
- **Do not:** name real companies, clients or government bodies' internal systems; state legal requirements as facts (the templates are examples, and say so).
- **Model fit:** C0 at runtime. Authoring as in T.

### Order

N1 → N4 → N2 → N3 (after P7). The owner may reorder; N1 serves the Brief's goal most directly.

## Model fit (all candidates)

Decided 2026-11-10. Applies to every candidate in "Agentic design", "Process improvement and sharing" and "More product candidates". The reference model is the default `deepseek-flash` (`src/lib/providers/deepseek.ts`). Its context window is large (about 1M tokens per third-party sources; check api-docs.deepseek.com), so context size is not the limit. The limit is reasoning quality over long or many-step input, and the output cap of 8,192 tokens the app sets (R2 above).

### Levels (C = model call level; not the architecture layers L1-L4)

- **C0, no model:** code computes the result. The model is irrelevant.
- **C1, small call:** one short structured call like today's chat edits. Flash in edit mode (no thinking), default output cap.
- **C2, analysis:** judgment over many steps or long input. Flash with the analysis profile (MF1), a code-built digest (MF2), batches (MF3 or MF4), and eval cases (MF6) before any UI.

| Level | Candidates |
|---|---|
| C0 | F2, F5 (table), F6, F7, F8 (pack), F9 (v1), T, P1 (calc), P2, P4, P5 (v1), P6, P7, N4 |
| C1 | F1, F4, F8 (`SKILL.md`), N1, N3, every "Fix with AI", "Write with AI" and what-if |
| C2 | F3, P3, N2 (map from diagrams) |

### Model adjustments (build each one with the first candidate that needs it, not before)

- **MF1. Call profile.** Add a per-call option `profile: 'edit' | 'analysis'` (default `edit`) that flows from the caller to the transport. `analysis` turns on the provider's reasoning option (DeepSeek: thinking with a reasoning effort; check the exact parameter names in api-docs.deepseek.com when building); a provider without one ignores it. Starting points: `src/lib/providers/types.ts` (`ProviderAdapter`), `src/lib/llmTransport.ts`. First needed by F3.
- **MF2. Digest in, labels out.** An C2 call never receives BPMN XML or the full RichGraph. Code builds a text digest per step (id, name, type, lane, incoming and outgoing, form fields, linked decision, plus candidate-specific hints). The reply is ids with short labels, validated with Zod; an unknown id is dropped and logged. Reuse `src/lib/extDigest.ts`, `src/lib/reqdoc/digest.ts` and `src/lib/reqdoc/derive/graph.text.ts` before writing a new digest.
- **MF3. Batches.** At most 10 steps per call and at most 4 calls in flight. Every call starts with the same fixed prompt prefix, so the provider's prefix cache can apply (DeepSeek caches repeated prefixes; check that it is automatic). Code merges the results. A failed batch is retried once, then its steps show "not rated" instead of a guess. Before an C2 run over more than 20 steps, show a token and cost estimate, like the video export form does.
- **MF4. Long input.** A hard input limit, stated in the UI (never a silent cut). Text is split into chunks of about 4,000 words; each chunk is extracted with the analysis profile; code merges and removes duplicates; one final C1 call drafts from the merged list. First needed by P3.
- **MF5. Output cap.** Keep 8,192 tokens as the DeepSeek default. A call profile may raise the cap for one named call only after an eval shows truncation there. Never raise it globally.
- **MF6. Evals.** Every C1 and C2 candidate adds English and Indonesian cases under `eval/` in the existing `eval:live` pattern (see `eval/concrete.eval.test.ts`), with `deepseek-flash` as the reference model. C2 pass bar: at least 80% of labels match the expected ones on two templates.
- **MF7. Analysis model setting (only on evidence).** An optional Settings field "Model for analysis" (same provider and key, another model name); empty means the chat model. Build it only when an MF6 eval fails on flash after prompt work. Not planned now.

### Not needed

- A vector database or retrieval: there are no documents to search (docs/AGENT-ARCHITECTURE.md section 7, rabbit holes 2 and 6).
- An agent framework beyond the Vercel AI SDK already in use (same list, rabbit hole 4).
- Fine-tuning: evals and prompts are cheaper and reversible (same list, rabbit hole 3).

## Definition of done for this round

- Generate, import, edit, explain, restore and export work end to end, live and with the mock.
- D1–D5, R1–R7 and U1–U6 are resolved, each with a test named in KNOWN-ISSUES.
- Incremental and full paths pass the differential suite; diagnostics record every fallback with a code.
- Build, lint, selfchecks, Vitest and Playwright pass (CI runs build and lint; the rest runs in the release check or the manual Full tests workflow); the live corpus passes on DeepSeek and one image-capable provider (deferred to the M1 release gate, see Deferred release gates).
