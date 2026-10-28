# Conversation context and prompt caching (P1 + P2)

Date: 2026-10-29. Branch: `feat/context` from `main` 99489ca.

## Why

Every model call is stateless: the system prompt, then one user message with `[STATE]` (the stripped current graph), `[HISTORY]` (the last five edit prompts, `historyBlock` in `src/lib/llmTransport.ts`) and the request. The graph is always current, so there is no stale context and the cost per turn stays flat. That design stays.

Measured on the six templates (10–14 elements): the stripped graph is about 850–1,100 tokens (about 80 tokens per element), the system prompt about 5–6k tokens, a whole request about 7–15k tokens. Context windows are not the limit.

Two gaps remain:

1. `[HISTORY]` holds user prompts only. The model never sees what happened (applied, declined, no change), nor its own explain answers and clarify questions. "OK, add that" after an explain answer, or a typed answer to a clarify question, has nothing to refer to.
2. The static system prompt (the largest part of the input) is re-sent on every call without deliberate caching. DeepSeek bills a cache hit at about 1/50 of a miss; OpenAI and Gemini cache automatically; Anthropic needs an explicit `cacheControl` breakpoint. The cost estimate ignores cached tokens, and it prices the whole session at the model selected now (KNOWN-ISSUES #19).

## P1 — Conversation history

- Build `[HISTORY]` from the persisted per-diagram chat (`chatHistoryStorage.ts`, up to 50 messages), not from `meta.editHistory`. Lines are `User: …` / `Assistant: …`, oldest first, whitespace collapsed, each cut to about 240 characters, filled newest first up to a character budget (about 2,000 characters), excluding the current request. Fall back to the edit-history prompts when the chat is empty.
- Each assistant message gets a model-facing `payload` that says what happened, while `display` stays as it is: applied edits carry the "Changed: …" summary, a declined review says it was not applied, a clarify carries the question and its options, an explain answer carries the (cut) answer.
- The block goes to the edit, ops-plan and explain calls, and a short tail (last two messages) to the router, so "yes, do that" routes to an edit.
- The `[HISTORY]` sentence in the system prompts changes to describe the conversation. The mock-LLM routing substrings stay byte-identical.

## P2 — Prompt caching and per-call cost

- Keep the system prompt byte-stable (no interpolated values) and first.
- Anthropic: mark the system prompt with an ephemeral `cacheControl` breakpoint through the AI SDK's supported provider options.
- Read cached input tokens from the AI SDK usage, keep them in the session totals, and log the cache-hit ratio per call to diagnostics.
- Price cached input at verified cache-read rates, and accumulate cost per call with that call's provider and model. This resolves KNOWN-ISSUES #19.

## Out of scope

Sending the full transcript, LLM-based auto-compaction, RAG over history, scoped state for large diagrams, per-diagram "notes for the AI" (P3, after tester feedback).

## Verification

Unit tests for the history builder (budget, order, truncation, fallback, clarify and declined lines), the payload wiring, the cache options per provider and the cost math. E2E: an explain answer followed by "add that" reaches the model with the answer in `[HISTORY]` (mock asserts the block). Full gate: build, lint, Vitest, selfchecks, Playwright.
