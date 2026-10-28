# Future Development Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 2026-10-28 review defects. Replace the duplicated apply path with a verified hybrid. Harden requests. Add a workspace, image input, backup and a live eval. Make the app usable by non-technical users.

**Architecture:** RichGraph stays the source of truth. Every edit builds one target XML (`graphToXml` → auto-layout → validation). The live canvas is patched from that target when containers are unchanged, verified semantically, and rolled back to a full import on any mismatch. Task 1 splits `useChatLogic.ts` first, so later tasks own disjoint files. Tasks run in waves of parallel subagents, each in its own git worktree with its own E2E ports.

**Tech Stack:** React 19, Zustand, bpmn-js 18 (`moddleCopy`, `bpmnReplace`, `BpmnAutoPlaceUtil`), bpmn-moddle 10, Vercel AI SDK v6, Zod 4, Vite 8, Vitest 5 (jsdom), Playwright Chromium, bun.

**Spec:** [FUTURE.md](../../../FUTURE.md) (D1–D5, risks, R1–R7, U1–U7, I1–I11, the hybrid apply design, the roadmap, the decisions and the rabbit holes). Clarifying questions are deferred and are **not** in this plan.

## Global Constraints

- No new runtime or dev dependencies.
- Node 22.20+. Run `bun install` once in every fresh worktree before building.
- New user-facing copy in Tasks 1–17 is English. Task 19 moves all UI copy into an English + Indonesian dictionary. Model prompts, diagnostics and ids stay English, and model answers follow the user's language.
- Playwright runs with the default `en-US` locale, so all English selectors and texts in E2E keep working after Task 19.
- The model never emits coordinates. Images and prompts are semantic input only.
- Mock server routing keys on these system-prompt substrings. Keep them byte-identical in `src/lib/skill.ts`: `classify a user request`, `answer questions about an existing BPMN process`, `repair a BPMN RichGraph`, `BPMN 2.0 process analyst`, `small JSON edit plan`, `BPMN 2.0 process editor`.
- E2E helpers find the prompt with `textarea[placeholder^="Describe"]`. Any new placeholder must start with `Describe`.
- These modules are imported by Playwright tests in Node, so they use relative imports only (no `@/`): `src/lib/applyVerify.ts`, `bpmnImport.ts`, `graphDiff.ts`, `richGraphNormalize.ts`, `containerIds.ts`, `richGraphStrip.ts`.
- No per-element-type code is added to `applyGraphOps` after Task 7. A type that fails verification is fixed in the generic copy or rewiring rules.
- Touch only the files in your task's **Files** block. If another file must change, stop and report it to the coordinator.
- A task is done only when `bun run build`, `bun run lint`, `bun run test` and the task's own E2E spec pass on its slot ports.
- Commit messages are Conventional Commits and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Match the surrounding code style and comment density. Keep existing comments.

## Execution Model

| Wave | Tasks | Mode |
|---|---|---|
| 0 | Task 0 | coordinator, inline |
| 1 | Tasks 1, 2, 3 | parallel |
| 2 | Tasks 4, 5 | parallel |
| 3 | Task 6 → Task 7 → Task 8 | sequential |
| 4 | Tasks 9, 10 | parallel |
| 5 | Tasks 11, 12 | parallel |
| 6 | Tasks 13, 14 | parallel |
| 7 | Tasks 15, 16, 17 | parallel |
| 8 | Task 19 | one agent |
| 9 | Task 18 | coordinator or one agent |

- Dispatch every task subagent with `model: "sonnet"` and `isolation: "worktree"`. Brief each agent with this file's header, Global Constraints, and only its own task.
- Port slots: the k-th task of a wave (k = 0, 1, 2) uses `E2E_PORT=$((4173 + 10*(k+1)))` and `MOCK_LLM_PORT=$((4321 + 10*(k+1)))`. The coordinator uses the defaults.
- E2E command for one spec: `E2E_PORT=<p> MOCK_LLM_PORT=<m> npx playwright test e2e/<spec>.ts`.
- After each wave, the coordinator merges the worktree branches into `main` and runs `bun run build && bun run lint && bun run test && npx playwright test`. Merges are clean because file ownership is disjoint. The next wave starts only on green.
- After Wave 8, one reviewer on the most capable model reviews the whole branch against FUTURE.md.
- **Deferred release gates stay manual and user-owned:** Cloudflare Pages, Access and the deployed smoke test.

## Review Focus

1. **Reset, then Restore.** Restore brings back the pre-reset diagram, and the next edit shows no false dialog. Pinned in Task 4.
2. **A correct incremental apply must never be flagged as a mismatch.** Every checked-in fixture round-trips through `semanticMismatches` with zero differences. Pinned in Task 6.
3. **A new element with no existing neighbour.** It is placed by the median offset between target and live layouts, not on the old grid. Pinned in Task 7.
4. **Deleting the active diagram.** Another diagram becomes active, and the workspace never has zero diagrams. Pinned in Task 10.
5. **A slow but alive stream versus a stalled one.** Chunks every 50 s for 150 s succeed; 61 s of silence fails with the idle message. Pinned in Task 11.

---

### Task 0: Configurable E2E ports (coordinator, inline)

**Files:**
- Modify: `playwright.config.ts`
- Modify: `e2e/app.spec.ts:23,160`

**Interfaces:**
- Produces: env `E2E_PORT` (default `4173`) and `MOCK_LLM_PORT` (default `4321`).

- [ ] **Step 1:** In `playwright.config.ts`, read both ports from env and use them in `baseURL`, the dev command (`bun run dev -- --port ${port} --strictPort`) and both webServer `url`s. The mock server already reads `MOCK_LLM_PORT`.
- [ ] **Step 2:** In `e2e/app.spec.ts`, replace both literal `http://127.0.0.1:4321/v1` strings with `MOCK_BASE_URL`, built from `process.env.MOCK_LLM_PORT || 4321`. Pass it into `page.addInitScript` as the second argument.
- [ ] **Step 3:** Run `E2E_PORT=4183 MOCK_LLM_PORT=4331 npx playwright test`. Expected: 31 passed.
- [ ] **Step 4:** Commit with `test(e2e): make dev and mock ports configurable`.

---

### Task 1: Split `useChatLogic` and share E2E helpers (Wave 1, slot 0)

**Files:**
- Create: `src/features/bpmn/canvasSync.ts`
- Create: `src/features/chat/opsSummary.ts`
- Create: `src/features/chat/opsSummary.test.ts`
- Create: `e2e/helpers.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`
- Modify: `e2e/app.spec.ts`

**Interfaces:**
- Produces (`canvasSync.ts`): `type ModelerLike`, `type ShapePosition = { x: number; y: number }`, `readXml(modeler: unknown): Promise<string | null>`, `renderToModeler(modeler: unknown, graph: RichGraph): Promise<void>`, `layoutConnections(modeler: ModelerLike): void`, `captureCanvasPositions(modeler: unknown): Map<string, ShapePosition>`, `restoreCanvasPositions(modeler: unknown, positions: Map<string, ShapePosition>): void`, `fitCanvas(modeler: unknown): void`.
- Produces (`opsSummary.ts`): `summarizeOps(ops: GraphOp[]): string` and `describeOps(prev: RichGraph, next: RichGraph, ops: GraphOp[]): string[]`.
- Produces (`e2e/helpers.ts`): `MOCK_BASE_URL`, `FIXTURE`, `openApp(page)`, `importCoverage(page)`, `send(page, text)`, `chatLength(page)`, `waitAssistant(page, before)`, `submit(page, text)`.

