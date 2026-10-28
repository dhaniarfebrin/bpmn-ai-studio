# M1 Closed Alpha Implementation Plan

> **Status (2026-10-28): partly superseded.** The product owner chose bring-your-own-key for the alpha. Task 1 (trial proxy) and Task 2 (Trial provider) are cancelled and move to M2 as an option; there is no Cloudflare Access. Task 3 (feedback dialog and small-screen notice) is done. Task 4 (tester kit) and Task 5 (release gate) remain, without the trial-provider steps. Current scope: `docs/MILESTONES.md`, M1.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let 5–10 invited non-technical testers open a URL, generate and edit a diagram without their own API key, report feedback, and finish the five tester tasks in under 10 minutes.

**Architecture:** The static app stays as it is. A same-origin Cloudflare **Pages Function** proxies a **Trial** provider: an OpenAI-compatible endpoint holding a server-side DeepSeek key. It is gated by Cloudflare Access identity and capped per tester per day in KV. The app gains a `trial` provider that uses that endpoint without a key. Feedback goes through a dialog that copies a privacy-safe summary and opens the owner's form. A small-screen notice and a one-page Indonesian tester guide complete the alpha. This is the first server adapter for `ModelPort` in [AGENT-ARCHITECTURE.md](../../AGENT-ARCHITECTURE.md); nothing in the harness changes.

**Tech Stack:** Cloudflare Pages + Pages Functions + KV + Access, Web Crypto (RS256 JWT verification), React 19, Zustand, Vercel AI SDK v6 (`@ai-sdk/openai` chat), Vitest 5, Playwright.

**Spec:** [docs/MILESTONES.md](../../MILESTONES.md), section "M1 — Closed alpha" (decisions accepted 2026-10-28: DeepSeek trial key with a small daily cap per tester; image upload hidden for Trial; Google Form feedback; Indonesian UI by default for `id` browsers).

## Global Constraints

- No new runtime or dev dependencies. JWT verification uses Web Crypto; Functions get minimal local types instead of `@cloudflare/workers-types`.
- The trial key never reaches the browser. Functions never log keys, prompts, images or diagram content. KV stores only token counters keyed by date and identity.
- `public/_headers` CSP stays unchanged (`connect-src 'self' https:` already allows same-origin `/api/llm`).
- Every new user-visible string has an `en` and an `id` value in `src/i18n/en.ts` / `src/i18n/id.ts`, read through `t`/`useT`. English values used by E2E are fixed below.
- Key groups and insertion points (they keep parallel merges clean):
  - Task 2 adds `trial.*` keys immediately after the last `settings.*` key.
  - Task 3 adds `feedback.*` and `smallScreen.*` keys at the end of the object.
- Functions code lives in `functions/` and imports nothing from `src/`.
- The BYOK flow keeps working unchanged when the trial endpoint is absent (plain static deploy, `bun run dev` without a proxy).
- The guardrail "no required server" holds: the trial is optional and the app degrades to BYOK.
- A task is done only when `bun run build`, `bun run lint`, `bun run test` and the task's E2E spec pass on its slot ports.
- Commits: Conventional Commits; agents end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Touch only your task's **Files**; otherwise stop and report.

## Trial API contract (shared by Tasks 1 and 2)

| Request | Response |
|---|---|
| `GET /api/llm/status` | `200 {"available":true,"model":"deepseek-chat","dailyTokens":<int>,"remainingTokens":<int>}` · `401 {"available":false,"code":"trial_auth"}` · `503 {"available":false,"code":"trial_unavailable"}` |
| `POST /api/llm/v1/chat/completions` (OpenAI chat body) | Upstream DeepSeek response streamed through unchanged |

Errors from the chat endpoint use the shape `{"error":{"message":<English text>,"code":<code>}}`:

| Status | Code | When |
|---|---|---|
| 401 | `trial_auth` | No valid Access identity |
| 429 | `trial_quota` | The tester's daily cap is reached |
| 503 | `trial_unavailable` | No key configured, or the global daily budget is reached |
| 400 | `trial_bad_request` | Model not allowed, body over 1 MB, or the message contains an image part |

