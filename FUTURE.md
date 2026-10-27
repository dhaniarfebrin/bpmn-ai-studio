# Future Development

Review snapshot: 2026-10-28. Based on a full local run, a deterministic mock session, a live DeepSeek session and a code review of the current `main` (`b1bdab4`). This file replaces the previous backlog. `KNOWN-ISSUES.md` remains the defect list; the execution plan for everything below lives in [docs/superpowers/plans/2026-10-28-future-development.md](docs/superpowers/plans/2026-10-28-future-development.md).

The longer-term agent / self-hosted / SaaS architecture, its layer contracts and per-component status live in [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md); the milestone plan (M0–M6, MVP = M1 closed alpha) is in [docs/MILESTONES.md](docs/MILESTONES.md).

**Goal of this round:** make the app robust and usable by a non-technical person who can describe a process in their own words but has never heard of BPMN.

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
| `bun run test` | 16 selfchecks + 39 Vitest tests pass |
| `npx playwright test` | 31/31 pass |
| Mock session (Explore sample, explain, ops edit) | works; see findings |
| Live DeepSeek (`deepseek-chat`) | generate and edit work; see findings |

Environment notes: a stale `node_modules` (no `vitest`, no `@testing-library/react`) makes `tsc -b` fail; run `bun install` after pulling. Playwright needs `npx playwright install chromium` once per Playwright version.

Live DeepSeek numbers:

- **Generate** (Indonesian leave-request prompt): ≈95 s, 4,732 tokens. The result had 5 lanes, 3 gateways and a `P3D` timer boundary, and the semantics were correct.
- **Edit** ("add a service task after Send Confirmation Email"): <25 s, 1,819 tokens. It was applied through the ops path in place.

## Confirmed defects

Each item was reproduced in the browser.

### D1. Reset leaves stale chat state — P1

`handleResetDiagram` (`src/features/bpmn/BpmnCanvas.tsx`) clears the store and the canvas. However, `appliedGraphRef` and `appliedXmlRef` in `useChatLogic` still hold the old diagram. The first prompt after a reset then:

1. opens a false structural review ("13 elements removed, Removed lane Operations");
2. opens a false "Discard manual canvas edits?" dialog;
3. pushes a snapshot of the old diagram.

Reset also keeps the old chat history.

### D2. Incremental creates land in the wrong place — P1

`applyGraphOps` positions new shapes from the fallback renderer's grid (`node.center * CELL_SIZE`). The canvas shows `bpmn-auto-layout` coordinates, so the two disagree:

- mock: "Notify Legal" landed on top of an end event;
- live: "Arsipkan Dokumen Cuti" landed bottom-left, with its flows running backwards.

### D3. Floating chrome covers controls and the diagram — P2

At 1200×1027, the prompt card covers **Reset Diagram**. `fit-viewport` ignores the palette, the prompt card and the zoom toolbar.

### D4. Explore sample shows warnings on first contact — P2

**Explore sample** imports a test fixture that deliberately contains warnings.

### D5. Small polish — P3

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
| I1 | Split `useChatLogic.ts` (1,111 lines) into canvas sync, op summary and the hook | maintainability | M |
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

Ordered; each phase ships working software.

1. **Fix and polish** — D1–D5, I1.
2. **Hybrid apply** — I6 with its safety net and differential tests.
3. **AI experience and request robustness** — I2–I5, I7.
4. **Multi-diagram workspace.**
   - A diagram list with a per-diagram graph, chat, snapshots and draft.
   - Storage stays in `localStorage` with per-diagram keys. The default diagram keeps today's keys, so no migration is needed.
   - A small diagram is ≈25 KB. Move to IndexedDB only when quota warnings appear in diagnostics.
5. **Image input** — photo, whiteboard or screenshot → RichGraph for vision-capable providers. DeepSeek chat is text-only, so the control is disabled there.
6. **Live evaluation corpus** — a manual, key-gated suite of real prompts with semantic and layout invariants. Never runs in CI.
7. **Non-technical user layer** — I8, I9.
8. **Safety for local data** — I10, I11.
9. **Indonesian UI** — U7, following the decision below.
10. **Documentation consolidation** — README, KNOWN-ISSUES and this file; historical plans move to `docs/archive/`.

### Deferred release gates (user-owned, manual)

- Activate the Cloudflare Pages deployment (`DEPLOY.md`, `wrangler.toml`, `public/_headers` are ready).
- Enable Cloudflare Access (email one-time PIN) on the production hostname and preview wildcard.
- Smoke-test the deployed URL in a private window: key, generate, reload, restore, export.

## Decisions (product owner, 2026-10-28)

- **UI language (U7): English and Indonesian.** A small in-repo dictionary, no library. The locale comes from `navigator.language`, with a switch in Settings. Model prompts, diagnostics and ids stay English; model answers follow the user's language (I3).
- **Clarifying questions for vague prompts: deferred.** Decide after the live eval corpus shows how often vague prompts produce wrong processes. The corpus includes two vague prompts for this.

## Rabbit holes

1. **Growing the incremental path type by type.** Hybrid apply replaces this with a generic copy from the target XML plus verification. Do not add per-type code to `applyGraphOps` again; if verification reports mismatches for a type, fix the copy or rewiring rule, not a special case.
2. **Layout pixel-chasing.** Ragged participant edges, content-derived lane heights and cross-plane containment are cosmetic, and the layout library is a pinned alpha. Upgrade only to a stable 2.x after diffing every fixture.
3. **Full BPMN spec coverage.** Rare types add schema, prompt and emitter weight for no current user. Add a type only with a user and a fixture.
4. **Tuning the intent regex.** `looksLikeQuestion` is a cheap pre-filter; the LLM classifier decides.
5. **Structured-output mode across five providers.** Measure retries first (I5).
6. **Generating huge processes in one call.** Chunked or continued generation fights the output cap and the schema. Guide users to generate the main flow first, then refine (I7).
7. **Documentation as a second codebase.** Keep three living documents and archive the rest.
8. **Collaboration without a backend.** Stays parked.
9. **Bundle trimming.** The 1.5 MB canvas chunk is lazy; further splitting has little user-visible gain.
10. **Cost estimation in money.** Provider prices change often. Show tokens, not currency.

## Not doing (with reason)

- **Merging the intent classifier into the ops call** — it saves one call only for question-shaped prompts.
- **IndexedDB now** — localStorage covers the multi-diagram phase.
- **Mobile/touch pass** — no mobile user identified; the bpmn-js palette and properties panel are desktop-first.
- **Guided tour** — the empty state (I9), the privacy gate and Explore sample cover the first run.

## Parked without backend

- Server-scoped API keys, revocation, teams, audit log and shared projects.
- Central template/process library.
- Server-side AI proxy or analytics.

## Definition of done for this round

- Generate, import, edit, explain, restore and export work end to end, live and with the mock.
- D1–D5, R1–R7 and U1–U6 are resolved, each with a test named in KNOWN-ISSUES.
- Incremental and full paths pass the differential suite; diagnostics record every fallback with a code.
- Build, lint, selfchecks, Vitest and Playwright pass in CI; the live corpus passes on DeepSeek and one image-capable provider.
