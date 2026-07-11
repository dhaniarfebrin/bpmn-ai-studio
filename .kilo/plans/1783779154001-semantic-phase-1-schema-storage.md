# Phase 1 — Schema, Storage, and Deletion

**Parent plan**: `1783777737000-semantic-json-pipeline.md`
**Branch**: `refactor/semantic-pipeline-phase-1`

## Goal

Establish the new `RichGraph` Zod schema, wire localStorage persistence into the Zustand store, and delete all Commands + Declarative pipeline code. After this phase the app **will not compile chat functionality** — that is expected. Phase 2/3/4 restore it on top of the new foundation.

## Prerequisites

- Clean `main` branch, no uncommitted changes.
- Parent plan reviewed and locked.

## Steps

### 1.1 Create RichGraph schema
Create `src/lib/richGraphSchema.ts` with the Zod schema from parent plan. Export types:
- `RichGraph`
- `RichElement`
- `RichFlow`
- `RichLane`
- `RichPool`
- `NodeType` (moved here from old `graphSchema.ts`)

### 1.2 Update Zustand store
Edit `src/store/useAppStore.ts`:
- Remove: `useNewPipeline`, `setUseNewPipeline`.
- Add: `richGraph: RichGraph | null`, `setRichGraph(g)`, `clearRichGraph()`.
- Add localStorage persistence:
  - Key: `bpmn-studio.richGraph.v1`
  - Load on store init (wrap initial state with `readFromStorage()`).
  - Save on every `setRichGraph` call.
  - On JSON parse failure or Zod validation failure, log warning and treat as null.
- `setRichGraph` enforces the `editHistory` cap: if `meta.editHistory.length > 20`, drop oldest.

### 1.3 Delete Commands pipeline files
Remove:
- `src/lib/bpmnCommands.ts`
- `src/lib/bpmnParser.ts`
- `src/lib/bpmnParser.selfcheck.ts`
- `src/lib/bpmnSemantic.ts`
- `src/lib/bpmnLayout.ts`

### 1.4 Delete Declarative pipeline files
Remove:
- `src/lib/graphExtract.ts`
- `src/lib/patchApply.ts`
- `src/lib/patchApply.selfcheck.ts`

### 1.5 Collapse old graphSchema
Edit `src/lib/graphSchema.ts`:
- Delete: `SideConnection`, `Node`, `Lane`, `Pool`, `FullGraph`, `PatchOp`, `PatchGraph`, `GraphResponse` — schemas and types.
- Delete: `NodeType` (already moved to `richGraphSchema.ts`).
- If file ends up empty, delete `src/lib/graphSchema.ts` entirely and update imports.

### 1.6 Remove pipeline toggle from Settings UI
Edit `src/components/SettingsModal.tsx`:
- Remove the "Use New Pipeline" switch and its `useNewPipeline`/`setUseNewPipeline` bindings.
- Leave everything else untouched.

### 1.7 Handle broken imports
After deletions, `llmTransport.ts`, `useChatLogic.ts`, `skill.ts` will have broken imports. Do NOT fix them here — Phase 3 and Phase 4 replace those files. Instead:
- Stub `useChatLogic.ts` to return `{ onSubmit: async () => {}, messages: [], isLoading: false }` so the app boots.
- Comment out or remove all imports of deleted symbols in `llmTransport.ts` and `skill.ts` — keep only `streamLLMResponse`, `extractJson`, `collectStream` in `llmTransport.ts`. Empty `skill.ts` or delete it (Phase 3 rewrites it).

## Files touched

**Created:**
- `src/lib/richGraphSchema.ts`

**Modified:**
- `src/store/useAppStore.ts`
- `src/components/SettingsModal.tsx`
- `src/lib/llmTransport.ts` (stripped down)
- `src/lib/skill.ts` (emptied)
- `src/features/chat/hooks/useChatLogic.ts` (stubbed)

**Deleted:**
- `src/lib/bpmnCommands.ts`
- `src/lib/bpmnParser.ts`
- `src/lib/bpmnParser.selfcheck.ts`
- `src/lib/bpmnSemantic.ts`
- `src/lib/bpmnLayout.ts`
- `src/lib/graphExtract.ts`
- `src/lib/patchApply.ts`
- `src/lib/patchApply.selfcheck.ts`
- `src/lib/graphSchema.ts` (if empty after collapse)

## Acceptance criteria

- `npx tsc --noEmit` passes.
- `bun run build` succeeds.
- App boots to a canvas with no chat functionality (empty stub).
- Settings modal opens with no "Use New Pipeline" toggle.
- No references to deleted files remain (`git grep bpmnCommands` etc. returns empty).

## Rollback

Single commit revert restores everything.

## Commit message

```
refactor: introduce RichGraph schema and remove old pipelines

Phase 1 of semantic pipeline refactor.
- Add RichGraph Zod schema (richGraphSchema.ts)
- Wire localStorage persistence in useAppStore
- Delete Commands pipeline (bpmnCommands/Parser/Semantic/Layout)
- Delete Declarative pipeline (graphExtract/patchApply)
- Collapse graphSchema.ts
- Remove pipeline toggle from Settings
- Stub useChatLogic pending Phase 4

Chat is intentionally non-functional until Phase 4.
```