Request rules:
- Only `model: "deepseek-chat"` is accepted.
- `max_tokens` is clamped to 8192.
- `stream_options.include_usage` is forced to `true`.

Quota rules:
- The cap is `TRIAL_DAILY_TOKENS` per identity per UTC day; the global cap is `TRIAL_GLOBAL_DAILY_TOKENS`.
- The counter is incremented by the upstream `usage.total_tokens`. If usage is missing (e.g. the stream was aborted), it is incremented by `ceil(streamedBytes / 4)`.

## Execution Model

| Wave | Tasks | Mode |
|---|---|---|
| 1 | Task 1, Task 2, Task 3 | parallel (worktrees from the merged M0 head) |
| 2 | Task 4 | one agent (needs final UI labels) |
| 3 | Task 5 | product owner + coordinator (release gate) |

Use slot ports 4183/4331, 4193/4341 and 4203/4351, as in the M0 execution. The coordinator merges after each wave and runs the full gate.

## Review Focus

1. **A request with a forged `Cf-Access-Authenticated-User-Email` header and no valid JWT.** Expected: 401 `trial_auth`. Pinned in Task 1.
2. **A stream the client aborts halfway.** Expected: the tester is still charged the estimated tokens. Pinned in Task 1.
3. **A static deploy or dev server with no `/api/llm/status` (404, network error or more than 3 s).** Expected: the app silently offers the normal BYOK onboarding. Pinned in Task 2.
4. **The quota is reached mid-session.** Expected: a plain message with a path to Settings to use an own key; the diagram is unchanged. Pinned in Task 2.
5. **The feedback summary.** Expected: it never contains an API key, prompts or diagram content unless the tester ticks "Include my diagram". Pinned in Task 3.

---

### Task 1: Trial proxy (Pages Functions)

**Files:**
- Create: `functions/_lib/env.ts` (minimal `Env`, `KVNamespaceLike`, `PagesContext` types)
- Create: `functions/_lib/accessAuth.ts`
- Create: `functions/_lib/accessAuth.test.ts`
- Create: `functions/_lib/trialQuota.ts`
- Create: `functions/_lib/trialQuota.test.ts`
- Create: `functions/api/llm/status.ts`
- Create: `functions/api/llm/v1/chat/completions.ts`
- Create: `functions/api/llm/handlers.test.ts`
- Create: `tsconfig.functions.json` (lib `ES2022`, `WebWorker`; `types: []`; include `functions`)
- Modify: `tsconfig.json` (add the reference)
- Modify: `vitest.config.ts` (include `functions/**/*.test.ts`)
- Modify: `wrangler.toml`
- Modify: `DEPLOY.md` (Trial section)

**Interfaces:**
- Produces:
  - `interface Env { DEEPSEEK_API_KEY?: string; TRIAL_KV?: KVNamespaceLike; TRIAL_DAILY_TOKENS?: string; TRIAL_GLOBAL_DAILY_TOKENS?: string; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }`
  - `verifyAccessJwt(token: string | null, env: Env, fetchImpl?: typeof fetch): Promise<{ email: string } | null>`: RS256 against `https://${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`, checks `aud` includes `ACCESS_AUD`, checks `exp`/`nbf` with 60 s leeway, caches keys per isolate for 10 minutes
  - `usageKey(date: string, identity: string): string` → `usage:${date}:${identity.toLowerCase()}`; the global key uses identity `__global__`
  - `readUsage(kv, date, identity): Promise<number>`
  - `addUsage(kv, date, identity, tokens): Promise<void>` (expiration TTL 172800 s)
  - `onRequestGet` in `status.ts` and `onRequestPost` in `completions.ts` (Pages Functions signature)
- Identity comes **only** from `verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'))`. `Cf-Access-Authenticated-User-Email` is never trusted on its own.