- [ ] **Step 1: Write the failing test** in `opsSummary.test.ts`:
  - `summarizeOps([createElementOp, createFlowOp])` equals `'1 elements added, 1 flow changes'`;
  - `summarizeOps([])` equals `'metadata-only change'`;
  - `describeOps` contains `'Added lane "Legal"'` when `next.lanes` gains `{ id: 'lane_legal', name: 'Legal' }`;
  - with 10 created elements, the result has 9 entries and the last one is `'+2 more changes'`.
- [ ] **Step 2:** Run `npx vitest run src/features/chat/opsSummary.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Move `summarizeOps` and `describeOps` verbatim into `opsSummary.ts`.
- [ ] **Step 4:** Move `readXml`, `service`, `isConnection`, `layoutConnections`, `captureCanvasPositions`, `restoreCanvasPositions`, `validateXml` and `renderToModeler` verbatim into `canvasSync.ts`.
- [ ] **Step 5:** Add `fitCanvas`, which wraps `canvas.zoom('fit-viewport', 'auto')`. Replace every inline call of that zoom in both files.
- [ ] **Step 6:** In `onSubmit`, compute `diffGraphs(previousGraph, result)` once and reuse it.
- [ ] **Step 7:** Move the helpers and fixture constants from `e2e/app.spec.ts` into `e2e/helpers.ts`, and import them back.
- [ ] **Step 8:** Run `bun run build && bun run lint && bun run test`. Expected: pass, and `wc -l src/features/chat/hooks/useChatLogic.ts` is below 850. Then run the full E2E suite on slot ports. Expected: 31 passed.
- [ ] **Step 9:** Commit with `refactor(chat): split canvas sync and op summary out of useChatLogic`.

---

### Task 2: First-impression polish (Wave 1, slot 1)

**Files:**
- Create: `src/lib/fixtures/sample.bpmn`
- Create: `src/lib/sampleFixture.test.ts`
- Create: `e2e/onboarding.spec.ts`
- Modify: `src/components/SettingsModal.tsx:18`
- Modify: `index.html`
- Modify: `src/features/chat/components/FloatingPromptCard.tsx` (submit button only)

- [ ] **Step 1: Write the failing test** in `sampleFixture.test.ts`, importing `sample.bpmn?raw`:
  - `importBpmnXml` returns `skipped` equal to `[]` and `warnings` equal to `[]`;
  - `normalizeRichGraph(graph).warnings` equals `[]`;
  - `validateGraphSemantics(normalized)` equals `[]`;
  - the graph has at least 2 lanes, 1 `bpmn:ExclusiveGateway` and 1 `bpmn:BoundaryEvent` with `timer.value` set.
- [ ] **Step 2:** Run `npx vitest run src/lib/sampleFixture.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Create `sample.bpmn`. It is an order-fulfilment process: one pool, lanes `Customer` and `Sales`, a `PT48H` timer boundary on the review task, an approve/reject gateway, a data object, and an end event on every path. Generate it via `graphToXml(richGraphToRenderGraph(graph))` + `autoLayoutXml`. Point `SettingsModal.tsx` at it.
- [ ] **Step 4:** Make the copy changes: `<title>BPMN AI Studio</title>`, and `aria-label="Send prompt"` on the submit button.
- [ ] **Step 5: Write** `e2e/onboarding.spec.ts`. It is self-contained: copy the init state of the existing "loads a sample diagram" test. Assert:
  - the page has title `BPMN AI Studio`;
  - after **Explore sample**, a `.djs-element` is visible and `getByRole('button', { name: 'Dismiss import warnings' })` has count 0;
  - a `Send prompt` button exists.
- [ ] **Step 6:** Run the unit test, the full checks and the spec on slot ports. Expected: pass.
- [ ] **Step 7:** Commit with `feat(onboarding): clean sample diagram, page title and send label`.

---

### Task 3: Prompt language, edit-history context and retry diagnostics (Wave 1, slot 2)

**Files:**
- Modify: `src/lib/skill.ts`
- Modify: `src/lib/llmTransport.ts`
- Modify: `src/lib/llmTransport.test.ts`
- Create: `src/lib/skill.test.ts`

**Interfaces:**
- Produces: `historyBlock(graph: RichGraph, limit = 5): string`, exported from `llmTransport.ts`. It returns `''` when there is no history; otherwise `'\n\n[HISTORY]\n- <prompt>…'`, oldest first, the last `limit` entries of `graph.meta.editHistory`.

- [ ] **Step 1: Write the failing tests.**
  - `skill.test.ts`: no prompt contains `Always English` or `English summary`. Each prompt defining `description`, and the explain prompt, contains `same language as the user's request`. All six routing substrings are present.
  - `llmTransport.test.ts`, `historyBlock`: an empty history returns `''`. Seven entries return the last five, oldest first.
  - `llmTransport.test.ts`, `editRichGraph`: the content sent to `streamText` matches `/\[STATE\]\n\{.*\}\n\n\[HISTORY\]\n- first\n\n\[REQ\]\nnext/s`.
  - `llmTransport.test.ts`, retries (with `vi.mock('./diagnostics')`): a malformed first response records `('warn', 'Schema retry', …)`; a `length` finish records `('warn', 'Truncation retry', …)`.
- [ ] **Step 2:** Run `npx vitest run src/lib/skill.test.ts src/lib/llmTransport.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Rewrite the language lines in `skill.ts`: summaries and answers use the same language as the user's request, while ids and BPMN type names stay English. Add one line to the edit, ops and explain prompts: `[HISTORY] lists earlier user requests, oldest first; use it only to resolve references such as "undo that".`
- [ ] **Step 4:** Insert `historyBlock(current)` between the `[STATE]` JSON and `\n\n[REQ]` in `editRichGraph` and `proposeGraphOps`, and before `\n\n[QUESTION]` in `explainRichGraph`. Build it from the unstripped graph.
- [ ] **Step 5:** Add the two `recordDiagnostic` calls in `generateRichGraph`, before the compact retry and before the schema retry. The detail is the first 200 characters of the error.
- [ ] **Step 6:** Run the full checks and the full E2E on slot ports. Expected: 31 passed; this proves the mock still routes.
- [ ] **Step 7:** Commit with `feat(ai): answer in the user's language and send edit history`.

---

### Task 2b: One artifact list and a ready-safe sample import (Wave 2, slot 2)

Added during execution. Task 2 found that `richGraphNormalize.ts` keeps its own `ARTIFACT_TYPES` without `bpmn:DataObjectReference`, while `graphToXml.ts` and `semanticValidate.ts` include it. As a result, every imported data object gets a `missing-lane` warning; this is the root of D4's `element d1: no laneId`. Task 2 also found that **Explore sample** can fail with `Canvas is not ready` when it is clicked before the lazy canvas mounts.

**Files:**
- Modify: `src/lib/graphSchema.ts` (export the shared list)
- Modify: `src/lib/richGraphNormalize.ts`, `src/lib/graphToXml.ts`, `src/lib/semanticValidate.ts` (use the shared list)
- Modify: `src/lib/richGraphNormalize.selfcheck.ts`
- Modify: `src/lib/fixtures/sample.bpmn` and `src/lib/sampleFixture.test.ts` (swap the data store back to a data object)
- Modify: `src/features/bpmn/BpmnModelerContext.tsx`
- Create: `src/features/bpmn/BpmnModelerContext.test.tsx`
- Modify: `e2e/onboarding.spec.ts` (after **Explore sample**, assert sample-specific text such as `Review order`, not a bare `.djs-element`, which the default diagram already shows)
- Modify: `.gitignore` (add `.vitest/`, the local reporter output)

