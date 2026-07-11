# Phase 5 — Verification & Cleanup

Branch: `refactor/semantic-pipeline`
Depends on: Phase 4 done, chat wired end-to-end.

## Goal

Full E2E validation, dead-code sweep, docs update. Ready to merge.

## Prereqs

- Phase 1–4 all merged/committed on branch.
- Dev server runs, chat works with real LLM.

## Tasks

### 1. Selfchecks green

Run all remaining selfchecks:

```bash
npx tsx src/lib/richGraph.selfcheck.ts
npx tsx src/lib/richGraphStorage.selfcheck.ts
npx tsx src/lib/richGraphToRender.selfcheck.ts
npx tsx src/lib/graphToXml.selfcheck.ts
```

All must PASS. Fix any regression from Phase 4 wiring.

### 2. Type check + lint + build

```bash
npx tsc --noEmit
bun run lint
bun run build
```

All clean. Fix warnings/errors. No `// @ts-expect-error` unless justified in a comment.

### 3. Dead-code sweep

Grep for stragglers from deleted pipelines:

```bash
grep -r "useNewPipeline\|streamLLMResponse\|generateGraph\|BpmnCommand\|LAYOUT_PLAN\|APPEND_AFTER\|FullGraph\|PatchGraph\|extractGraph\|patchApply" src/
```

Should return **zero hits**. If any hit remains, delete or refactor.

Also grep for `bpmnCommands`, `bpmnParser`, `bpmnSemantic`, `bpmnLayout`, `graphExtract`, `patchApply` import specifiers — should be empty.

### 4. E2E manual test scenarios

Dev server up. Configure a provider in Settings. Run in order, verify canvas + `localStorage`:

**S1 — Empty → 3-node linear**
Prompt: `Buat proses sederhana: Start, Verify Order, End.`
Expect:
- Diagram: 3 nodes L→R, connected.
- Chat: only English `description` shown.
- localStorage `bpmn-studio.richGraph.v1` populated. `nodes.length === 3`.

**S2 — Full replace**
Prompt: `Ubah jadi 5 langkah: Start, Receive, Validate, Approve, End.`
Expect:
- Diagram fully replaced.
- `editHistory.length === 2`.

**S3 — Rename**
Prompt: `Ganti nama task Approve jadi Manager Approval.`
Expect:
- Node renamed.
- `editHistory.length === 3`.

**S4 — Add lane**
Prompt: `Pisahkan jadi 2 lane: Customer dan Staff. Start di Customer, sisanya di Staff.`
Expect:
- Pool + 2 lanes rendered without gaps (tiling from earlier fix).
- Each node has `laneId` matching one of the lanes.
- `editHistory.length === 4`.

**S5 — Reload persistence**
Refresh page. Expect canvas re-renders from localStorage — no chat call needed.
Verify localStorage still holds RichGraph.

**S6 — editHistory cap**
Make 22 successive small edits (rename anything each time). Verify:
- `editHistory.length === 20` after edit 20+.
- Oldest entries dropped, newest present.

**S7 — Reset**
Click reset button. Verify:
- Canvas cleared.
- localStorage key removed or replaced with empty RichGraph.

**S8 — Malformed LLM response**
Temporarily configure a bad model / no-op provider (or mock the transport). Send prompt.
Expect: retry hint triggers; final failure surfaces user-friendly error in chat, canvas unchanged.

Record any failures as follow-up issues.

### 5. README update

Update `README.md`:

- **Features** section: drop mentions of "Commands pipeline" and "Declarative pipeline". Describe the single semantic pipeline.
- **Tech stack** table: unchanged (Zod, bpmn-js still there).
- **Getting started**: same.
- **Configuration**: remove `Use New Pipeline` row.
- **Project structure**: replace old lib listing with current files:
  ```
  lib/
    providers/            # LLM provider adapters
    skill.ts              # Analyse & Edit system prompts
    llmTransport.ts       # analyseRequest, editRequest
    richGraph.ts          # Zod schema, migrations
    richGraphStorage.ts   # localStorage load/save/reset
    richGraphToRender.ts  # RichGraph → RenderGraph
    graphToXml.ts         # RenderGraph → BPMN 2.0 XML
    coordSystem.ts        # logical grid → pixel
  ```
- **Pipeline** section: single-paragraph explanation:
  > User prompt → **Analyse** (LLM returns RichGraph JSON) → save to localStorage → convert to RenderGraph → convert to BPMN XML → import into bpmn-js. Subsequent prompts run **Edit** with current RichGraph as input; the returned RichGraph fully replaces the previous state.
- **Patch ops** section: **delete entirely**.
- **Development**: update selfcheck runners to the current 4 files.

### 6. Verify README compiles conceptually

Read your own updated README top-to-bottom. Any file names, commands, or fields that don't exist in the repo? Fix. This is a lazy dev README — accurate but no fluff.

### 7. Commit

```bash
git add README.md src/  # anything touched during cleanup
git commit -m "chore: verify semantic pipeline E2E, dead-code sweep, README update"
```

## Deletion final check

The following files/dirs should NOT exist anywhere in `src/`:

- `bpmnCommands.ts`
- `bpmnParser.ts`
- `bpmnParser.selfcheck.ts`
- `bpmnSemantic.ts`
- `bpmnLayout.ts`
- `graphExtract.ts`
- `patchApply.ts`
- `patchApply.selfcheck.ts`

`ls src/lib/` should show at most:
```
providers/
coordSystem.ts
graphToXml.ts
graphToXml.selfcheck.ts
llmLimits.ts
llmTransport.ts
providerModels.ts
richGraph.ts
richGraph.selfcheck.ts
richGraphStorage.ts
richGraphStorage.selfcheck.ts
richGraphToRender.ts
richGraphToRender.selfcheck.ts
skill.ts
utils.ts
```

If more, investigate.

## Done when

- [ ] All 4 selfchecks PASS.
- [ ] `tsc --noEmit` clean.
- [ ] `bun run lint` clean.
- [ ] `bun run build` clean.
- [ ] Dead-code grep returns zero hits.
- [ ] All 8 E2E scenarios pass.
- [ ] README updated + accurate.
- [ ] `src/lib/` contains only the expected files.
- [ ] Commit made.

## Post-merge follow-ups (out of scope)

- Multimodal image input (uploading a screenshot for analysis) — deferred by user.
- Undo/redo via `editHistory` playback.
- Export RichGraph to JSON file (audit trail).
- Add `laneOrder` explicit control if lane ordering gets contested.
- Cost telemetry per LLM call (analyse vs edit).