- [ ] **Step 1: Write the failing tests.**
  - `accessAuth.test.ts`: generate an RSA key pair with `crypto.subtle` and serve the JWKS through a fake `fetchImpl`. A valid token → `{ email }`. A wrong `aud`, an expired token, a bad signature, a missing token, or a missing `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` → `null`.
  - `trialQuota.test.ts`: `usageKey('2026-10-28','Ana@X.com')` = `usage:2026-10-28:ana@x.com`; `addUsage` then `readUsage` round-trips with a fake KV (a `Map` plus a TTL record).
  - `handlers.test.ts` with a fake KV, a fake upstream `fetch` and a stubbed verifier:
    1. status → 200 with `remainingTokens`, or 503 when the key is missing.
    2. A forged email header without a JWT → 401 `trial_auth` (Review Focus 1).
    3. A non-`deepseek-chat` model, a body over 1 MB, or an `image_url` part → 400 `trial_bad_request`.
    4. Over the daily cap → 429 `trial_quota`; over the global cap → 503 `trial_unavailable`.
    5. A streamed response with a final `usage.total_tokens: 1234` → the counter grows by 1234.
    6. An upstream stream cut after 400 bytes with no usage → the counter grows by 100 (Review Focus 2).
    7. The upstream request carries `Authorization: Bearer <DEEPSEEK_API_KEY>`, `max_tokens ≤ 8192` and `stream_options.include_usage: true`; the client's `Authorization` header is not forwarded.
- [ ] **Step 2:** Run `npx vitest run functions`. Expected: FAIL.
- [ ] **Step 3:** Implement. Counting happens in a `TransformStream` that passes bytes through unchanged, watches SSE `data:` lines for `usage`, and calls `context.waitUntil(addUsage(...))` on flush or cancel. Counters are soft limits; add `// ponytail: KV is eventually consistent; a burst can overshoot the cap slightly; use a Durable Object if exact caps matter`.
- [ ] **Step 4:** `wrangler.toml`:
  - a `[[kv_namespaces]]` binding `TRIAL_KV` with id placeholder `REPLACE_WITH_KV_ID`;
  - `[vars]` with `TRIAL_DAILY_TOKENS = "60000"`, `TRIAL_GLOBAL_DAILY_TOKENS = "1500000"`, `ACCESS_TEAM_DOMAIN = ""`, `ACCESS_AUD = ""`.

  `DEPLOY.md` gets a "Trial provider" section covering:
  - creating the KV namespace;
  - `wrangler pages secret put DEEPSEEK_API_KEY`;
  - where to find the Access team domain and AUD tag;
  - how to change the caps;
  - how to verify (status call while signed in returns 200; signed out returns 401).
- [ ] **Step 5:** Run `bun run build && bun run lint && bun run test`. Expected: pass.
- [ ] **Step 6:** Commit with `feat(trial): Access-gated DeepSeek proxy with daily token caps`.

---

### Task 2: Trial provider in the app

**Files:**
- Create: `src/lib/providers/trial.ts`
- Create: `src/lib/trialStatus.ts`
- Create: `src/lib/trialStatus.test.ts`
- Create: `e2e/trial.spec.ts`
- Modify: `src/lib/providers/types.ts`, `src/lib/providers/index.ts`, `src/lib/providers/buildModelInstance.ts`
- Modify: `src/lib/providerErrors.ts` (+ its test)
- Modify: `src/store/useAppStore.ts` (+ its test)
- Modify: `src/components/SettingsModal.tsx`
- Modify: `src/App.tsx` (boot-time status check only)
- Modify: `src/i18n/en.ts`, `src/i18n/id.ts` (`trial.*` keys only)
- Modify: `e2e/mock-llm-server.mjs` (quota trigger only)

**Interfaces:**
- Consumes: the Trial API contract above.
- Produces:
  - `ProviderId` gains `'trial'`
  - `trialAdapter = { id: 'trial', name: 'Free trial', keyUrl: '', defaultModel: 'deepseek-chat', maxOutputTokens: 8192, supportsImages: false }`
  - `fetchTrialStatus(fetchImpl = fetch, timeoutMs = 3000): Promise<{ available: boolean; remainingTokens?: number; dailyTokens?: number }>`, which resolves `{ available: false }` on non-200, network error, invalid JSON or timeout and never throws
  - Store additions: `trialAvailable: boolean` (not persisted), `trialRemaining: number | null` (not persisted), `setTrialStatus(status)`
  - `computeConfigured('trial', …)` is `trialAvailable`
  - `buildModelInstance('trial', …)` returns `createOpenAI({ apiKey: 'trial', baseURL: \`${location.origin}/api/llm/v1\` }).chat(model)`