**Interfaces:**
- Produces:
  - `ARTIFACT_TYPES: Readonly<Record<string, true>>` in `graphSchema.ts`, holding `bpmn:TextAnnotation`, `bpmn:DataObjectReference`, `bpmn:DataStoreReference` and `bpmn:Group`
  - `importBpmnFile` waits until both the importer and the modeler are registered, polling every 50 ms for up to 10 s, then imports. On timeout it throws `BPMN importer is not ready`, the existing message that `BpmnCanvas` already handles.

- [ ] **Step 1: Write the failing tests:**
  - in the normalize selfcheck, a graph with lanes and a lane-less `bpmn:DataObjectReference` produces no `missing-lane` warning and keeps `laneId` undefined;
  - in `sampleFixture.test.ts`, the sample contains a `bpmn:DataObjectReference` (and still no warnings);
  - in `BpmnModelerContext.test.tsx`, `importBpmnFile` called before `setModeler`/`setBpmnImporter` resolves after both are set 200 ms later, and rejects with `BPMN importer is not ready` when neither is ever set (use fake timers).
- [ ] **Step 2:** Run `npx tsx src/lib/richGraphNormalize.selfcheck.ts` and `npx vitest run src/lib/sampleFixture.test.ts src/features/bpmn/BpmnModelerContext.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Replace the three local artifact maps with the shared `ARTIFACT_TYPES`. Keep `graphToXml.ts`'s separate `NO_GROUP_REF` list; it has a different meaning. Regenerate `sample.bpmn` with a data object in place of the data store. Implement the wait in `importBpmnFile`.
- [ ] **Step 4:** Run the full checks and the full E2E on slot ports, three times for the existing test `loads a sample diagram without an API key`. Expected: pass every time.
- [ ] **Step 5:** Commit with `fix: share the artifact type list and wait for the canvas before importing`.

---

### Task 4: Reset clears chat state; history and snapshots stay honest (Wave 2, slot 0)

**Files:**
- Modify: `src/features/chat/hooks/useChatLogic.ts`
- Create: `e2e/reset.spec.ts`

- [ ] **Step 1: Write the failing E2E.** Open the reset dialog with `page.getByTitle('Reset Diagram').dispatchEvent('click')`, so the test does not depend on Task 5.
  - `'reset starts a clean session'`: `openApp`, `importCoverage`, then record the restore button label. Reset and confirm, then `submit(page, 'Create a simple approval process')`. Assert: `page.getByRole('dialog')` has count 0; the stored chat has exactly 2 entries; the restore label is unchanged.
  - `'restore after reset brings the diagram back'` (Review Focus 1): import, reset, restore and confirm. Assert the `.djs-element` count equals the count before the reset. Then `submit(page, 'Add Notify Legal')` with no "Discard manual canvas edits?" dialog.
  - `'a manual edit keeps edit history'`: import, `submit(page, 'Add Notify Legal')`, drag a shape (as the existing manual-move tests do), then `submit(page, "Add a 'Billing DB' data store")`. Assert `richGraph.meta.editHistory.length` is 2.
- [ ] **Step 2:** Run `npx playwright test e2e/reset.spec.ts` on slot ports. Expected: FAIL.
- [ ] **Step 3:** Add an effect keyed on `richGraph`, tracking the previous value in a ref. On a non-null → `null` transition:
  - clear `appliedGraphRef`, `appliedXmlRef` and `redoRef`;
  - set `canRedo` to `false`;
  - clear `lastFailedInput`, `error` and `renderError`;
  - set the messages to `[]` through `updateMessages`.

  A `null` value at mount clears nothing.
- [ ] **Step 4:** When reconciling the live canvas, use `baseGraph = { ...aligned, meta: richGraph.meta }`.
- [ ] **Step 5:** Read the pre-edit XML before syncing, and push the snapshot only after `synced` is true. `saveSnapshot` takes that XML as a parameter.
- [ ] **Step 6:** Run the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 7:** Commit with `fix(chat): reset clears applied state, keeps history, snapshots after success`.

---

### Task 5: Toolbar placement and fit with insets (Wave 2, slot 1)

**Files:**
- Create: `src/lib/fitViewport.ts`
- Create: `src/lib/fitViewport.test.ts`
- Create: `e2e/canvas-chrome.spec.ts`
- Modify: `src/features/bpmn/canvasSync.ts` (`fitCanvas` body only)
- Modify: `src/features/bpmn/BpmnCanvas.tsx`

**Interfaces:**
- Produces:
  - `interface Box { x: number; y: number; width: number; height: number }`
  - `interface Insets { top: number; right: number; bottom: number; left: number }`
  - `const CANVAS_INSETS: Insets = { top: 64, right: 120, bottom: 176, left: 88 }`
  - `fitViewbox(inner: Box, outer: { width: number; height: number }, insets: Insets, maxScale = 1): Box | null`

- [ ] **Step 1: Write the failing tests:**
  - for inner `{0,0,4000,1000}`, outer `{1200,1000}` and `CANVAS_INSETS`, with `s = outer.width / result.width`: the left edge maps to ≥ 87.5 and the right edge to ≤ 1080.5;
  - the same holds vertically with 64 and 176;
  - a small inner box `{0,0,100,80}` keeps `s <= 1` and is centred in the free area to within 1 px;
  - an inner box with zero width or height returns `null`.
- [ ] **Step 2:** Run `npx vitest run src/lib/fitViewport.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `fitViewbox` as a pure function. `fitCanvas` reads `canvas.viewbox()` (`inner`, `outer`) and sets `canvas.viewbox(box)` only when the result is not `null`.
- [ ] **Step 4:** In `BpmnCanvas.tsx`, move the zoom toolbar to `absolute top-1/2 -translate-y-1/2 right-12`. Route **Fit to Screen** and the reset fit through `fitCanvas(modelerRef.current)`.
- [ ] **Step 5: Write** `e2e/canvas-chrome.spec.ts`. Use viewports 1200×1027 and 1280×800, with `openApp` and `importCoverage` in each.
  - A plain `page.getByTitle('Reset Diagram').click()` opens the reset dialog.
  - After **Fit to Screen**, every non-participant, non-lane `g.djs-shape` lies right of `.djs-palette`, above the prompt card, and left of the zoom toolbar.
- [ ] **Step 6:** Run the unit test, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 7:** Commit with `fix(canvas): keep controls reachable and fit diagrams inside the free area`.

---

### Task 6: Single target build, apply verification, safe rollback and kill switch (Wave 3a)

**Files:**
- Create: `src/lib/applyVerify.ts`
- Create: `src/lib/applyVerify.test.ts`
- Modify: `src/features/bpmn/canvasSync.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`

**Interfaces:**
- Produces (`canvasSync.ts`):
  - `interface DiagramTarget { baseXml: string; xml: string; laidOut: boolean; warnings: string[] }`
  - `buildDiagramXml(graph: RichGraph): Promise<DiagramTarget>`, extracted from `renderToModeler`
  - `renderToModeler(modeler: unknown, graph: RichGraph, target?: DiagramTarget): Promise<void>`
- Produces (`applyVerify.ts`, relative imports only):
  - `const FALLBACK = { unsupported: 'incremental-unsupported', mismatch: 'incremental-mismatch', threw: 'incremental-threw' } as const`
  - `const FORCE_FULL_IMPORT_KEY = 'bpmn-studio.debug.forceFullImport'`
  - `incrementalApplyEnabled(): boolean`, false when `import.meta.env.VITE_INCREMENTAL_APPLY === 'false'` or `localStorage[FORCE_FULL_IMPORT_KEY] === '1'`
  - `comparableGraph(graph: RichGraph): RichGraph`: `stripForEdit`, then drop element `attributes` except `condition`, flow `description`, pool `role`/`description`, and lane `role`/`responsibilities`
  - `semanticMismatches(liveXml: string, target: RichGraph): Promise<string[]>`: import `liveXml`, `alignContainerIds` against `target`, normalize both sides, apply `comparableGraph`, then `diffGraphs`. Each op is reported as `` `${op.kind} ${id}` ``; equal graphs give `[]`.

