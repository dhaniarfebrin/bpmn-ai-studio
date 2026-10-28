# Module Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the six hardest-to-maintain files into focused modules without changing any behavior, before the first Cloudflare release.

**Architecture:** Every split is behavior-preserving. Each task first pins the current behavior with characterization tests that pass on the unchanged code, then moves code, then proves the same tests, the selfchecks and the related E2E specs still pass. The original file path stays the public entry point with the same exports, so importers do not change and the six tasks touch disjoint files and run in parallel.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Vitest 5 (snapshot assertions), bpmn-js 18, Playwright.

**Spec:** the maintainability map agreed in conversation on 2026-10-28 (high and medium priority: `useChatLogic.ts`, `bpmnImport.ts`, `semanticValidate.ts`, `applyGraphOps.ts`, `BpmnCanvas.tsx`, `e2e/app.spec.ts`). Not split on purpose: `graphToXml.ts`, `i18n/en.ts`, `i18n/id.ts`, `SettingsModal.tsx`, `skill.ts`, `e2e/mock-llm-server.mjs`.

## Global Constraints

- No behavior change. Same outputs, same issue/warning order, same error and diagnostic strings, same DOM, same storage keys, same LLM calls in the same order.
- The original file keeps its path and its exact export list (names and signatures). New internal modules live in a sibling folder of the same name (for example `src/lib/bpmnImport.ts` + `src/lib/bpmnImport/*.ts`).
- Never change system-prompt text. The mock LLM routes on these substrings: `classify a user request`, `answer questions about an existing BPMN process`, `repair a BPMN RichGraph`, `BPMN 2.0 process analyst`, `small JSON edit plan`, `BPMN 2.0 process editor`.
- Modules under `src/lib/` use relative imports only (tsx selfchecks do not resolve `@/`).
- Keep existing comments with the code they describe. Code and comments in English; match surrounding style.
- No new dependencies. No `any` added. ESLint stays at 0 problems.
- Size target: no new file over 300 lines; the entry files shrink to orchestration.
- Existing tests are not edited except to move them (Task 6). Characterization tests are added before moving code and must pass before and after.
- Commits end with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` (or the dispatching model's name).
- E2E in parallel worktrees: run Playwright with the slot ports given in the dispatch (`E2E_PORT` / `MOCK_LLM_PORT`), only the specs named in the task. The coordinator runs the full suite after merging.

## Review Focus

1. Semantic issue order and text: the first error decides the banner text and the repair prompt; reordering rules changes what the user sees. Pinned by the Task 3 snapshot.
2. BPMN import of files with unsupported parts: skipped-element list and its order, and the exact `BpmnImportError` messages. Pinned by the Task 2 snapshot over every fixture.
3. Incremental apply returning `false` (fallback to full import) for the same unsupported op mixes, with the same diagnostic text and no canvas mutation before rejection. Pinned by Task 4 tests.
4. Cancel during a request, a stale tab, and a question routed to explain: no graph change, no snapshot, no banner. Pinned by `e2e/errors.spec.ts`, `e2e/multitab.spec.ts`, and the explain test in Task 1.
5. Canvas draft flush on `pagehide`, draft restore after reload, and the stale-tab write gate. Pinned by `e2e/app.spec.ts` ("restores a manual canvas edit after reload"), `e2e/multitab.spec.ts` and Task 5.

---

### Task 1: Split `useChatLogic.ts` (1,056 lines)

**Files:**
- Modify: `src/features/chat/hooks/useChatLogic.ts` (keeps `export function useChatLogic()` and its exact return object)
- Create: `src/features/chat/hooks/useConfirmation.ts`, `src/features/chat/hooks/useSnapshots.ts`, `src/features/chat/hooks/useBpmnImport.ts`, `src/features/chat/hooks/useElapsedProgress.ts`
- Create: `src/features/chat/submit/reconcileCanvas.ts`, `src/features/chat/submit/runModel.ts`, `src/features/chat/submit/applyResult.ts`, `src/features/chat/submit/types.ts`
- Test: `src/features/chat/submit/runModel.test.ts`, `src/features/chat/hooks/useChatLogic.test.tsx` (existing, unchanged)

**Interfaces:**
- Consumes (unchanged): `importBpmnXml`, `validateGraphSemantics`, `applyGraphOps`, `buildDiagramXml`, `renderToModeler`, `analyzeRichGraph`, `analyzeRichGraphFromImage`, `editRichGraph`, `explainRichGraph`, `classifyIntent`, snapshot/draft storage functions.
- Produces:
  - `useConfirmation(): { confirmation, requestConfirmation(request): Promise<boolean>, resolveConfirmation(confirmed: boolean): void }` — the state and resolver refs now at lines 98–138.
  - `useSnapshots(deps): { saveSnapshot, restorePrevious, redoPrevious, applyRestoredState, snapshotCount, canRedo }` — lines 151–169 and 894–1050. Names of returned members that `useChatLogic` already exposes stay identical.
  - `useBpmnImport(deps): { importBpmn, replaceDiagram }` — lines 288–396.
  - `useElapsedProgress(): { start(controller): () => void, ... }` — the elapsed-seconds timer and streamed-element counter (lines 89–90, 457–470).
  - `submit/types.ts`: `SubmitContext` = `{ modeler, signal: AbortSignal, model: string, onProgress, requestConfirmation, notify }` and the result union each step returns.
  - `reconcileCanvas(ctx, appliedGraph): Promise<RichGraph | null>` — re-import of the live canvas so manual edits reach the model (lines 540–580).
  - `runModel(ctx, input: { prompt, image, baseGraph }): Promise<ModelOutcome>` where `ModelOutcome` is `{ kind: 'answer', text } | { kind: 'graph', graph, ops? } | { kind: 'cancelled' }` — question routing, explain, image draft, edit/generate, and `repairIfInvalid` (lines 405–434, 500–640).
  - `applyResult(ctx, input: { previousGraph, result, ops?, preEditXml }): Promise<ApplyOutcome>` — normalize, structural review gate, `buildDiagramXml`, incremental apply with verification and rollback, full render, snapshot after success (lines 640–870).
- `onSubmit` in `useChatLogic` becomes the orchestration of these steps plus message/loading state, ≤ 120 lines. `submit/*` files import no React.

- [ ] **Step 1: Characterization test.** Add `src/features/chat/hooks/useChatLogic.routing.test.tsx` that drives the unchanged hook (`renderHook`, `llmTransport` mocked the way `useChatLogic.test.tsx` mocks it) and asserts:
  - a question-shaped prompt (`"Who approves the request?"`) on an existing graph calls the classifier then `explainRichGraph`, never `editRichGraph`, and leaves `richGraph` unchanged;
  - an edit prompt on an existing graph calls `editRichGraph` once and not the classifier;
  - an aborted request (abort before the mocked model resolves) applies nothing and adds no assistant error message.
- [ ] **Step 2:** Run `bunx vitest run src/features/chat/hooks` — expected PASS on the unchanged code.
- [ ] **Step 3:** Extract the four hooks, then the three `submit/` steps, moving code verbatim where possible. Keep refs that must stay shared (`appliedGraphRef`, `appliedXmlRef`, `abortRef`) owned by `useChatLogic` and passed in.
- [ ] **Step 4:** Add `runModel.test.ts`: the three routing cases from Step 1 at the function level, without React.
- [ ] **Step 5:** Run `bun run build && bun run lint && bun run test`, then `npx playwright test e2e/app.spec.ts e2e/errors.spec.ts e2e/multitab.spec.ts e2e/differential.spec.ts e2e/vision.spec.ts e2e/reset.spec.ts e2e/placement.spec.ts` — expected all PASS.
- [ ] **Step 6:** Commit `refactor(chat): split useChatLogic into hooks and submit steps`.

### Task 2: Split `bpmnImport.ts` (754 lines; `importBpmnXml` is one 620-line function)

**Files:**
- Modify: `src/lib/bpmnImport.ts` (keeps `BpmnImportError`, `BpmnImportResult`, `importBpmnXml`)
- Create: `src/lib/bpmnImport/xml.ts` (`list`, `ref`, `refs`, `text`, `refId`, `bodyText`, `firstLine`, `basename`, `ModdleElement` type), `src/lib/bpmnImport/scopes.ts` (collaboration, participants, process scopes: lines 160–240), `src/lib/bpmnImport/nodes.ts` (`parseNode`, `parseEventDefinition`, `parseLoop`, `parseArtifact`), `src/lib/bpmnImport/lanes.ts` (lane sets, synthetic lanes, membership inheritance: lines 518–600), `src/lib/bpmnImport/flows.ts` (raw flows to sequence/message/association flows and defaults: lines 626–722), `src/lib/bpmnImport/context.ts` (the shared mutable state: `issues`, `skipped`, `elements`, `laneByNode`, `fail`, `skip`, `addElement`)
- Test: `src/lib/bpmnImport.characterization.test.ts` with `__snapshots__/`

**Interfaces:**
- Produces: an `ImportContext` object created once in `importBpmnXml` and passed to each phase function; phases run in the current order. No phase changes the order in which elements, flows, issues or skipped entries are pushed.

- [ ] **Step 1:** Write `bpmnImport.characterization.test.ts`: for every file in `e2e/fixtures/*.bpmn` and `src/lib/fixtures/sample.bpmn`, `expect(await importBpmnXml(xml, name)).toMatchSnapshot()`; for an invalid XML string and for a file with two collaborations, `expect(error.message).toMatchSnapshot()`.
- [ ] **Step 2:** Run it on the unchanged code to write the snapshots; run again — PASS. Commit the test and snapshots first: `test(import): characterize importBpmnXml`.
- [ ] **Step 3:** Move code into the modules above; `importBpmnXml` becomes the phase sequence.
- [ ] **Step 4:** Run `bunx vitest run src/lib/bpmnImport.characterization.test.ts src/lib/applyVerify.test.ts src/lib/applyGraphOps.test.ts src/lib/sampleFixture.test.ts`, `bunx tsx src/lib/bpmnImport.selfcheck.ts`, `bun run build && bun run lint`, and `npx playwright test e2e/app.spec.ts -g "imports"` — expected PASS with no snapshot change.
- [ ] **Step 5:** Commit `refactor(import): split importBpmnXml into phases`.

### Task 3: Split `semanticValidate.ts` (529 lines; one 410-line function)

**Files:**
- Modify: `src/lib/semanticValidate.ts` (keeps `SemanticSeverity`, `SemanticIssue`, `SemanticGraph`, `validateGraphSemantics`)
- Create: `src/lib/semanticValidate/context.ts` (`RuleContext`: elements, flows, pools, lanes, `elementById`, `elementIds`, `poolIds`, `issue()` helper, `isActivity`), and one file per numbered section of the current function: `ids.ts` (1), `endpoints.ts` (2), `coverage.ts` (3, 3b event subprocesses), `eventDefinitions.ts` (4, compensation, loop markers), `boundaries.ts` (5), `links.ts` (6), `gateways.ts` (7 and later sections)
- Test: `src/lib/semanticValidate.characterization.test.ts` with `__snapshots__/`

**Interfaces:**
- Produces: `type SemanticRule = (ctx: RuleContext) => void` (rules push into `ctx.issues`); `const RULES: SemanticRule[]` in `semanticValidate.ts` listing the rules in the current section order. `validateGraphSemantics` builds the context, runs `RULES` in order, returns `ctx.issues`.

- [ ] **Step 1:** Write the characterization test: run `validateGraphSemantics` over every graph built in `semanticValidate.selfcheck.ts` (export nothing new from it; copy its graph builders into the test if they are local) and over the graphs imported from `e2e/fixtures/*.bpmn`; `expect(issues).toMatchSnapshot()` — the full array, so order, codes, messages and severities are pinned.
- [ ] **Step 2:** Run twice on unchanged code — PASS. Commit `test(validate): characterize semantic issues`.
- [ ] **Step 3:** Move each section into its rule file, verbatim.
- [ ] **Step 4:** Run the characterization test, `bunx tsx src/lib/semanticValidate.selfcheck.ts`, `bunx vitest run src/lib/friendlyMessages.test.ts src/lib/sampleFixture.test.ts`, `bun run build && bun run lint` — PASS, no snapshot change.
- [ ] **Step 5:** Commit `refactor(validate): one module per semantic rule`.

### Task 4: Split `applyGraphOps.ts` (610 lines; one 380-line function)

**Files:**
- Modify: `src/lib/applyGraphOps.ts` (keeps `ApplyModeler`, `applyGraphOps`)
- Create: `src/lib/applyGraphOps/modeler.ts` (`service`, `isConnection`, `businessObjectOf`, `resolveEndpoint`, `rootDefinitions`, `addRootElement`, `centerOf`, `copyableNames`, `layoutConnections`), `src/lib/applyGraphOps/target.ts` (`parseTarget`, `TargetDiagram`), `src/lib/applyGraphOps/validateOps.ts` (the pre-mutation pass, lines 259–340: `rejectionReason(op, ctx): string | null`), `src/lib/applyGraphOps/mutations.ts` (one function per op kind for the mutation pass, lines 479–600: `updateElement`, `updateFlow`, `createElement`, `createFlow`, `removeFlow`, `removeElement`)
- Test: `src/lib/applyGraphOps.test.ts` (existing), new `src/lib/applyGraphOps.reject.test.ts`

**Interfaces:**
- Produces: `ApplyContext` (modeler services, previous graph, target diagram, occupied boxes) shared by the two passes. `applyGraphOps` keeps: validate all ops first and return `false` with the same `recordDiagnostic('warn', 'Incremental apply skipped', reason)` before any mutation; then mutate in op order; then `layoutConnections`.

- [ ] **Step 1:** Write `applyGraphOps.reject.test.ts` against the unchanged code: for an unreadable target XML, a target without the op's element, and a `group` patch (both stay unsupported per FUTURE.md), assert `applyGraphOps(...)` resolves `false`, `recordDiagnostic` was called with the exact current reason string (read it from the code), and the modeler's `modeling` service received no calls (spy object).
- [ ] **Step 2:** Run — PASS on unchanged code. Commit `test(apply): pin incremental rejection paths`.
- [ ] **Step 3:** Move code into the modules above.
- [ ] **Step 4:** Run `bunx vitest run src/lib/applyGraphOps src/lib/applyVerify.test.ts src/lib/incrementalPlacement.test.ts`, `bun run build && bun run lint`, `npx playwright test e2e/differential.spec.ts e2e/placement.spec.ts` and `npx playwright test e2e/app.spec.ts -g "incremental"` — PASS.
- [ ] **Step 5:** Commit `refactor(apply): split validation and per-op mutations`.

### Task 5: Split `BpmnCanvas.tsx` (531 lines; one 190-line mount effect)

**Files:**
- Modify: `src/features/bpmn/BpmnCanvas.tsx` (keeps `export function BpmnCanvas()`; same rendered DOM, titles and aria labels)
- Create: `src/features/bpmn/useModelerLifecycle.ts` (create/destroy the modeler, register with `BpmnModelerContext`, initial render from the stored graph: the mount effect at lines 85–277 minus draft handling), `src/features/bpmn/useCanvasDraft.ts` (draft save on change, restore on load, `pagehide` flush, stale-tab gate), `src/lib/download.ts` (`downloadBlob(blob: Blob, filename: string): void`, moved from `BpmnCanvas.tsx:35`), `src/features/bpmn/canvasExport.ts` (`exportBpmn`, `exportSvg`, `exportPng` bodies from `handleExport*`)
- Modify: `src/components/DiagramsModal.tsx:70` to use `downloadBlob` (removes the duplicated object-URL code; same file name and content)
- Test: `src/lib/download.test.ts`

**Interfaces:**
- Produces: `downloadBlob(blob, filename)` (creates an object URL, clicks a temporary anchor, revokes the URL); hooks return what `BpmnCanvas` currently reads from the effect's closures.

- [ ] **Step 1:** Write `download.test.ts`: with `URL.createObjectURL`/`revokeObjectURL` stubbed, `downloadBlob(new Blob(['x']), 'a.bpmn')` clicks an anchor whose `download` is `a.bpmn` and revokes the URL.
- [ ] **Step 2:** Run — FAIL (module missing). Create `src/lib/download.ts` by moving the helper; run — PASS.
- [ ] **Step 3:** Extract the two hooks and `canvasExport.ts`; switch `DiagramsModal` to `downloadBlob`.
- [ ] **Step 4:** Run `bun run build && bun run lint && bun run test`, then `npx playwright test e2e/canvas-chrome.spec.ts e2e/export.spec.ts e2e/workspace.spec.ts e2e/multitab.spec.ts e2e/reset.spec.ts` and `npx playwright test e2e/app.spec.ts -g "restores a manual canvas edit after reload|keeps a manual canvas deletion"` — PASS.
- [ ] **Step 5:** Commit `refactor(canvas): extract modeler lifecycle, draft and export`.

### Task 6: Split `e2e/app.spec.ts` (883 lines, 31 tests)

**Files:**
- Delete: `e2e/app.spec.ts`
- Create (move tests verbatim, with their local helpers and imports):
  - `e2e/onboarding-settings.spec.ts`: privacy gate, sample without key, prompt auto-grow, provider/test connection/clear key, built-in model defaults (5 tests)
  - `e2e/validation.spec.ts`: group reference warning, three link events, cross-pool link warning, semantic repair once (4 tests)
  - `e2e/import.spec.ts`: the seven `imports …` tests, partial import with skipped elements, failed import diagnostics (9 tests)
  - `e2e/edit-review.spec.ts`: question without graph change, structural review, supported structural edit without dialog, RichGraph pool ids after manual edit (4 tests)
  - `e2e/incremental.spec.ts`: manual move through incremental apply, boundary event, annotation, timer boundary, full-import fallback, data-store/group/loop/conditional creates, cross-pool message flow (7 tests)
  - `e2e/restore.spec.ts`: manual edit restored after reload, restore before an applied AI edit (2 tests)
- Modify: `e2e/helpers.ts` only if a helper is shared by two new files (move it there; do not change it).

- [ ] **Step 1:** Record the test titles: `npx playwright test e2e/app.spec.ts --list > /tmp/before.txt` (31 tests).
- [ ] **Step 2:** Move the tests. Add a test that is missing from the grouping above to the closest file rather than dropping it.
- [ ] **Step 3:** `npx playwright test --list` — same 31 titles present across the new files (compare with Step 1), and the total suite count unchanged (69).
- [ ] **Step 4:** Run the six new files — PASS.
- [ ] **Step 5:** Commit `test(e2e): split app.spec by feature area`.

### Final gate (coordinator)

- [ ] Merge the six task branches into `refactor/split-modules`.
- [ ] `bun run build && bun run lint && bun run test && npx playwright test`: all green; Vitest count = 188 + new tests, E2E count = 69.
- [ ] `wc -l` on the six original paths and every new file: no new file over 300 lines.
- [ ] One whole-branch review on the most capable model, focused on behavior drift (Review Focus 1–5).
- [ ] Update the README project structure for the new folders.