- [ ] **Step 1: Write the failing tests.**
  - `trialStatus.test.ts`: 200 JSON → available with numbers; 404, a rejected fetch, invalid JSON, or a never-resolving fetch past `timeoutMs` (fake timers) → `{ available: false }` (Review Focus 3).
  - `useAppStore.test.ts`, boot decision:
    - with no persisted provider choice and `setTrialStatus({ available: true })`, `provider` becomes `'trial'` and `isConfigured` is true;
    - with a persisted `deepseek` + key, the provider stays `deepseek`;
    - `setTrialStatus({ available: false })` while on `trial` leaves `isConfigured` false and the Settings flow opens as before.
  - `providerErrors.test.ts`: for provider name `Free trial`, status 429 → `Today's free trial limit is used up. Add your own API key in Settings to continue.`; status 401 → `Your trial session expired. Reload the page and sign in again.`. Both have Indonesian values.
- [ ] **Step 2:** Run the three test files. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - **Settings:**
    - shows `Free trial` first in the provider select only when `trialAvailable`;
    - while Trial is selected, hides the key/base-URL fields;
    - shows `Free trial: {remaining} of {daily} tokens left today` (Indonesian equivalent).
  - **`App.tsx`:** calls `fetchTrialStatus()` once at boot and passes the result to `setTrialStatus`.
  - **Image attach:** disabled for Trial through `supportsImages: false`; no extra code.
  - **Refresh:** `trialRemaining` is refreshed after each completed request by calling `fetchTrialStatus` again.
- [ ] **Step 4:** E2E wiring, per test and with no dev-server change.
  - In `e2e/trial.spec.ts`, use Playwright `page.route`:
    - `**/api/llm/status` is fulfilled with `{"available":true,"model":"deepseek-chat","dailyTokens":60000,"remainingTokens":59000}`;
    - `**/api/llm/v1/chat/completions` is forwarded with `route.fetch({ url: \`${MOCK_BASE_URL}/chat/completions\` })`.
  - Every other spec keeps getting the Vite SPA fallback (HTML) for `/api/llm/status`, so the trial is unavailable and nothing changes for them.
  - Mock server: a user message containing `mock-trial-quota` → 429 `{"error":{"message":"Daily trial limit reached.","code":"trial_quota"}}`.
- [ ] **Step 5: Write** `e2e/trial.spec.ts` with fresh storage (privacy acknowledged, no provider):
  - the Settings dialog does not open;
  - the prompt is enabled;
  - submitting a generate prompt renders a diagram through the trial path;
  - the attach-image button is disabled;
  - `mock-trial-quota` shows the quota sentence and leaves the stored graph unchanged (Review Focus 4).
- [ ] **Step 6:** Run the full checks and the full E2E. Expected: pass; existing specs are unaffected (they never see a trial).
- [ ] **Step 7:** Commit with `feat(trial): free trial provider with status check and quota messages`.

---

### Task 3: Feedback dialog and small-screen notice

**Files:**
- Create: `src/lib/feedbackSummary.ts`
- Create: `src/lib/feedbackSummary.test.ts`
- Create: `src/components/FeedbackDialog.tsx`
- Create: `src/components/SmallScreenNotice.tsx`
- Create: `src/components/SmallScreenNotice.test.tsx`
- Create: `e2e/feedback.spec.ts`
- Modify: `src/App.tsx` (render both; add the feedback button next to the diagrams/settings buttons)
- Modify: `src/i18n/en.ts`, `src/i18n/id.ts` (`feedback.*`, `smallScreen.*` keys at the end)
- Modify: `playwright.config.ts` (dev webServer `env: { VITE_FEEDBACK_URL: 'https://example.com/form' }` only)

