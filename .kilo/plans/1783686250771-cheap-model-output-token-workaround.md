# Plan: Workaround output-token limits for cheap models

## Goal
Prevent truncated/incomplete LLM responses from failing silently. Add
(1) automatic continuation when a response is cut off by the token limit, and
(2) command-count batching so large diagrams are built across multiple requests.
Doable: yes. SDK already exposes truncation signal (`finishReason`), and the
app's JSON-commands output + live `[STATE]` re-extraction make state-diff
continuation natural.

## Key facts (verified in code)
- LLM call: `src/lib/llmTransport.ts` `streamLLMResponse` uses `streamText` with
  hardcoded `maxTokens: 8192`, consumes only `result.textStream`, never reads
  `finishReason`.
- `ai@^6` (`node_modules/ai/dist/index.d.ts`): `streamText` result exposes
  `finishReason: Promise<FinishReason>` and `text: Promise<string>`.
  `FinishReason = 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'other'`.
  `'length'` == truncated.
- Output kinds: JSON commands array (primary) or full BPMN XML (fallback),
  parsed in `src/lib/bpmnParser.ts` `parseAssistantOutput`.
- Current truncation handling is crude & lossy:
  - XML start w/o end -> `incomplete_xml` (error, no recovery).
  - Truncated JSON array -> `JSON.parse` throws -> `invalid_commands`
    "Malformed JSON" (all commands lost, no recovery).
- Consumer/orchestration: `src/features/chat/hooks/useChatLogic.ts` `onSubmit`
  drives the stream, parses output, applies via `applyCommands`
  (`src/lib/bpmnCommands.ts`), re-extracts state via `extractBpmnLogic`
  (`src/lib/bpmnSemantic.ts`), and already re-reads live `[STATE]` each turn.
- Command types & validation live in `bpmnParser.ts` (`isValidCommand`).
- System prompt: `src/lib/skill.ts` (already mandates JSON commands, warns XML
  truncates).

## Decisions (locked)
- Approach: BOTH continuation + upfront command-count batching.
- Truncation detected via `finishReason === 'length'`.
- Continuation = **state-diff re-request**: apply the complete commands already
  parsed, re-extract `[STATE]` from the modeler, then re-ask the model for the
  **remaining** commands. Loop until `finishReason === 'stop'` or **max 3 rounds**.
- XML fallback path: raw-concat stitch of partial + continuation, parse at end.
- Splitting granularity: command-count batches (~15-20 commands per apply pass),
  reusing the same continuation loop.
- No per-round user confirmation (auto, capped).

## Design notes / gaps to solve
1. **`finishReason` must be surfaced from the transport.** `StreamEvent`
   currently has no truncation info. Add a `finish` event carrying
   `finishReason` (and optionally accumulated `text` for the XML stitch path).
2. **Tolerant partial-JSON parse.** Parser is all-or-nothing. Add a helper that,
   given a truncated `[ {...}, {...}, {...<cut>` array text, extracts the array
   of *complete, valid* command objects (drop the trailing incomplete one).
   Keep the strict path for non-truncated output.
3. **Continuation prompt.** A short instruction appended for continuation turns:
   "Previous response was cut off. The [STATE] reflects commands already applied.
   Emit ONLY the remaining JSON commands to finish the request. Do not repeat
   commands for nodes already present." STATE re-extraction makes this
   self-correcting (already-applied nodes appear in STATE, so overlap is
   naturally avoided).
4. **Loop ownership.** Put the continuation/batch loop in `useChatLogic.onSubmit`
   (it owns the modeler, applyCommands, and STATE re-extraction). Transport stays
   a single-request streamer that also reports `finishReason`.
5. **Batch apply.** Apply parsed commands in chunks of N (~15) even within one
   round so partial progress is visible and STATE stays fresh; not strictly
   required for correctness but limits per-request work and keeps continuation
   diffs small.
6. **Termination + safety:** hard cap 3 continuation rounds; stop early if a
   round yields zero new valid commands (prevents no-progress loops); surface a
   clear `renderError` if still incomplete after the cap.

## Task list (ordered)