- [ ] **Step 1: Write the failing tests** in `applyVerify.test.ts`:
  - `'round-trips every fixture without mismatches'` (Review Focus 2): for each `src/lib/fixtures/*.bpmn` and `e2e/fixtures/*.bpmn`, import it to `g`, then build `xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph))`. Expect `await semanticMismatches(xml, g)` to equal `[]`.
  - `'reports a renamed element'`: rename one task in the target. The result contains `` `update-element ${id}` ``.
  - `'honours the kill switch'`: with `localStorage[FORCE_FULL_IMPORT_KEY] = '1'`, `incrementalApplyEnabled()` is `false`.
- [ ] **Step 2:** Run `npx vitest run src/lib/applyVerify.test.ts`. Expected: FAIL. Fix `comparableGraph` until the round-trip passes for every fixture. Each field you ignore must be one that BPMN XML cannot carry; list it in a comment.
- [ ] **Step 3:** In `canvasSync.ts`, extract `buildDiagramXml`. `renderToModeler` uses a passed `target` when given.
- [ ] **Step 4:** In `useChatLogic.onSubmit`, when not semantically blocked, build `target` once. When incremental apply is eligible and `incrementalApplyEnabled()`:
  1. read `preApplyXml`;
  2. run `applyGraphOps`;
  3. if it returned true, run `semanticMismatches(await readXml(modeler), result)`;
  4. on a `false` result, a throw or a non-empty mismatch list: `await modeler.importXML(preApplyXml)`, record `recordDiagnostic('warn', 'Incremental apply fallback', `${code}: ${detail}`)` with the matching `FALLBACK` code, then continue on the full path with the same `target`.
- [ ] **Step 5:** Run the full checks and the full E2E. Expected: 31 passed plus the specs from Waves 1–2. Task 8's differential suite asserts that no mismatch is recorded, so this task does not edit the existing specs.
- [ ] **Step 6:** Commit with `feat(bpmn): build one target diagram and verify incremental applies`.

---

### Task 7: Hybrid `applyGraphOps` (Wave 3b)

**Files:**
- Modify: `src/lib/applyGraphOps.ts`
- Create: `src/lib/incrementalPlacement.ts`
- Create: `src/lib/incrementalPlacement.test.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts` (the `applyGraphOps` call site only)
- Modify: `e2e/mock-llm-server.mjs` (one ops trigger)
- Create: `e2e/placement.spec.ts`

**Interfaces:**
- Consumes: `DiagramTarget` (Task 6); `moddleCopy`, `bpmnReplace` and `modeling.updateModdleProperties` from the modeler; `getNewShapePosition` from `bpmn-js/lib/features/auto-place/BpmnAutoPlaceUtil`; `BpmnModdle` from `bpmn-moddle`.
- Produces:
  - `applyGraphOps(modeler: ApplyModeler, prev: RichGraph, next: RichGraph, ops: GraphOp[], targetXml: string): Promise<boolean>`, which returns false before any mutation for an unsupported op
  - (`incrementalPlacement.ts`) `relativeCenter(anchorLive: Point, anchorTarget: Point, nodeTarget: Point): Point`, `alignmentOffset(pairs: Array<{ live: Point; target: Point }>): Point` (median dx and dy), `firstFreeCenter(center: Point, size: { width: number; height: number }, obstacles: Box[], step = 40, tries = 6): Point`

- [ ] **Step 1: Write the failing tests** in `incrementalPlacement.test.ts`:
  - `relativeCenter({x:500,y:300}, {x:100,y:100}, {x:250,y:100})` equals `{x:650,y:300}`;
  - `alignmentOffset` of pairs with offsets (10,0), (12,0), (500,0) equals `{x:12,y:0}` (Review Focus 3);
  - `firstFreeCenter` returns the input when nothing collides, moves down by `step` past a colliding obstacle, and returns the last candidate after `tries`.
- [ ] **Step 2:** Run `npx vitest run src/lib/incrementalPlacement.test.ts`. Expected: FAIL. Implement until it passes.
- [ ] **Step 3:** Rewrite `applyGraphOps`. Parse `targetXml` with a **new** `BpmnModdle()` instance and index its business objects and DI bounds by id.
  - **Create element:**
    - copy `bpmnFactory.create(type, { id })` from the target business object with `moddleCopy.copyElement`;
    - re-wire `attachedToRef` (create with the host and `{ attach: true }`), plus `dataStoreRef` and `categoryValueRef` (copy the referenced `DataStore` or `Category` root once, keeping its id);
    - placement: the anchor is, in order, an incoming source, an outgoing target, the host, or the subprocess parent. With an anchor, use `relativeCenter`; without one, use the target centre plus `alignmentOffset` over all shared ids;
    - always finish with `firstFreeCenter` against the live shape boxes.
  - **Update element:**
    - `name`/`label` → `updateProperties`;
    - `type` → `bpmnReplace.replaceElement`;
    - `eventDefinition`, `timer`, `loop`, `calledElement`, `isForCompensation`, `cancelActivity`, `attributes.condition` → copy the matching moddle properties from the target and apply them with `updateModdleProperties`;
    - `laneId`, `subprocessId` and `attachedTo` → unsupported.
  - **Update flow:** `label` → name; `condition` → copied `conditionExpression`; `default` → set the source gateway's `default`; a `from`/`to` change → unsupported.
  - Re-route only connections whose source or target id was created, updated or neighbours a removed element.
  - Delete `attachEventDefinition`, `attachLoop`, `formalExpression` and any other helper that becomes unused.
- [ ] **Step 4:** Await the new signature at the `useChatLogic` call site and pass `target.xml`.
- [ ] **Step 5:** In the mock ops branch, add a trigger: `"Make 'Manual check' a loop"` returns `{ ops: [{ kind: 'update-element', id: <the task named Manual check>, patch: { loop: { type: 'standard' } } }] }`.
- [ ] **Step 6: Write** `e2e/placement.spec.ts`:
  - `'places a new task next to its source'`: `openApp`, `importCoverage`, `submit(page, 'Add Notify Legal')`. `task_notify_legal` starts right of its source's right edge, and its box intersects no other flow-node `g.djs-shape`.
  - `'updates a loop marker in place'`: drag a shape, then `submit(page, "Make 'Manual check' a loop")`. The dragged shape keeps its position, and diagnostics has no `Incremental apply fallback` entry.
- [ ] **Step 7:** Run the unit test, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 8:** Commit with `feat(bpmn): patch the canvas from the target diagram instead of per-type builders`.

---

### Task 8: Differential tests and regression intake (Wave 3c)

**Files:**
- Create: `e2e/differential.spec.ts`
- Create: `e2e/fixtures/regressions/example-notify-legal.json`

**Interfaces:**
- Consumes: `semanticMismatches` and `FORCE_FULL_IMPORT_KEY` (Task 6); `importBpmnXml` from `../src/lib/bpmnImport`.
- Produces: a regression format, `e2e/fixtures/regressions/<name>.json` = `{ "fixture": "<path relative to e2e/fixtures>", "prompts": string[] }`, discovered automatically.