**Interfaces:**
- Produces:
  - `buildFeedbackSummary(input: { message: string; includeDiagram: boolean; graph: RichGraph | null; diagnostics: DiagnosticEntry[]; locale: string; provider: string; userAgent: string; appVersion: string }): string`. The output is plain text:
    - the message;
    - the last 10 diagnostics as `level code/message` (details trimmed to 120 characters);
    - locale, provider id and user agent;
    - only when `includeDiagram`, the graph as `stripForEdit` JSON (capped at 20,000 characters with a truncation note).
  - The feedback URL is `import.meta.env.VITE_FEEDBACK_URL`. The button is hidden when it is unset.
  - `SmallScreenNotice` renders below 768 px width once per session (`sessionStorage` key `bpmn-studio.smallScreenDismissed`). It has a **Continue anyway** button.

- [ ] **Step 1: Write the failing tests.**
  - `feedbackSummary.test.ts`:
    - the output never contains an `apiKey` value seeded in the store, nor `sk-`-prefixed strings found in diagnostics details (redact `sk-[A-Za-z0-9_-]{8,}` → `sk-…`);
    - it excludes graph content when `includeDiagram` is false (Review Focus 5);
    - it includes the stripped graph when true;
    - it trims long details.
  - `SmallScreenNotice.test.tsx`: shown at 375 px; hidden at 1280 px; hidden after **Continue anyway** for the session.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement `FeedbackDialog` on `@/components/ui/dialog`:
  - a textarea `What happened?`;
  - a checkbox `Include my diagram (its names and steps)`;
  - a read-only preview of the summary;
  - **Copy and open form**, which copies the summary to the clipboard and opens `VITE_FEEDBACK_URL` in a new tab;
  - the button has `aria-label="Send feedback"`, with Indonesian values for all copy.
- [ ] **Step 4: Write** `e2e/feedback.spec.ts` (the dev server gets `VITE_FEEDBACK_URL` from `playwright.config.ts`):
  - opening the dialog shows a preview without diagram names until the box is ticked;
  - **Copy and open form** opens a popup to `https://example.com/form`;
  - existing specs keep passing with the extra header button.
- [ ] **Step 5:** Run the full checks and the full E2E. Expected: pass.
- [ ] **Step 6:** Commit with `feat(alpha): feedback dialog and small-screen notice`.

---

### Task 4: Tester kit and release checklist (Wave 2)

**Files:**
- Create: `docs/TESTER-GUIDE.id.md`
- Modify: `DEPLOY.md` (release check for the alpha)
- Modify: `docs/MILESTONES.md` (link the guide; mark M1 scope items implemented)

- [ ] **Step 1:** Write `TESTER-GUIDE.id.md` in plain Indonesian, one page:
  - what the app does in two sentences;
  - how to sign in (email PIN);
  - that the free trial has a daily limit;
  - the five tester tasks from MILESTONES (exact prompts);
  - what to do if something looks wrong (the **Kirim masukan** button);
  - the privacy note (text goes to DeepSeek; nothing is stored on our server except token counters; diagrams stay in your browser).

  Use the exact Indonesian UI labels from `src/i18n/id.ts`.
- [ ] **Step 2:** Extend the `DEPLOY.md` release check:
  - trial status 200 while signed in and 401 in a private window before sign-in;
  - generate via Trial;
  - the quota message after lowering `TRIAL_DAILY_TOKENS` to 1000 on a preview deployment;
  - feedback opens the form;
  - small-screen notice on a phone;
  - no CSP violations.
- [ ] **Step 3:** Commit with `docs(alpha): tester guide and release checklist`.

---

### Task 5: Release gate (product owner + coordinator)

- [ ] Owner: create the Pages project, the KV namespace, the `DEEPSEEK_API_KEY` secret, the Access application and policy (tester emails, one-time PIN), the Google Form, and `VITE_FEEDBACK_URL` as a Pages build variable.
- [ ] Owner: `LIVE_EVAL_KEY=<deepseek key> bun run eval:live`. All four concrete prompts pass.
- [ ] Coordinator: run the `DEPLOY.md` release check on the deployed URL with the owner signed in; record the results in `docs/MILESTONES.md`.
- [ ] Owner: invite 5–10 testers with `docs/TESTER-GUIDE.id.md`, and collect feedback for the M1 exit criteria.
