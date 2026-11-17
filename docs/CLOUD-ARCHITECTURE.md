# Cloud architecture (slice 1 and slice 2)

Status: agreed with the owner on 2026-11-14. Order and reasons: [FUTURE.md, Cloud phase](../FUTURE.md#cloud-phase-after-the-alpha-gate). The closed alpha (M1) opens after slice 1.

Slice 1 is a data service: login, a diagram saved and opened on another device, and a read-only share link. Slice 2 is a managed AI mode ("Studio"): a signed-in user chats on the app's own DeepSeek key. A user's own API key still never reaches our server; with Studio, prompts and diagram content do pass through it.

## 1. System

```
Browser (SPA, Cloudflare Pages)            Go API (Cloud Run)            Postgres (Neon)
 ├ UI and all logic (TypeScript)  ──HTTPS──► /v1/me, /v1/diagrams,  ─────► users, diagrams, shares
 ├ localStorage = primary store     Bearer   /v1/shares (public)            (slice 2: ai_usage)
 ├ SyncEngine (new, optional)       JWT      /v1/ai/* (slice 2) ──► DeepSeek
 └ LLM calls straight to the                 JWT checked via JWKS ◄── OIDC provider
   provider (bring your own key)
```

- **Local first.** Local storage stays the source of truth; the cloud is a sync layer on top. Without an account the app works as it does today.
- **Cloud is optional per build.** With `VITE_API_URL` unset no cloud UI is shown (same pattern as `VITE_FEEDBACK_URL`), so existing e2e specs and a no-backend build are unaffected.
- **No business logic moves.** Layout, requirements document, video and the walkers stay in the client (TypeScript). The server treats a diagram as opaque JSON with a size cap and a schema version, and never parses BPMN.

## 2. What is synced

| Synced | Stays on the device |
|---|---|
| name, RichGraph, forms, decisions (DMN), requirements-document sidecar | chat, undo snapshots, canvas draft, diagnostics, settings and the API key |

- Chat stays local (owner decision, 2026-11-14): it holds the user's prompts and need not pass through the server in slice 1.
- Payload: the per-diagram entry of the workspace backup (`src/lib/workspace.ts`, `exportWorkspace`), built without the chat member. Settings and key are never in a backup (`docs/INTERNALS.md`, Storage keys).
- Limits (proposed, not measured): 1 MB per document, 200 diagrams per account. A small diagram is about 25 KB (KNOWN-ISSUES #4).

## 3. Data model

- `users(id, sub unique, email, created_at, deleted_at)`
- `diagrams(id, user_id, client_id, name, rev, schema_version, doc jsonb, updated_at, deleted_at)`, unique on `(user_id, client_id)`
- `shares(id, diagram_id, token_hash unique, created_at, expires_at, revoked_at)`; the token itself is never stored
- Slice 2 (migration `0003_ai_usage.sql`): `ai_messages(user_id, message_id, day, calls, cost_micro, created_at)`, one row per chat message, and `ai_usage(user_id, day, messages, calls, input_tokens, cached_tokens, output_tokens, cost_micro)`, one row per account and day. Cost is in micro-USD, computed server side.
- Every query is scoped by `user_id` from the token. Row Level Security as a second layer is not evaluated yet.

## 4. API (all under `/v1`, JWT unless noted)

| Route | Purpose |
|---|---|
| `GET /healthz` (no auth) | liveness |
| `GET /me`, `POST /me/export`, `DELETE /me` | profile, data export, delete the account with a cascade |
| `GET /diagrams?since=<cursor>` | list changed diagrams (metadata and `rev`) |
| `GET /diagrams/{clientId}` | one document |
| `PUT /diagrams/{clientId}` with `If-Match: <rev>` | save; `409` with the server document on a mismatch |
| `DELETE /diagrams/{clientId}` | tombstone |
| `POST /diagrams/{clientId}/shares`, `DELETE /shares/{id}` | create or revoke a share link (optional expiry) |
| `GET /shares/{token}` (no auth) | the shared document, read only |
| `POST /ai/chat/completions` | OpenAI-compatible streaming proxy to DeepSeek. The client sends `X-Studio-Message: <uuid>` once per chat message. Errors: `400 bad_message_id`, `429 quota_exceeded` (over 20 messages today, or the account's cost today at `AI_USER_DAILY_BUDGET_USD`), `429 message_call_cap` (over 12 calls for one message), `429 too_many_requests` (3 calls in flight), `503 budget_exhausted` (month cost at the budget, or `AI_ENABLED=false`), `503 ai_unavailable` (no key configured) |
| `GET /ai/quota` | `{limit, used, remaining}` for today; the UI counter reads it, never a client constant |

The contract is an OpenAPI file in `api/`; the client validates responses at the boundary.

## 5. Sync protocol

- A save sends the base `rev`; the server increments it when it matches. A mismatch returns `409` and the server document.
- **No automatic merge** (owner decision): the client offers "use the server version" or "keep mine as a copy". A BPMN graph cannot be merged safely, and one person rarely edits on two devices at once.
- Background sync: a diagram marked dirty (`touchDiagram`, `workspace.ts:182`) is pushed after about 3 s; pull on start and when the tab regains focus. A deleted diagram is a tombstone.
- First login never overwrites: local diagrams are uploaded as new entries and server diagrams are pulled, like `importWorkspace` ("never overwrites").
- The per-diagram sync state (`rev`, dirty flag) is a new per-diagram store: it must be cleared in `clearDiagramStorage()` or named in the KEPT list of its unit test (NOTES.md, 2026-11-04 gotcha).

## 6. Share link

- `POST .../shares` returns a 128-bit random token; the link is `/s/<token>`. It shows the latest synced revision, not a frozen copy, and the owner can revoke it at any time.
- **Viewable without a login** (owner decision). Only the owner needs an account.
- The viewer runs the shared document through the same validation as a file import (`normalizeRichGraph` and the import checks): a shared document is untrusted input.
- It needs one client route, `/s/:token`. The router was deferred in NOTES.md until deep links were wanted; this is that case. A single path route is enough, not a full router.
- Responses carry `noindex` and `Referrer-Policy: no-referrer`; the endpoint is rate limited per client IP (in memory, per process). Behind a reverse proxy such as Cloud Run set `TRUSTED_PROXY_HOPS` (default 0 counts the TCP peer, so all callers would share one limit); the n-th entry from the right of `X-Forwarded-For` is used.

## 7. Authentication

- Sign in with Google only (owner decision). Provider: Firebase Authentication / Identity Platform (owner agreed). The SPA runs Authorization Code with PKCE or the provider's SDK flow and keeps the access token in memory. The API checks `iss`, `aud`, `exp` and the signature against a cached JWKS, and creates the local user on the first valid token (`sub`).
- The provider is configuration (issuer, audience, JWKS URL), so it can be replaced without code changes.
- The SPA (`pages.dev`) and the API (`run.app`) are different origins: CORS allows the explicit app origin only. The CSP already allows `connect-src https:` (`public/_headers`).
- **To verify before building:** the provider's free tier and that its tokens validate through JWKS as assumed here. Read the official pricing and docs pages.

## 8. Code layout

- **Backend** in `api/` of this repo: Go, pgx, SQL migrations, `httpx` and `store` packages as in `latih-seleksi`. One change can touch the contract and its client together.
- **Client** in `src/lib/cloud/` (`authClient`, `apiClient`, `syncEngine`) and `src/features/cloud/` (sign-in, sync status, share dialog, viewer page).
- `.agent-kit/bin/check.sh` has no Go rule yet; add it, plus a CI job for Go filtered by path.
- **Deploy:** Pages from `release` as now; the API on Cloud Run, the database on Neon, secrets in Secret Manager. Region and free-tier numbers are unverified (Cloud Run needs a Google billing account).

## 9. Slice 2: managed AI (Studio)

- `api/internal/ai` streams OpenAI-compatible requests to DeepSeek and flushes per chunk (it extends the write deadline per chunk, because the server's 15 s `WriteTimeout` would cut a stream). The server pins the model (`deepseek-flash`), `thinking: disabled`, `max_tokens` up to 8192 and `stream_options.include_usage`; the body is limited to 256 KB. The request body is rebuilt from an allowlist (`messages`, `temperature`, `top_p`, `frequency_penalty`, `presence_penalty`, `stop`, `seed`, `response_format`); `n`, `tools`, `logit_bias` and the rest are dropped. Only streaming is served: a body with `stream` not true gets `400 stream_required` and takes no quota (the client only uses `streamText`).
- The unit is a chat message, not a provider call: one message fans out into router, classifier, edit and repair calls. A new `X-Studio-Message` id takes 1 of 20 messages per account per day (the day is Asia/Jakarta); further calls with the same id are free up to 12. A feature call with no chat message (video narration) gets a fresh id and counts as one message. The claim locks the `users` row, like `store/diagrams.go`. Refund: when the provider call fails before any byte reached the client (transport error, timeout, non-2xx), the claim is undone in one transaction on a context that survives a client disconnect (a message this call created is deleted and the day count decremented only while its `calls` is 1, under the same row lock; if a concurrent repeat call already raised `calls`, the refund only decrements `calls` and the message stays charged; a repeat call gives back its call. `Record` re-creates a message row that was refunded meanwhile, as charged), so a retry with the same id works. A stream that already sent bytes and then breaks stays charged. Claiming a new message also deletes that account's `ai_messages` rows older than 7 days; `ai_usage` is the aggregate and stays.
- Budget: the month's cost (from the usage chunk; an aborted stream without usage is charged an estimate, never 0) at `AI_MONTHLY_BUDGET_USD` (default 30), or `AI_ENABLED=false`, gives `503 budget_exhausted` for everyone. The DeepSeek key lives only in the env `DEEPSEEK_API_KEY` (Secret Manager). Logs hold request id, user id, message id, status, tokens and cost; never prompt text or the key. Per account, `AI_USER_DAILY_BUDGET_USD` (default 0.50, an unmeasured proposal) is checked in `Claim` under the row lock: when today's `ai_usage.cost_micro` is at or over it, the call gets `429 quota_exceeded` before any upstream call. The in-flight cap (3 per user) is held in memory per replica, so with `--max-instances 2` the effective cap is up to 6. The budget check is read-then-admit, not atomic: the overshoot is bounded by in-flight cap (3) x users x cost per call, which is acceptable for $30.
- Client: provider id `studio` (`src/lib/providers/studio.ts`), not in the BYOK picker, usable when the cloud is on. One custom `fetch` (`src/lib/studio/studioFetch.ts`) adds the Firebase token, the message id (`useChatLogic` creates one id per submission with `newStudioMessageId()` and every chat model call passes it as `studioMessageId`; `streamLLMResponse` hands it to the fetch, and a call without one gets a fresh id) and thinking off. `src/lib` may not import features, so `getCloud()` registers the API URL and token getter with `setStudioSource`. With the cloud on and no key the store defaults to Studio; the limit alert has a button that opens the own-key wizard.
- Privacy copy says: with Studio AI, prompts and diagram content pass through our server; with your own key they go straight to your provider.

## 10. Tests

- Go: tests against a real Postgres through docker compose (as `latih-seleksi`).
- Client: most e2e specs use a mock API server (pattern of `e2e/mock-llm-server.mjs`); one smoke test on the full stack.

## 11. Decisions

| # | Decision | Status |
|---|---|---|
| A | A share link opens without a login | confirmed 2026-11-14 |
| B | Chat is not synced in slice 1 | confirmed |
| C | Conflicts: `409`, the user chooses, no auto merge | confirmed |
| D | Backend in `api/` of this repo | confirmed |
| E | Firebase Authentication / Identity Platform | confirmed; pricing and JWKS fit unverified |
| F | Google sign-in only | confirmed |
| - | Stack Go + Postgres, Cloud Run + Neon | assumed (from `latih-seleksi`) |
| - | Limits (1 MB, 200 diagrams, 3 s push delay) | proposed, not measured |
