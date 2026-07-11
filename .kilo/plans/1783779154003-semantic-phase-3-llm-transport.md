# Phase 3 — LLM Prompts and Transport

**Parent plan**: `1783777737000-semantic-json-pipeline.md`
**Prerequisite**: Phase 2 merged.
**Branch**: `refactor/semantic-pipeline-phase-3`

## Goal

Wire the LLM boundary for the semantic pipeline: two new system prompts (analyze + edit) and two new transport functions (`analyzeRichGraph`, `editRichGraph`). Both return a fully-validated `RichGraph`.

## Prerequisites

- Phase 2 merged.
- `RichGraph` schema stable.
- Deterministic renderer working.

## Steps

### 3.1 Author `RICH_GRAPH_ANALYZE_PROMPT`

New export in `src/lib/skill.ts`. English-only. Structure:

1. **Role**: "You are a BPMN 2.0 process analyst."
2. **Task**: From a natural-language description, output a single JSON object matching the RichGraph schema.
3. **Schema documentation**:
   - Enumerate every field with type and example.
   - Mark `description` field: "user-facing summary, always in English, 1-3 sentences."
   - Mark `meta.editHistory`: "always start as empty array `[]` for a new diagram."
   - Mark `meta.originalPrompt`: "copy the user prompt verbatim."
   - Mark `meta.createdAt` / `meta.updatedAt`: "current UTC ISO 8601 timestamp."
4. **Element attribute guidance** (per node type):
   - `bpmn:UserTask` → set `assignee`, `inputs`, `outputs`, `duration`.
   - `bpmn:ServiceTask` → set `system`, `inputs`, `outputs`.
   - `bpmn:StartEvent` / `bpmn:EndEvent` → set `trigger`.
   - `bpmn:ExclusiveGateway` / `bpmn:ParallelGateway` → set `condition`, `branches`.
5. **Coordinate rules**: identical to the existing `GRAPH_SYSTEM_PROMPT` (grid integers, spacing 3, lane y-rule).
6. **Output rules**:
   - Output ONLY the raw JSON object. No markdown fences, no prose.
   - Use snake_case flow kinds: `sequence`, `message`.
   - All ids must be strings, unique across elements + flows + lanes.

### 3.2 Author `RICH_GRAPH_EDIT_PROMPT`

New export in `src/lib/skill.ts`. English-only. Structure:

1. **Role**: "You are a BPMN 2.0 process editor."
2. **Input format**:
   ```
   [STATE]
   {current RichGraph JSON}

   [REQ]
   {user edit request}
   ```
3. **Task**: Return the FULL updated RichGraph. Not a patch, not a diff.
4. **Rules**:
   - Preserve existing element ids that are unchanged.
   - Generate new ids only for genuinely new elements.
   - Update `meta.updatedAt` to current UTC ISO 8601.
   - Append a new entry to `meta.editHistory`:
     ```json
     { "timestamp": "<now>", "prompt": "<user prompt>", "summary": "<1-line change summary>" }
     ```
   - Update `description` to reflect the new state (not the diff).
   - Reuse layout coordinates for unchanged elements. Only assign new coords for added/moved elements.
5. **Output rules**: same as analyze prompt — raw JSON only, no fences.

### 3.3 Refactor transport

Edit `src/lib/llmTransport.ts`:

**Keep unchanged**:
- `streamLLMResponse` (streaming generator)
- `extractJson` (fence stripping)
- `collectStream` (drain streaming to string)
- `StreamEvent` type

**Delete**:
- `preprocessGraph`
- `parseGraphResponse`
- `coerceConn`
- `OP_MAP`, `normalizeOp`, `normalizeNode`
- `generateGraph`
- `RETRY_HINT` (replaced by new one below)

**Add**:

```ts
const ANALYZE_RETRY_HINT = 'Your last response failed schema validation. Output ONLY the raw JSON object matching the RichGraph schema — no fences, no prose.';

async function parseRichGraph(text: string): Promise<RichGraph> {
  const json = extractJson(text);
  const raw = JSON.parse(json);
  return RichGraph.parse(raw);
}

export async function analyzeRichGraph(
  prompt: string,
  customModel?: string,
): Promise<RichGraph> {
  const messages: UIMessage[] = [{ role: 'user', content: prompt }];
  const text = await collectStream(messages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
  try {
    return await parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: ANALYZE_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}

export async function editRichGraph(
  current: RichGraph,
  prompt: string,
  customModel?: string,
): Promise<RichGraph> {
  const content = `[STATE]\n${JSON.stringify(current)}\n\n[REQ]\n${prompt}`;
  const messages: UIMessage[] = [{ role: 'user', content }];
  const text = await collectStream(messages, RICH_GRAPH_EDIT_PROMPT, customModel);
  try {
    return await parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: ANALYZE_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_EDIT_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}
```

Import prompts from `./skill`.

### 3.4 Small transport selfcheck

Create `src/lib/llmTransport.selfcheck.ts`. Test `extractJson` and `parseRichGraph` in isolation (no live LLM calls):

1. Fenced input `\`\`\`json\n{...}\n\`\`\`` → `extractJson` strips fences.
2. Prose + JSON → `extractJson` finds the outermost `{...}`.
3. Valid RichGraph JSON string → `parseRichGraph` returns typed object.
4. Invalid RichGraph JSON → throws Zod error.

`parseRichGraph` needs to be exported (or dropped into the selfcheck as a copy). Prefer exporting for testability.

## Files touched

**Modified:**
- `src/lib/skill.ts` — remove old prompts (already emptied in Phase 1), add two new ones.
- `src/lib/llmTransport.ts` — swap graph functions for RichGraph functions.

**Created:**
- `src/lib/llmTransport.selfcheck.ts`

## Acceptance criteria

- `npx tsc --noEmit` passes.
- `npx tsx src/lib/llmTransport.selfcheck.ts` passes.
- No references to deleted transport symbols (`generateGraph`, `preprocessGraph`, etc.) in the codebase.
- Manual smoke test (optional, requires API key): call `analyzeRichGraph("Create a simple leave approval process with 3 tasks")` and log the resulting RichGraph JSON. Verify schema validity.

## Rollback

Single commit revert. Phase 2 state remains functional (renderer works, chat still stubbed).

## Commit message

```
feat(semantic): analyzeRichGraph and editRichGraph transport

Phase 3 of semantic pipeline refactor.
- Add RICH_GRAPH_ANALYZE_PROMPT and RICH_GRAPH_EDIT_PROMPT (English-only)
- Add analyzeRichGraph(prompt) and editRichGraph(current, prompt)
- Reuse streamLLMResponse + collectStream + extractJson
- Single retry on Zod validation failure
- Remove deprecated generateGraph / preprocessGraph / patchOp normalization
- Add llmTransport.selfcheck for extractJson and parseRichGraph
```