- [ ] **Step 1:** Build the scenario list in the spec:
  - at least 8 built-in scenarios using prompts the mock already supports: `Add Notify Legal`, `timer boundary to 'Manual check'`, `Billing DB`, `Retry payment`, `Check stock`, `Review group`, `message flow back to Customer` on `participant-message.bpmn`, and `Make 'Manual check' a loop`;
  - plus every JSON file in `e2e/fixtures/regressions/`.
- [ ] **Step 2:** For each scenario, run it twice in fresh pages: once normally, and once with `FORCE_FULL_IMPORT_KEY = '1'` set in the init script. After the prompts, download through **Export BPMN** and read the file.
- [ ] **Step 3:** Assert:
  - `await semanticMismatches(fullXml, (await importBpmnXml(incrementalXml)).graph)` equals `[]`;
  - the normal run's diagnostics contain no `incremental-mismatch` and no `incremental-threw`.
- [ ] **Step 4:** Run `npx playwright test e2e/differential.spec.ts` on default ports. Expected: pass. Any failure is a real hybrid bug: fix it in `applyGraphOps` (Task 7 rules) and add a regression JSON for it.
- [ ] **Step 5:** Commit with `test(e2e): differential incremental-vs-full suite with regression intake`.

---

### Task 9: Streaming progress (Wave 4, slot 0)

**Files:**
- Modify: `src/lib/llmTransport.ts`
- Modify: `src/lib/llmTransport.test.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`

**Interfaces:**
- Produces:
  - `interface StreamProgress { chars: number; elements: number }`
  - an `onProgress?: (progress: StreamProgress) => void` field on the `opts` of `analyzeRichGraph`, `editRichGraph`, `repairRichGraph` and `proposeGraphOps`
  - `elements` counts `/"type"\s*:\s*"bpmn:/g` in the accumulated text

- [ ] **Step 1: Write the failing test** `'reports streamed element count'`. `streamText` yields `'{"elements":[{"type":"bpmn:StartEvent"'` and then `',{"type":"bpmn:Task"}]'`. The last `onProgress` call is `{ chars: <total>, elements: 2 }`; catch and ignore the parse error.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** In `collectStream`, accumulate the text and call `onProgress` per delta. Thread `opts` through `generateRichGraph`.
- [ ] **Step 4:** In `useChatLogic`, keep the latest count in a ref. The 1 s timer renders `` `${s}s · ${n} elements` `` when `n > 0`.
- [ ] **Step 5:** Run the full checks and the full E2E on slot ports. Expected: pass.
- [ ] **Step 6:** Commit with `feat(chat): show streamed element count while the model writes`.

---

### Task 10: Multi-diagram workspace (Wave 4, slot 1)

**Files:**
- Create: `src/lib/workspace.ts`
- Create: `src/lib/workspace.test.ts`
- Create: `src/components/DiagramsModal.tsx`
- Create: `e2e/workspace.spec.ts`
- Modify: `src/lib/richGraphStorage.ts`, `src/lib/graphSnapshotStorage.ts`, `src/lib/canvasDraftStorage.ts`, `src/features/chat/chatHistoryStorage.ts`, `src/lib/richGraphStorage.test.ts`
- Modify: `src/App.tsx`
- Modify: `src/features/bpmn/BpmnCanvas.tsx` (export file names only)

**Interfaces:**
- Produces (`workspace.ts`):
  - `interface DiagramEntry { id: string; name: string; updatedAt: string }`
  - `DEFAULT_DIAGRAM_ID = 'default'`, `WORKSPACE_STORAGE_KEY = 'bpmn-studio.workspace.v1'`
  - `SCOPED_BASE_KEYS = ['bpmn-studio.richGraph.v1', 'bpmn-studio.chat.v1', 'bpmn-studio.graphSnapshots.v1', 'bpmn-studio.canvasDraft.v1']`
  - `scopedKey(baseKey: string, id = getActiveDiagramId()): string`, which returns `baseKey` for `'default'` and `` `${baseKey}@${id}` `` otherwise
  - `listDiagrams(): DiagramEntry[]`, `getActiveDiagramId(): string`, `setActiveDiagramId(id: string): void`, `getActiveDiagramName(): string`
  - `createDiagram(name: string): DiagramEntry`, `renameDiagram(id: string, name: string): void`, `deleteDiagram(id: string): void`, `touchDiagram(id?: string): void`
  - `diagramFileName(ext: string): string`: the slugged active name (`[^a-z0-9]+` → `-`, falling back to `diagram`) plus `.${ext}`

- [ ] **Step 1: Write the failing tests:**
  - empty storage gives `listDiagrams()` equal to `[{ id: 'default', name: 'Untitled diagram', … }]` and an active id of `'default'`;
  - `scopedKey('k')` is `'k'` for the default diagram and `'k@<id>'` otherwise;
  - `deleteDiagram` removes all four scoped keys;
  - deleting the active diagram activates the first remaining one (Review Focus 4);
  - deleting the last diagram throws `'Cannot delete the last diagram.'`;
  - `diagramFileName('bpmn')` for `'Cuti Karyawan!'` is `'cuti-karyawan.bpmn'`;
  - in `richGraphStorage.test.ts`: with diagram `x` active, `saveRichGraph` writes `bpmn-studio.richGraph.v1@x` and updates that entry's `updatedAt`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement `workspace.ts`. The four storage modules resolve their key at call time with `scopedKey(STORAGE_KEY)` and keep their exported base constants. `saveRichGraph` calls `touchDiagram()` on success. Add `// ponytail: per-diagram localStorage keys; move to IndexedDB when quota warnings appear in diagnostics`.
- [ ] **Step 4:** Build `DiagramsModal.tsx` on `@/components/ui/dialog`. It lists diagrams by `updatedAt` descending with the active one marked. Actions:
  - **Open:** `setActiveDiagramId` + `window.location.reload()`;
  - **New diagram:** create, activate, reload;
  - **Rename:** inline;
  - **Delete:** a second click on "Confirm delete", then a reload if the active diagram was deleted.

  In `App.tsx`, add a button left of settings with `aria-label="Open diagrams"` that shows the truncated active name. The `.bpmn` and `.svg` exports use `diagramFileName`.
- [ ] **Step 5: Write** `e2e/workspace.spec.ts`: `openApp`, then `submit(page, 'Create a simple approval process')`. Create `Second`: the canvas has no task shape and the chat is empty. Open `Untitled diagram`: the tasks and the 2 chat entries are back.
- [ ] **Step 6:** Run the unit tests, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 7:** Commit with `feat(workspace): keep multiple diagrams with per-diagram graph, chat and snapshots`.

---

### Task 11: Request robustness (Wave 5, slot 0)

**Files:**
- Create: `src/lib/providerErrors.ts`
- Create: `src/lib/providerErrors.test.ts`
- Create: `e2e/errors.spec.ts`
- Modify: `src/lib/llmLimits.ts`
- Modify: `src/lib/llmTransport.ts`
- Modify: `src/lib/llmTransport.test.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`
- Modify: `src/components/SettingsModal.tsx` (Test connection message only)
- Modify: `e2e/mock-llm-server.mjs`

**Interfaces:**
- Produces:
  - `REQUEST_IDLE_TIMEOUT_MS = 60_000` and `REQUEST_MAX_MS = 300_000`, replacing `REQUEST_TIMEOUT_MS`
  - `friendlyProviderError(error: unknown, providerName: string): string`

