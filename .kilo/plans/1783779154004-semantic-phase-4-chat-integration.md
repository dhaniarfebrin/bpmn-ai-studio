# Phase 4 — Chat Integration

**Parent plan**: `1783777737000-semantic-json-pipeline.md`
**Prerequisite**: Phase 3 merged.
**Branch**: `refactor/semantic-pipeline-phase-4`

## Goal

Wire the chat UI to the semantic pipeline. After this phase the app is fully functional again — new prompt creates a diagram, follow-up prompts edit it, chat shows only the `description` field.

## Prerequisites

- Phase 3 merged.
- `analyzeRichGraph` and `editRichGraph` working.
- Renderer working (`richGraphToRenderGraph` + `graphToXml`).
- Store has `richGraph` slot with localStorage persistence.

## Steps

### 4.1 Rewrite useChatLogic

Replace the stub in `src/features/chat/hooks/useChatLogic.ts` with the full semantic path.

**Key responsibilities:**
- Read `richGraph`, `setRichGraph`, `provider`, `apiKey`, `model` from store.
- On user submit:
  1. Push user message to `messages`.
  2. Set `isLoading = true`.
  3. If `richGraph === null`: call `analyzeRichGraph(prompt, modelToUse)`.
  4. Else: call `editRichGraph(richGraph, prompt, modelToUse)`.
  5. On success:
     - Convert to XML: `graphToXml(richGraphToRenderGraph(result))`.
     - `modeler.importXML(xml)`.
     - Save via `setRichGraph(result)`.
     - Push assistant message with `result.description` as both `display` and `payload`.
  6. On failure: push assistant message with error text, do NOT overwrite `richGraph`.
  7. Always clear `isLoading`.

**Reset flow:**
- Add a `resetDiagram()` function that calls `clearRichGraph()` + resets the modeler to blank XML.
- Wire this to the existing Reset button (or add one if missing).

**editHistory bookkeeping:**
- The LLM already writes `meta.editHistory` in the edit response.
- `setRichGraph` in Phase 1 enforces the 20-entry cap. Double-check the cap logic uses `.slice(-20)`.

### 4.2 Update chat message rendering

Verify `src/features/chat/` message renderer:
- The assistant message payload is the `description` string.
- No JSON is shown to the user, ever.
- The current chat renderer already shows `message.display` — no change needed if that's a plain string. Confirm no JSON/code-block fallback triggers.

### 4.3 Boot-time render from persisted state

On app mount (in `App.tsx` or the modeler component):
1. Read `richGraph` from store.
2. If present, immediately render it to the modeler on first mount.
3. If null, leave the modeler blank.

This restores the diagram after a page refresh.

### 4.4 Model selection guard

`analyzeRichGraph` and `editRichGraph` require a capable model. In `SettingsModal.tsx`:
- Keep existing model selection UI.
- Add a subtle note under the model select: "Semantic pipeline requires a model with strong JSON output (e.g. GPT-4o, Claude Opus, Gemini Pro)."

No code enforcement — just guidance.

## Files touched

**Modified:**
- `src/features/chat/hooks/useChatLogic.ts` — full rewrite from stub.
- `src/App.tsx` — boot-time render of persisted RichGraph.
- `src/features/chat/*` — verify assistant message shows `display` only (no JSON leak).
- `src/components/SettingsModal.tsx` — add model guidance note.

## Acceptance criteria

- `npx tsc --noEmit` passes.
- `bun run build` succeeds.
- Manual test flow works:
  1. Enter API key + model in Settings.
  2. Type: "Create a leave approval process with 3 lanes: Employee, HR, Manager."
  3. Chat shows a plain-English description. Modeler renders diagram.
  4. Type: "Add a rejection path from Manager back to Employee for revision."
  5. Diagram updates. Description updates.
  6. Reload page. Diagram persists (loaded from localStorage).
  7. Click Reset. Diagram clears, `bpmn-studio.richGraph.v1` key removed from localStorage.
- DevTools localStorage inspection shows `bpmn-studio.richGraph.v1` with valid JSON.
- `meta.editHistory` has entries after edits, capped at 20.

## Rollback

Single commit revert. Phase 3 state is functional (renderer + transport work standalone, chat stubbed).

## Commit message

```
feat(semantic): wire chat to analyzeRichGraph and editRichGraph

Phase 4 of semantic pipeline refactor.
- useChatLogic: single semantic path (analyze if empty state, else edit)
- Chat message body = richGraph.description only (never JSON)
- App boot: render persisted richGraph from localStorage on mount
- Reset button clears richGraph state + modeler
- SettingsModal: add note about capable-model requirement

App is fully functional again on the new pipeline.
```
