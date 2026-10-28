# Trust and Precision Implementation Plan (Phases A–D)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A non-technical user can trust the assistant: it changes exactly what was asked, says so honestly when it cannot, shows what it changed, and never lets the stored diagram, the applied state and the canvas drift apart.

**Architecture:** The model keeps owning only semantics (RichGraph JSON); code owns layout, state and verification. Phase A adds honesty and state invariants with property tests. Phase B turns more edits into typed deltas with a code-enforced "change one thing, freeze the rest" guard. Phase C makes changes visible and measures precision per model. Phase D adds clarifying questions, templates and provider JSON modes.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Zustand, bpmn-js 18, bpmn-auto-layout 2.0.0-alpha.2, Vercel AI SDK 6, Zod 4, Vitest 5, Playwright.

**Spec:** the strategy agreed in conversation on 2026-10-28 ("trust" strategy: honest outcomes, visible changes, change-one-thing-freeze-the-rest after https://dhaniar.pages.dev/blog/stopping-drift-in-ai-image-editing/, state invariant, property tests, per-model precision eval, clarifying questions, templates, structured output). Base: branch `fix/container-changes` at a961def (container-edit fixes included).

## Global Constraints

- Behavior outside a task's stated change stays identical; existing tests stay green and are not weakened.
- System prompts may be extended, but these routing substrings must stay byte-identical (the mock LLM routes on them): `classify a user request`, `answer questions about an existing BPMN process`, `repair a BPMN RichGraph`, `BPMN 2.0 process analyst`, `small JSON edit plan`, `BPMN 2.0 process editor`. Any prompt change ships with the matching mock LLM branch and an E2E.
- Model-facing text stays English; UI copy goes in `src/i18n/en.ts` and `src/i18n/id.ts` (everyday Indonesian), new keys appended under a comment naming the task.
- `src/lib/**` uses relative imports only. No new runtime dependencies. No `any`. ESLint 0 problems. New files ≤ 300 lines.
- TDD: every behavior change starts with a test that fails on the base code.
- Storage keys, export formats and the RichGraph schema stay backward compatible (new fields optional).
- E2E in parallel worktrees uses the slot ports from the dispatch (`E2E_PORT` / `MOCK_LLM_PORT`).

## Review Focus

1. An edit whose result equals the base graph must never be reported as "updated" (A1).
2. After any programmatic canvas change (AI apply, undo, redo, import, boot render) the canvas, the applied graph and the stored graph agree semantically; a divergence is logged and healed, never shown as success (A2).
3. A freeze guard must not revert a change the user asked for: scope comes from the model's own plan, and an absent scope disables freezing (B2).
4. Highlights and clarifying questions must not block or break the existing apply, undo and cancel flows (C1, D1).
5. A provider JSON mode must fall back to the current text parsing when unsupported or failing; no provider may regress (D3).

## Waves (parallel execution)

| Wave | Tasks (parallel) | Files owned |
|---|---|---|
| 1 | A-state (A1+A2), A3, B (B1+B2+B3), C2, D2 | see each task |
| 2 | C1, D1, D3 | after Wave 1 is merged |

Shared-file rule: `useChatLogic.ts` and `applyResult.ts` are owned by A-state in Wave 1; D2 may add one action to `useChatLogic`'s return object and one render branch in EmptyState only. `skill.ts`, `richGraphOps.ts`, `runModel.ts` and the mock LLM are owned by B in Wave 1.

---

### Task A-state: honest outcomes (A1) and the state invariant (A2)

**Files:**
- Modify: `src/features/chat/submit/applyResult.ts`, `src/features/chat/submit/types.ts`, `src/features/chat/hooks/useChatLogic.ts`, `src/features/chat/hooks/useSnapshots.ts`, `src/features/chat/hooks/useBpmnImport.ts`, `src/features/chat/hooks/useBootRender.ts`, `src/features/chat/types.ts`, `src/i18n/en.ts`, `src/i18n/id.ts`
- Create: `src/lib/stateInvariant.ts`, `src/lib/stateInvariant.test.ts`, `src/features/chat/submit/applyResult.noChange.test.ts`, `e2e/honest-outcome.spec.ts`
- Modify: `e2e/mock-llm-server.mjs` (one new `request.includes('change nothing')` branch returning the base graph unchanged)

**Interfaces:**
- Produces: `ApplyOutcome` gains `{ kind: 'no-change' }`. `CompletionNotice.kind` gains `'no-change'`. i18n `chat.noChange` (EN: "I could not find anything to change for that request. Try naming the step, lane or pool you mean.").
- Produces: `checkAppliedState(input: { liveXml: string | null; stored: RichGraph | null; applied: RichGraph | null }): Promise<string[]>` in `src/lib/stateInvariant.ts` — returns human-readable mismatches: stored ≠ applied (by `comparableGraph`), and `semanticMismatches(liveXml, stored)`.
- Produces: `healIfDiverged(modeler, stored, applied, reason: string): Promise<boolean>` (in a chat hook file or `submit/`), which logs `recordDiagnostic('warn', 'State divergence', `${reason}: …`)`, re-renders from `stored` with `renderToModeler`, commits the applied state, and returns true when it healed.

- [ ] **Step 1 (A1 test):** `applyResult.noChange.test.ts`: when `diffGraphs(base, result)` has `ops.length === 0 && !containersChanged`, `applyResult` returns `{ kind: 'no-change' }`, posts the `chat.noChange` message, does not call `setRichGraph`, does not append edit history, does not save a snapshot, does not touch the draft, and `notify` receives `kind: 'no-change'`.
- [ ] **Step 2 (A2 test):** `stateInvariant.test.ts`: equal inputs → `[]`; stored ≠ applied → one mismatch naming the differing element; live XML missing a pool that `stored` has → a mismatch mentioning the pool.
- [ ] **Step 3:** Run both — FAIL.
- [ ] **Step 4:** Implement A1 in `applyResult` (early return before any write) and the `useChatLogic` handling (message already posted by `applyResult`; no error banner).
- [ ] **Step 5:** Implement `checkAppliedState` and `healIfDiverged`; call it right after each programmatic canvas change: the success tail of `applyResult` (after commit), restore and redo in `useSnapshots`, `replaceDiagram`/import in `useBpmnImport`, and the end of `useBootRender` (stored vs applied only; the live canvas may legitimately hold a manual draft there, so skip the live check when a draft was restored).
- [ ] **Step 6 (E2E):** `honest-outcome.spec.ts`: generate a diagram, send "change nothing please" → the assistant message is the `chat.noChange` text, the Undo button count is unchanged, and the stored graph's `meta.updatedAt` is unchanged.
- [ ] **Step 7:** Run `bun run build && bun run lint && bun run test` and `npx playwright test e2e/honest-outcome.spec.ts e2e/container-edits.spec.ts e2e/restore.spec.ts e2e/reset.spec.ts e2e/incremental.spec.ts e2e/differential.spec.ts e2e/import.spec.ts` — PASS.
- [ ] **Step 8:** Commit `feat(trust): honest no-change outcome and state invariant guard`.

### Task A3: round-trip property tests

**Files:**
- Create: `src/lib/testing/randomGraph.ts` (seeded PRNG, no dependency), `src/lib/roundTrip.property.test.ts`, `src/lib/graphDiff.property.test.ts`
- Modify (only if a property finds a real bug): the pipeline module at fault (`richGraphNormalize.ts`, `richGraphToRender.ts`, `graphToXml.ts`, `bpmnImport/*`, `graphDiff.ts`), with a focused regression test per bug.

**Interfaces:**
- Produces: `randomRichGraph(seed: number, opts?: { maxElements?: number; pools?: boolean; nestedLanes?: boolean; unicode?: boolean; emptyNames?: boolean }): RichGraph` — always schema-valid and semantically valid (one start and one end per process, connected flows, gateways with in/out degree ≥ 1).
- Produces: `graphSignature(graph: RichGraph): string` — id-independent signature: pools (names, order), lanes (names, pool, parent, order), elements (type, name, lane name), flows (source name → target name, kind, label).

- [ ] **Step 1:** Write `roundTrip.property.test.ts`: for seeds 1..150, `normalize → richGraphToRenderGraph → graphToXml → autoLayoutXml → validateLayoutXml → importBpmnXml` keeps `graphSignature` equal to the normalized input and `validateLayoutXml(...).ok === true`; on failure print the seed and both signatures. Keep total runtime under 30 s (lower N if needed and document it).
- [ ] **Step 2:** Write `graphDiff.property.test.ts`: for random pairs `(g, mutate(g, seed))`, `applyGraphEditPlan(g, { ops: diffGraphs(g, m).ops })` reproduces `m`'s elements and flows; `containersChanged` is true iff pools/lanes/process (as defined in `graphDiff.ts`) differ.
- [ ] **Step 3:** Run. For each failing seed: decide whether the generator or the code is wrong; fix the code with a focused regression test, or tighten the generator with a comment explaining the excluded case.
- [ ] **Step 4:** `bun run test` — PASS. Commit `test(pipeline): round-trip and diff property tests` (plus one `fix(...)` commit per real bug).

### Task B: change one thing, freeze the rest (B1 typed container ops, B2 scope freeze, B3 user-name lock)

**Files:**
- Modify: `src/lib/richGraphOps.ts`, `src/lib/skill.ts` (`RICH_GRAPH_OPS_PROMPT` only), `src/features/chat/submit/runModel.ts`, `src/features/chat/submit/reconcileCanvas.ts`, `src/lib/richGraphSchema.ts` (optional meta field), `e2e/mock-llm-server.mjs`
- Create: `src/lib/editScope.ts`, `src/lib/editScope.test.ts`, `src/lib/richGraphOps.containers.test.ts`, `e2e/precise-edits.spec.ts`

**Interfaces:**
- Produces edit-plan op kinds (model-facing, in `richGraphOps.ts`; `GraphOp` in `graphDiff.ts` is unchanged): `create-pool {pool}`, `update-pool {id, patch:{name?}}`, `remove-pool {id}` (rejected while it still has lanes), `create-lane {lane}`, `update-lane {id, patch:{name?, order?, poolId?, parentLaneId?}}`, `remove-lane {id}` (rejected while elements reference it), `update-process {patch:{name?}}`. All existing kinds keep their behavior. The plan is applied atomically, then `normalizeRichGraph` and `validateGraphSemantics`; any error rejects the whole plan.
- Produces: the full-graph fallback shape may carry a scope: `{"needsFullGraph": true, "scope": {"elements": string[], "containers": boolean}}`. `parseGraphEditPlan` returns `{ needsFullGraph: true, scope?: EditScope }`.
- Produces: `type EditScope = { elements: string[]; containers: boolean }` and `freezeOutOfScope(base: RichGraph, result: RichGraph, scope: EditScope | undefined, locked: string[]): { graph: RichGraph; frozen: string[] }` in `editScope.ts` — for elements present in both graphs and not in `scope.elements`, restore the base element's `name`, `type`, `laneId`, `description`, `attributes`, `eventDefinition`, `timer`, `loop`, `text`; when `!scope.containers`, restore base pools and lanes (keeping any lane the result needs for an in-scope element). A locked id is restored unless it is in scope. `scope === undefined` → no freezing (returns `result`, `frozen: []`).
- Produces: optional `meta.lockedNames?: string[]` on RichGraph (ids whose names the user edited on the canvas). `reconcileCanvas` adds an id when the live canvas name differs from the applied graph's name for the same id.

- [ ] **Step 1:** `richGraphOps.containers.test.ts`: each new op kind applies; rejections (remove a pool with lanes, remove a lane with elements, duplicate ids, unknown pool) throw; an unknown kind still throws; a mixed plan is all-or-nothing.
- [ ] **Step 2:** `editScope.test.ts`: out-of-scope renames revert; in-scope renames stay; containers revert when `containers:false`; locked names revert unless in scope; `scope` undefined is a no-op; `frozen` lists the reverted ids.
- [ ] **Step 3:** Run — FAIL.
- [ ] **Step 4:** Implement B1 ops and update `RICH_GRAPH_OPS_PROMPT`: remove pools/lanes/process from the full-graph trigger list, document the new op shapes, require `scope` on `needsFullGraph`, keep the substring `small JSON edit plan`.
- [ ] **Step 5:** Implement B2 in `runModel.ts`: when the plan was `needsFullGraph` with a scope, run `freezeOutOfScope(baseGraph, fullEditResult, scope, baseGraph.meta.lockedNames ?? [])` before the repair pass; when `frozen.length > 0` record `recordDiagnostic('info', 'Freeze guard', ids)` and pass the count up so the assistant message appends i18n `chat.frozenNote` ("Kept {count} other item(s) unchanged.").
- [ ] **Step 6:** Implement B3 in `reconcileCanvas.ts` (lock on manual rename) and make sure `stripForEdit` and edit history keep `meta.lockedNames` where needed (the model never needs to see it).
- [ ] **Step 7:** Mock LLM: ops-plan branches for "add an empty pool called Client" (as `create-pool`), "rename the pool Client to Customer" (as `update-pool`), and a full-graph branch that renames an extra unrelated task while returning `scope` for one element (proves the freeze). Keep the existing container-edits branches working (they may switch to ops).
- [ ] **Step 8 (E2E):** `precise-edits.spec.ts`: (1) add pool via ops → rendered, no full-graph call (assert via the mock's request log or diagnostics); (2) full-graph edit with a drifting extra rename → the extra rename is not applied and the assistant message has the frozen note; (3) rename a task manually on the canvas, then ask for an unrelated full-graph edit that would rename it → the manual name survives.
- [ ] **Step 9:** `bun run build && bun run lint && bun run test`; `npx playwright test e2e/precise-edits.spec.ts e2e/container-edits.spec.ts e2e/edit-review.spec.ts e2e/validation.spec.ts e2e/incremental.spec.ts e2e/differential.spec.ts` — PASS.
- [ ] **Step 10:** Commits: `feat(ops): typed pool, lane and process edits`, `feat(trust): freeze out-of-scope changes on full-graph edits`, `feat(trust): keep names the user edited`.

### Task C2: precision eval per model

**Files:**
- Modify: `eval/corpus.json`, `eval/live.eval.test.ts`
- Create: `eval/scenarios.json` (edit chains), `eval/precision.ts` (metrics), `eval/README.md`

**Interfaces:**
- Produces: scenario shape `{ id, locale: 'en'|'id', steps: [{ prompt, expect: { changed?: string[]; unchanged?: string[]; pools?: string[]; lanes?: string[] } }] }`; metrics per step: `compliance` (expected changes present), `precision` (no change outside `changed` by name), `ok`. Output a markdown table per provider/model to `eval/results/<date>-<model>.md` (git-ignored).
- Consumes: the existing live harness (`bun run eval:live`, key from env).

- [ ] **Step 1:** Unit-test `precision.ts` with fixed graph pairs (no key needed): compliance and precision counts are exact.
- [ ] **Step 2:** Write 8 scenarios (4 EN, 4 ID): add step, rename step, add pool, rename lane, move step to another lane, remove step, a question (no change), a chained 3-step edit.
- [ ] **Step 3:** Wire scenarios into the live harness behind the existing key gate; document how to run per model in `eval/README.md`.
- [ ] **Step 4:** `bun run test` (unit only) — PASS. Commit `test(eval): per-model precision and compliance scenarios`.

### Task D2: process templates

**Files:**
- Create: `src/features/chat/templates/index.ts`, `src/features/chat/templates/*.json` (6 templates × EN/ID names: leave request, purchase order, customer complaint, employee onboarding, invoice approval, IT incident), `src/features/chat/templates/templates.test.ts`
- Modify: `src/features/chat/components/EmptyState.tsx`, `src/features/chat/hooks/useChatLogic.ts` (one `loadTemplate(id)` action only), `src/i18n/en.ts`, `src/i18n/id.ts`
- Create: `e2e/templates.spec.ts`

**Interfaces:**
- Produces: `listTemplates(locale: Locale): { id: string; title: string; summary: string }[]`, `getTemplate(id: string, locale: Locale): RichGraph`.
- Consumes: the existing `replaceDiagram` path (same as import: confirmation when a diagram exists, snapshot, render).

- [ ] **Step 1:** `templates.test.ts`: every template is schema-valid, passes `validateGraphSemantics` with no errors, and renders through `graphToXml` + `validateLayoutXml` OK; EN and ID variants have the same structure.
- [ ] **Step 2:** Run — FAIL (no templates).
- [ ] **Step 3:** Add the templates and the EmptyState section "Or start from a template" (title + one-line summary each); selecting one calls `loadTemplate` (no model call, works without an API key).
- [ ] **Step 4 (E2E):** `templates.spec.ts`: without a key, pick "Leave request" → the canvas shows its pools/lanes; Undo returns to empty.
- [ ] **Step 5:** Checks + `npx playwright test e2e/templates.spec.ts e2e/empty-state.spec.ts e2e/onboarding.spec.ts` — PASS. Commit `feat(onboarding): start from a process template`.

---

### Task C1 (Wave 2): show what changed

**Files:**
- Modify: `src/features/chat/submit/applyResult.ts` (return changed ids), `src/features/chat/hooks/useChatLogic.ts`, `src/features/bpmn/` (marker CSS in `App.css` or a canvas stylesheet), `src/i18n/*`
- Create: `src/features/bpmn/highlightChanges.ts`, `src/features/bpmn/highlightChanges.test.ts`, `e2e/highlight.spec.ts`

**Interfaces:**
- Produces: `ApplyOutcome` `'applied'` carries `changedIds: string[]` (created + updated elements and flows, plus containers); `highlightChanges(modeler, ids: string[], ms = 6000): () => void` adds the bpmn-js marker `ai-changed` and removes it after `ms`, on the next user command, or on cleanup.
- Produces: the assistant message for an applied edit ends with a one-line summary "Changed: A, B, C (+N more)" (i18n), built from `describeOps`.

- [ ] Steps: unit test for marker add/remove with a fake canvas; E2E: after an edit, the changed shape has class `ai-changed`, and it disappears after a manual move; checks; commit `feat(trust): highlight what the assistant changed`.

### Task D1 (Wave 2): clarifying questions

**Files:**
- Modify: `src/lib/skill.ts` (ops prompt: optional clarify shape), `src/lib/richGraphOps.ts` (parse), `src/features/chat/submit/runModel.ts`, `src/features/chat/submit/types.ts`, chat message rendering for option chips, `e2e/mock-llm-server.mjs`, `src/i18n/*`
- Create: `e2e/clarify.spec.ts`

**Interfaces:**
- Produces: plan shape `{"clarify": {"question": string, "options": string[] (2–4)}}`; `ModelOutcome` gains `{ kind: 'clarify'; question: string; options: string[] }`; the chat shows the question and option chips; picking a chip sends `"<original prompt> — <option>"` as a new prompt. Only when the request is ambiguous (prompt rule: name the ambiguity, never ask for confirmation of a clear request).

- [ ] Steps: parser test; runModel test (clarify → no graph change, no snapshot); mock branch for "rename the pool" on a two-pool graph; E2E pick an option → the right pool renamed; checks; commit `feat(trust): ask a clarifying question when a request is ambiguous`.

### Task D3 (Wave 2): provider JSON modes

**Files:**
- Modify: `src/lib/llmTransport.ts`, `src/lib/providers/*` (adapter capability flag), tests
- Create: `src/lib/llmTransport.jsonMode.test.ts`

**Interfaces:**
- Produces: adapter field `jsonMode?: 'openai' | 'gemini' | 'none'`; when set, JSON-returning calls (analyze, edit, ops, repair, intent) pass the provider's JSON option via `providerOptions`; on a provider error that names the option, retry once without it and record `recordDiagnostic('info', 'JSON mode unsupported', provider)`.

- [ ] Steps: unit tests that `streamText` receives the option per adapter and that the retry-without path works; existing transport tests unchanged; checks; commit `feat(llm): use provider JSON mode where available`.

---

## Final gate (coordinator)

- [ ] Merge Wave 1, run build, lint, unit and full E2E; then Wave 2, same.
- [ ] Whole-branch review on the most capable model against the Review Focus.
- [ ] Update README features, KNOWN-ISSUES, FUTURE.md and `docs/MILESTONES.md` (M1 "also delivered").
- [ ] Live checks that need a key (C2 eval, D3 against real providers) are listed as owner release-gate items.