- [ ] **Step 1: Write the failing tests.**
  - `providerErrors.test.ts`, using these exact strings with `{p}` = provider name:

    | Status / error | Message |
    |---|---|
    | 401, 403 | `{p} rejected the API key. Check it in Settings.` |
    | 402 | `{p} reports an insufficient balance. Top up your account, then retry.` |
    | 429 | `{p} is limiting requests right now. Wait a minute, then retry.` |
    | 404 | `The selected model is not available for this key. Choose another model.` |
    | ≥500 | `{p} is having problems. Retry in a few minutes.` |
    | `TypeError` with "fetch" and no status | `Could not reach {p}. Check your internet connection or the router URL.` |
    | anything else | the original message |

    Statuses are read with the existing `errorStatus` logic, moved into this module and exported.
  - `llmTransport.test.ts` with fake timers (Review Focus 5): chunks every 50 s for 3 chunks succeed. A stream silent for 61 s throws `The provider stopped responding for 60 seconds. Please retry.`. A `length` finish twice throws `This process is too large to generate in one go. Generate the main flow first, then add details in follow-up prompts.`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Transport changes:
  - the idle timer resets on every delta;
  - an absolute cap at `REQUEST_MAX_MS` throws `The request took longer than 5 minutes. Generate the main flow first, then add details in follow-up prompts.`;
  - replace the truncation message.
- [ ] **Step 4:** `useChatLogic` changes:
  - `cancel()` only calls `abortRef.current?.abort()`; the existing `finally` resets loading and progress;
  - after every `await` in `onSubmit` that precedes a confirmation dialog or a canvas mutation, return if `controller.signal.aborted`;
  - errors show `friendlyProviderError(err, getProviderDisplayName(provider))`, while diagnostics keep the raw message;
  - (added during execution, from Task 10) a prompt sent before the lazy canvas mounts currently saves the graph but never renders it, because `getModeler()` returns `null`. `onSubmit` must wait for the modeler: poll every 50 ms for up to 10 s, the same rule as Task 2b's `importBpmnFile`, and stop waiting on abort. If the modeler never appears, show `Canvas is not ready. Reload the page and try again.`.

  In `SettingsModal`, the Test connection failure shows the friendly text.
- [ ] **Step 5:** Mock triggers, checked before routing on the user text:
  - `mock-error-401` → 401 with `{"error":{"message":"Authentication Fails"}}`;
  - `mock-error-402` → 402 with `{"error":{"message":"Insufficient Balance"}}`;
  - `mock-slow` → wait 10 s before sending a normal analyze response.
- [ ] **Step 6: Write** `e2e/errors.spec.ts`:
  - `mock-error-401` and `mock-error-402` show the exact friendly texts with provider name `Custom Router`;
  - `mock-slow` then **Cancel**: the textarea is enabled within 2 s, no dialog appears, and the stored graph is unchanged after 12 s;
  - a prompt submitted immediately after `page.goto` (before `.djs-container` exists) ends with a rendered diagram: a `.djs-shape` for the generated task is visible.
- [ ] **Step 7:** Run the unit tests, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 8:** Commit with `feat(ai): idle timeout, safe cancel and plain-language provider errors`.

---

### Task 12: Live evaluation corpus (Wave 5, slot 1)

**Files:**
- Create: `eval/corpus.json`
- Create: `eval/live.eval.test.ts`
- Create: `eval/vitest.config.ts`
- Modify: `package.json` (`scripts` only)

- [ ] **Step 1:** Write `corpus.json` with 6 entries of the form `{ id, prompt, expect: { minElements, minLanes?, types?: string[], timerBoundary?: boolean } }`. Include:
  - the Indonesian leave-request prompt from FUTURE.md (`minLanes: 4`, `timerBoundary: true`);
  - a two-pool order/supplier process;
  - a loan approval with a parallel gateway;
  - an incident escalation with an error boundary;
  - two vague one-line prompts (for example "proses penjualan"), recorded for the clarifying-questions decision.
- [ ] **Step 2:** Write `eval/vitest.config.ts`: jsdom, the `@` alias, `include: ['eval/**/*.eval.test.ts']`, `testTimeout: 300_000`.
- [ ] **Step 3:** Write `live.eval.test.ts`, using `describe.skipIf(!process.env.LIVE_EVAL_KEY)` and seeding `useAppStore` from `LIVE_EVAL_PROVIDER` (default `deepseek`), `LIVE_EVAL_KEY` and `LIVE_EVAL_MODEL`. For each entry:
  - call `analyzeRichGraph`;
  - assert there are no semantic `error`s after normalization;
  - assert `autoLayoutXml` → `validateLayoutXml` are both `ok`;
  - assert every `expect` field;
  - log the id, the duration, `lastUsage.total` and the `description` language.
- [ ] **Step 4:** Add the script `"eval:live": "vitest run --config eval/vitest.config.ts"`.
- [ ] **Step 5:** Run `bun run eval:live` without a key. Expected: skipped, exit 0. Run the full checks. Expected: pass.
- [ ] **Step 6:** Commit with `test(eval): add key-gated live corpus with semantic and layout invariants`.

---

### Task 13: Image input (Wave 6, slot 0)

**Files:**
- Create: `src/features/chat/imageAttachment.ts`
- Create: `src/features/chat/imageAttachment.test.ts`
- Create: `e2e/fixtures/sketch.png` (a valid PNG under 10 KB)
- Create: `e2e/vision.spec.ts`
- Modify: `src/lib/providers/types.ts` and the five adapter files
- Modify: `src/lib/llmTransport.ts`, `src/lib/llmTransport.test.ts`, `src/lib/skill.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`
- Modify: `src/features/chat/components/FloatingPromptCard.tsx`
- Modify: `src/features/chat/ChatWindow.tsx`

**Interfaces:**
- Produces:
  - `UIMessage.content: string | Array<{ type: 'text'; text: string } | { type: 'image'; image: string; mediaType: string }>`
  - `ProviderAdapter.supportsImages: boolean`: deepseek is `false`, all others are `true`
  - `interface ImageAttachment { name: string; dataUrl: string; mediaType: string }`
  - `MAX_IMAGE_BYTES = 4 * 1024 * 1024`
  - `validateImageFile(file: { size: number; type: string }): string | null`
  - `readImageFile(file: File): Promise<ImageAttachment>`
  - `analyzeRichGraphFromImage(image: ImageAttachment, prompt: string, customModel?: string, opts?): Promise<RichGraph>`
  - `RICH_GRAPH_IMAGE_ADDENDUM`
- Consumes: `onProgress` (Task 9) and `friendlyProviderError` (Task 11).

- [ ] **Step 1: Write the failing tests.**
  - `imageAttachment.test.ts`: `{ size: MAX_IMAGE_BYTES + 1, type: 'image/png' }` gives `'Image is larger than 4 MB.'`; `{ size: 10, type: 'image/gif' }` gives `'Use a PNG, JPEG or WebP image.'`; `{ size: 10, type: 'image/webp' }` gives `null`.
  - `llmTransport.test.ts`: `analyzeRichGraphFromImage` sends a user message with a `{ type: 'image', mediaType: 'image/png' }` part and a text part, and the system prompt contains `RICH_GRAPH_IMAGE_ADDENDUM`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the types, `supportsImages`, the pass-through of content parts and `analyzeRichGraphFromImage`. An empty prompt becomes `Model the business process shown in this image.`. The addendum says: read labels and arrows; ignore positions and sizes; never output coordinates.
- [ ] **Step 4:** UI. `FloatingPromptCard` gets:
  - a `Paperclip` button with `aria-label="Attach image"`;
  - a hidden input with `accept="image/png,image/jpeg,image/webp"`;
  - when the provider has no image support, the button is disabled with title `This provider does not accept images`;
  - a filename chip with a remove button (`aria-label="Remove image"`);
  - submit is allowed with empty text when an image is attached.