1. **Transport: expose finishReason.**
   - `src/lib/llmTransport.ts`: after the `for await (result.textStream)` loop,
     `await result.finishReason` and emit a terminal event:
     `{ type: 'finish', finishReason }`. Extend the `StreamEvent` union
     (`finishReason?: FinishReason`, import type from `ai`).
   - Optionally also expose accumulated text for the XML stitch path (or let the
     consumer accumulate deltas as it already does).

2. **Parser: tolerant partial-command extraction.**
   - `src/lib/bpmnParser.ts`: add exported helper
     `extractCompleteCommands(content: string): { commands: BpmnCommand[]; truncated: boolean }`
     that finds the JSON block (with or without closing ``` / `]`), parses
     progressively, and returns all leading valid `isValidCommand` objects,
     marking `truncated` when the array/object was cut off.
   - Keep `parseAssistantOutput` behavior for complete output; only use the
     tolerant path when `finishReason === 'length'` (or JSON.parse fails).

3. **Consumer: continuation + batch loop in `onSubmit`.**
   - `src/features/chat/hooks/useChatLogic.ts`:
     - Track `finishReason` from the new `finish` event.
     - Refactor the single stream consumption into a loop:
       `for (round = 0; round < 3; round++)`.
     - Per round: stream -> parse commands (tolerant if truncated) -> apply via
       `applyCommands` in chunks of ~15 -> re-run `extractBpmnLogic` -> rebuild
       `enrichedUserContent` with fresh `[STATE]`.
     - Continue only while `finishReason === 'length'` AND new valid commands > 0.
     - XML fallback branch: accumulate raw text across rounds, stitch, parse once
       when `finishReason === 'stop'` or cap reached.
     - After loop: run the existing auto-layout, push assistant message.
     - If still truncated after cap / no progress: set `renderError`
       (reuse the existing incomplete messaging) and set `lastFailedInput` so the
       existing Retry works.

4. **Continuation prompt string.**
   - `src/lib/skill.ts` (or a small constant near the transport): add a
     `CONTINUATION_HINT` appended to the user turn on rounds > 0 (see Design note 3).

5. **Config / knobs.**
   - Extract `MAX_CONTINUATION_ROUNDS = 3` and `COMMAND_BATCH_SIZE = 15` as named
     constants (top of `useChatLogic.ts` or a small `src/lib/llmLimits.ts`).
   - Keep `maxTokens: 8192` but make it a named constant; the loop is what
     handles overflow, not a larger cap.

## Edge cases to cover
- Truncation on the very first commands (0 complete parsed) -> still continue if
  round < cap; if repeated no-progress, stop and error.
- Truncated mid-JSON-string vs mid-object -> tolerant parser must drop the
  trailing partial object cleanly.
- XML fallback truncated across >1 round -> stitch, and if final stitch still has
  no closing `</definitions>`, keep existing `incomplete_xml` error.
- Model repeats already-applied commands on continuation -> STATE re-extraction +
  `applyCommands` failure reporting should absorb duplicates; verify duplicates
  don't corrupt layout (they currently report as failed commands, acceptable).
- `finishReason === 'content-filter' | 'error'` -> do NOT continue; surface error.

## Validation
- Add one runnable self-check (no framework), e.g. `src/lib/bpmnParser.test-ish`
  assert file or an inline `assert`-based script:
  - `extractCompleteCommands` on a hand-crafted truncated commands array returns
    only the complete objects and `truncated: true`.
  - On a complete array returns all objects and `truncated: false`.
- Manual: force truncation by temporarily lowering `maxTokens` (e.g. 256) and a
  prompt that needs many commands; confirm the loop continues, applies
  incrementally, and finishes without "Malformed JSON".
- Confirm normal (`finishReason === 'stop'`) responses take exactly one round
  (no behavior/perf regression).
- `npm run build` and `npm run lint` pass.

## Out of scope
- Model-driven phased planning protocol (explicit phases / `more:true`).
- Changing providers or adding new dependencies.
- Server-side proxying of API calls (still browser-direct).

## Implementation note
This plan requires source edits; switch to an implementation-capable agent to
execute it.
