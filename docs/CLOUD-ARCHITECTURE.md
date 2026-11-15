# Cloud architecture (slice 1, with slice 2 prepared)

Status: agreed with the owner on 2026-11-14. Order and reasons: [FUTURE.md, Cloud phase](../FUTURE.md#cloud-phase-after-the-alpha-gate). The closed alpha (M1) opens after slice 1.

Slice 1 is a data service: login, a diagram saved and opened on another device, and a read-only share link. Slice 2 is a managed AI mode. Nothing here changes the rule that the user's API key never reaches our server.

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
- Slice 2: `ai_usage(user_id, day, requests, tokens)`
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
| Slice 2: `POST /ai/chat/completions`, `GET /ai/quota` | OpenAI-compatible streaming proxy to DeepSeek; quota |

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

## 9. Slice 2 hooks

- A `/v1/ai/*` module streams OpenAI-compatible requests to DeepSeek. The client gets one more provider ("Studio") that follows the `router` adapter pattern (`src/lib/providers/router.ts`).
- Quota per account from `ai_usage`, a global budget with a kill switch, and logs without prompt text. The DeepSeek key lives only in Secret Manager. The privacy dialog must say that prompts and diagram content pass through our server.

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