- [ ] **Step 5:** Hook. On submit with an attachment:
  - if a graph exists, `requestConfirmation` with title `Replace the current diagram with the image?`;
  - replace through an in-hook `replaceDiagram(graph, label)` extracted from `importBpmn`'s tail;
  - the user chat entry displays `` `${prompt} [image: ${name}]` ``.
- [ ] **Step 6: Write** `e2e/vision.spec.ts`:
  - router provider: attach `sketch.png` and submit empty text; `.djs-element` is visible and the last chat entry is `Mock generated process.`;
  - deepseek provider: `Attach image` is disabled.
- [ ] **Step 7:** Run the unit tests, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 8:** Commit with `feat(ai): generate a diagram from an attached image`.

---

### Task 14: PNG export and workspace backup (Wave 6, slot 1)

**Files:**
- Create: `src/lib/exportPng.ts`
- Create: `e2e/export.spec.ts`
- Modify: `src/features/bpmn/BpmnCanvas.tsx` (toolbar)
- Modify: `src/lib/workspace.ts`, `src/lib/workspace.test.ts`
- Modify: `src/components/DiagramsModal.tsx`

**Interfaces:**
- Produces:
  - `svgToPng(svg: string, scale = 2): Promise<Blob>`: native `Image` + `canvas`, white background
  - `exportWorkspace(): string`, as JSON `{ app: 'bpmn-ai-studio', version: 1, exportedAt, diagrams: [{ name, richGraph, chat }] }`
  - `importWorkspace(json: string): number`: creates new diagrams named `${name} (imported)`, never overwrites, skips entries whose `richGraph` fails `RichGraph.safeParse`, and throws `'Not a BPMN AI Studio backup.'` on a wrong `app` or `version`. It writes the scoped keys directly; it does not import the storage modules.

- [ ] **Step 1: Write the failing tests** in `workspace.test.ts`:
  - export → clear storage → import gives the same graph and chat under new ids, with the names suffixed;
  - `importWorkspace('{"app":"x"}')` throws the exact message;
  - one invalid graph among two valid ones returns `2`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement until they pass.
- [ ] **Step 3:** Add an **Export PNG** toolbar button (`aria-label="Export PNG"`) using `saveSVG` → `svgToPng` → `diagramFileName('png')`. In `DiagramsModal`, add **Download backup** (`bpmn-ai-studio-backup-YYYY-MM-DD.json`) and **Restore from backup** (a `.json` input), which shows `Imported N diagrams`.
- [ ] **Step 4: Write** `e2e/export.spec.ts`:
  - the PNG download ends in `.png`, and its first 8 bytes are the PNG signature;
  - a downloaded backup, restored again, adds a diagram named `Untitled diagram (imported)`.
- [ ] **Step 5:** Run the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 6:** Commit with `feat(export): PNG export and workspace backup`.

---

### Task 15: Plain-language layer (Wave 7, slot 0)

**Files:**
- Create: `src/lib/friendlyMessages.ts`
- Create: `src/lib/friendlyMessages.test.ts`
- Modify: `src/features/bpmn/canvasSync.ts`
- Modify: `src/features/chat/opsSummary.ts`, `src/features/chat/opsSummary.test.ts`
- Modify: `src/features/chat/hooks/useChatLogic.ts`
- Modify: `src/lib/skill.ts` (explain prompt line only)
- Modify: `src/features/chat/components/FloatingPromptCard.tsx`
- Modify: `e2e/app.spec.ts`, `e2e/reset.spec.ts` (selectors and asserted texts that change)

**Interfaces:**
- Produces:
  - `withElementNames(message: string, graph: RichGraph | null): string`: replaces whole-word ids of named elements, flows, lanes and pools with `"Name"`, longest id first
  - `kindLabel(type: string): string`: tasks → `step`; gateways → `decision`; `StartEvent` → `start`; `EndEvent` → `end`; other events → `event`; `SubProcess`, `Transaction` and `CallActivity` → `sub-process`; `TextAnnotation` → `note`; data objects and stores → `data`; `Group` → `group`

- [ ] **Step 1: Write the failing tests.**
  - `friendlyMessages.test.ts`: `'b1 timer has no duration'` with `b1` named `Timeout` gives `'"Timeout" timer has no duration'`; `b1` inside `b10` stays unchanged; an unnamed id stays; a `null` graph returns the input.
  - `opsSummary.test.ts`: `describeOps` gives `'Added step "Notify Legal"'` and `'Added connection from "Review" to "Notify Legal"'`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Canvas sync and hook changes:
  - normalize warnings no longer enter the banner; they go to `recordDiagnostic('info', 'Auto-fixed', …)`, both in `renderToModeler` and in `useChatLogic`'s incremental `syncWarnings`;
  - semantic warnings drop the `Semantic: ` prefix and pass through `withElementNames`;
  - a layout fallback shows `Automatic layout failed, so a simpler layout is shown.`, with details kept in diagnostics.
- [ ] **Step 4:** `opsSummary` uses `kindLabel` and names. In the explain prompt, replace `Cite element ids when they make the answer verifiable.` with `Refer to elements by their names; mention an id only when two elements share a name.`
- [ ] **Step 5:** `FloatingPromptCard` changes:
  - placeholder `Describe a process in your own words… (Shift+Enter for a new line)`;
  - the restore button shows visible text `Undo AI change` and the count, with `aria-label` `` `Undo last AI change, ${n} saved` ``;
  - the redo button gets the label `Redo AI change`.

  Update the E2E selectors and asserted texts that relied on the old wording.
- [ ] **Step 6:** Run the unit tests, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 7:** Commit with `feat(ux): plain-language messages, names instead of ids, clear undo label`.

---

### Task 16: Empty state and beginner defaults (Wave 7, slot 1)

**Files:**
- Create: `src/features/chat/components/EmptyState.tsx`
- Create: `src/features/chat/components/EmptyState.test.tsx`
- Create: `e2e/empty-state.spec.ts`
- Modify: `src/features/chat/ChatWindow.tsx`
- Modify: `src/store/useAppStore.ts`, `src/store/useAppStore.test.ts`
- Modify: `src/components/SettingsModal.tsx`

**Interfaces:**
- Produces: `EmptyState({ onPick }: { onPick: (text: string) => void })`, rendered by `ChatWindow` when `richGraph` is `null` and no request is running.

- [ ] **Step 1: Write the failing test** `EmptyState.test.tsx`. Heading `Describe a process in your own words`. Three buttons with exactly these texts, and a click calls `onPick` with the same text:
  1. `Customer places an order online. The warehouse packs and ships it. Finance sends the invoice. If the item is out of stock, notify the customer and cancel the order.`
  2. `Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.`
  3. `IT incident: a user reports a problem, the helpdesk triages it, and if it is not solved within 4 hours it is escalated to an engineer.`

  Plus the line `You can also import a .bpmn file with the upload button, or ask questions once a diagram exists.`
- [ ] **Step 2:** Run it. Expected: FAIL. Implement it. Picking a chip fills the input; it does not submit. Only the card receives pointer events.
- [ ] **Step 3:** Store defaults: `propertiesPanelCollapsed: true` and `provider: 'deepseek'`. Update `useAppStore.test.ts`. Persisted settings still win for existing users.
- [ ] **Step 4:** In `SettingsModal`:
  - under the provider select, show `Recommended for most users: DeepSeek — low cost and tested with this app.`;
  - add a `<details>` named `How to get a key`. For DeepSeek: `1. Sign up at platform.deepseek.com. 2. Top up a small prepaid balance. 3. Create an API key and paste it here.`. For other providers: `1. Sign in to {name}. 2. Set up billing. 3. Create an API key and paste it here.`
- [ ] **Step 5: Write** `e2e/empty-state.spec.ts`. After `openApp`, the first example is visible; clicking it fills the textarea; after `submit`, the empty state is hidden.
- [ ] **Step 6:** Run the unit tests, the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 7:** Commit with `feat(ux): empty state with examples and beginner defaults`.

---

### Task 17: Multi-tab guard (Wave 7, slot 2)

**Files:**
- Create: `src/lib/tabSync.ts`
- Create: `src/lib/tabSync.test.ts`
- Create: `e2e/multitab.spec.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `scopedKey`, `SCOPED_BASE_KEYS` and `WORKSPACE_STORAGE_KEY` (Task 10).
- Produces: `watchOtherTabs(onChange: () => void): () => void`. It fires on a `storage` event whose key is the active diagram's scoped key or the workspace key, or whose key is `null` (storage cleared). It ignores everything else.

- [ ] **Step 1: Write the failing tests:**
  - a `StorageEvent` with key `bpmn-studio.richGraph.v1` fires;
  - key `bpmn-studio.diagnostics.v1` does not fire;
  - key `null` fires;
  - the returned function unsubscribes.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement until they pass.
- [ ] **Step 3:** In `App.tsx`, when the watcher fires, show a non-dismissable dialog. Model it on `OnboardingGate`: title `This diagram changed in another tab`, text `Reload this tab to continue without overwriting that work.`, and a **Reload** button that calls `location.reload()`.
- [ ] **Step 4: Write** `e2e/multitab.spec.ts`. Page A uses `openApp`. Page B is `context.newPage()` + `goto('/')`. Page A submits a generate prompt, and page B shows the dialog.
- [ ] **Step 5:** Run the spec, the full E2E suite and the full checks. Expected: pass.
- [ ] **Step 6:** Commit with `feat(storage): warn when another tab changes the same diagram`.

---

### Task 19: Indonesian UI (Wave 8)

**Files:**
- Create: `src/i18n/en.ts`, `src/i18n/id.ts`, `src/i18n/index.ts`, `src/i18n/i18n.test.ts`
- Create: `e2e/i18n.spec.ts`
- Modify: `src/store/useAppStore.ts` (`locale` state, persisted)
- Modify: every component, hook and lib module that renders user-facing copy: `App.tsx`, `SettingsModal.tsx`, `OnboardingGate.tsx`, `ResetConfirmModal.tsx`, `ErrorBoundary.tsx`, `DiagramsModal.tsx`, `BpmnCanvas.tsx`, `ChatWindow.tsx`, everything in `src/features/chat/components/`, `useChatLogic.ts`, `opsSummary.ts`, `friendlyMessages.ts`, `providerErrors.ts`, `imageAttachment.ts`. Update their unit tests to read expected strings through `t`.

**Interfaces:**
- Produces:
  - `type Locale = 'en' | 'id'`
  - `const en` (the source of truth for keys; `as const` object of strings)
  - `type MessageKey = keyof typeof en`
  - `const id: Record<MessageKey, string>`
  - `detectLocale(language = navigator.language): Locale`, which returns `'id'` for `id` / `id-*` and `'en'` otherwise
  - `t(key: MessageKey, vars?: Record<string, string | number>): string`, which reads `useAppStore.getState().locale` and replaces `{name}` placeholders
  - `useT(): typeof t`, which re-renders on locale change
- Store: `locale: Locale` (default `detectLocale()`) and `setLocale(locale: Locale): void`, both persisted.

- [ ] **Step 1: Write the failing tests** in `i18n.test.ts`:
  - `Object.keys(id).sort()` equals `Object.keys(en).sort()`;
  - no `id` value is empty;
  - `detectLocale('id-ID')` is `'id'` and `detectLocale('en-US')` is `'en'`;
  - `t('…', { n: 2 })` interpolates `{n}`;
  - with locale `'id'`, `t` returns the Indonesian string.
- [ ] **Step 2:** Run `npx vitest run src/i18n/i18n.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Move every user-facing string into `en.ts`, using keys grouped by area (`settings.*`, `chat.*`, `canvas.*`, `dialog.*`, `errors.*`, `empty.*`, `workspace.*`). Write natural Indonesian in `id.ts`, the way an ordinary office worker speaks, not literal translation.
  - Keep BPMN terms that have no common Indonesian word (BPMN, API key, pool, lane) and explain them once where they first appear.
  - Example prompt chips stay as written in Task 16: one Indonesian chip already exists, so the English chips are translated and the Indonesian chip keeps its text in both locales.
- [ ] **Step 4:** Add a `Language / Bahasa` select (`English`, `Bahasa Indonesia`) to Settings, and set `<html lang>` from the locale.
- [ ] **Step 5: Write** `e2e/i18n.spec.ts`, using `test.use({ locale: 'id-ID' })` and its own selectors:
  - the privacy gate button reads `Saya mengerti`;
  - the prompt placeholder starts with `Jelaskan`;
  - switching to English in Settings changes the placeholder to start with `Describe`.
- [ ] **Step 6:** Run the full checks and the full E2E (default `en-US`). Expected: everything still passes unchanged.
- [ ] **Step 7:** Commit with `feat(i18n): English and Indonesian UI`.

---

### Task 18: Documentation consolidation (Wave 9)

**Files:**
- Modify: `README.md`, `KNOWN-ISSUES.md`, `FUTURE.md`
- Move with `git mv` to `docs/archive/`: `OPTIMIZATION-PLAN.md`, `REFERENCE-REPOS.md`, `github-issue-setup.md`, `github-issue-sprint1-fix.md`, `github-issue-sprint1.5-ui-polish.md`

- [ ] **Step 1:** Update `README.md`:
  - the structural review rule matches `graphDiff.ts`;
  - describe the hybrid apply with its kill switches and diagnostics codes;
  - list every feature from Tasks 2–17 and 19;
  - update the project structure and the test counts from the final run;
  - link [docs/AGENT-ARCHITECTURE.md](../../AGENT-ARCHITECTURE.md) from README, and refresh its status tables (the L4 language row once i18n has landed).
- [ ] **Step 2:** Update `KNOWN-ISSUES.md`:
  - move D1–D5, the code-reading risks, R1–R7 and U1–U6 to Resolved, each with its evidence spec;
  - add a **Bug intake** section: Copy diagnostics → regression JSON → differential suite;
  - fix the "debounced" wording and the test counts.
- [ ] **Step 3:** In `FUTURE.md`, mark the roadmap phases done with their commits. Keep Open decisions, Rabbit holes, Not doing, Deferred release gates and Parked.
- [ ] **Step 4:** Move the historical files. Expected: `grep -n "OPTIMIZATION-PLAN\|REFERENCE-REPOS\|github-issue" README.md KNOWN-ISSUES.md FUTURE.md` shows only `docs/archive/` paths.
- [ ] **Step 5:** Commit with `docs: consolidate backlog and archive historical plans`.

---

## Final gate (coordinator)

- [ ] `bun run build && bun run lint && bun run test && npx playwright test`: all green. Record the counts in README.
- [ ] Manual live check with DeepSeek and one image-capable provider:
  1. generate from an example chip;
  2. edit;
  3. manual move + edit;
  4. reset, then restore;
  5. image generate;
  6. new diagram, then switch back;
  7. backup and restore;
  8. two tabs.
- [ ] Diagnostics after the live check show no `incremental-mismatch` or `incremental-threw` entries.
- [ ] Run `bun run eval:live` with a key: all non-vague corpus entries pass, and the vague-prompt results are recorded for the clarifying-questions decision.
- [ ] One whole-branch review on the most capable model against FUTURE.md.
