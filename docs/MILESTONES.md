# Milestones

From prototype to something a non-technical person can try, then to an agent and a product. Each milestone has a goal, a scope (in / out), exit criteria and an owner for steps that need the product owner. Architecture terms (L1–L4, tiers) come from [AGENT-ARCHITECTURE.md](AGENT-ARCHITECTURE.md); the detailed backlog lives in [../FUTURE.md](../FUTURE.md).

## Overview

| Milestone | Goal | Audience | Status |
|---|---|---|---|
| **M0 — Hardened prototype** | Finish the current robustness and usability round | Developer | Done (merged to `main` 2026-10-28) |
| **M1 — Closed alpha (MVP)** | 5–10 invited non-technical testers sign in, create a real diagram without help, and open it on a second device | Invited testers | Not opened yet. v0.20.0 is live at `bpmn-ai-studio.pages.dev`; the alpha opens after cloud slice 1 (login, sync, share link), slice 2 (Studio AI) and the alpha gate below |
| **M2 — Open beta** | Anyone can try it safely; learn from usage at scale | Public | Planned |
| **M3 — Agent v1** | Harness extracted; tools + bounded agent loop | Public | Planned |
| **M4 — Brain v1** | Memory, skill registry, small RAG | Public | Planned |
| **M5 — Self-hosted** | A company runs it inside its network | First org customer | Planned |
| **M6 — Managed SaaS** | Teams sign up and pay | Teams | Planned |

2026-12-26: the cloud work is postponed. The local version (runs on the user's laptop, "Continue with ChatGPT" or an API key; [../local/README.md](../local/README.md)) comes first.

Rule: a milestone starts only when the previous one met its exit criteria. M3+ do not block M1/M2.

---

## M0 — Hardened prototype

**Goal:** the app is robust and understandable before anyone outside the team sees it.

**Scope:** the 2026-10-28 plan (`docs/superpowers/plans/2026-10-28-future-development.md`).
- Bug fixes D1–D5.
- Hybrid apply with verification.
- Request robustness.
- Workspace, image input, PNG export, backup.
- Plain-language messages, empty state with examples, multi-tab guard.
- English + Indonesian UI.

**Exit criteria:**
- [x] All plan tasks complete and the final whole-branch review is clean.
- [x] `bun run build`, `bun run lint`, `bun run test` and `npx playwright test` were green at the time (16 selfchecks, 181 Vitest, 67 E2E; current counts are in the [README](../README.md#testing)).
- [x] Branch merged to `main`.

The live provider check and `bun run eval:live` moved to the M1 release gate (see FUTURE.md, Deferred release gates).

---

## M1 — Closed alpha (the MVP)

**Goal:** a person who has never heard of BPMN opens a link, signs in with Google, describes a process in Indonesian or English, and ends with a diagram they can explain, edit, export, reopen on another device and share as a read-only link, without help, in under 10 minutes.

### In scope

Status as of 2026-11-26 (v0.20.0 live). The scope changed twice. On 2026-10-28 testers bring their own API key, so the Cloudflare Worker trial provider and the access gate left M1. On 2026-11-14 the owner decided that the alpha opens after cloud slice 1, with login, sync and a share link, and that the managed AI mode "Studio" is slice 2; on 2026-11-15 slice 2 moved before the alpha too (see Decisions; architecture in [CLOUD-ARCHITECTURE.md](CLOUD-ARCHITECTURE.md)). The cloud code is on `main` and is switched on only by `VITE_API_URL`; the current public release does not use it.

1. **A URL testers can open.** ✅ Done.
   - Cloudflare Pages builds the `release` branch and serves `https://bpmn-ai-studio.pages.dev`.
   - `main` is development and is not deployed. A change reaches testers only when `release` is fast-forwarded to `main` (see `DEPLOY.md`).
   - No Cloudflare Access: the URL is public, and each visitor pays only for their own key.
   - Link previews for WhatsApp and Telegram (Open Graph tags and a preview image) are live.
   - Owner: product owner (Cloudflare account).
2. **Testers use their own API key (BYOK stays).** ✅ Already supported.
   - Each tester enters a provider key in Settings; DeepSeek is the default and the cheapest tested path.
   - The key stays in that browser and is never sent to our server; prompts go directly to the provider.
   - The tester kit explains how to create a DeepSeek key and top up a small balance.
3. **Sign-in, sync and share link (cloud slice 1).** Built on `main`, not yet in a public release; to be rebuilt into the alpha build and checked before the alpha opens.
   - Optional Google sign-in. Diagrams (name, graph, forms, decisions, requirements-document sidecar) sync across devices. Chat, undo snapshots, settings and the API key stay on the device.
   - A conflicting save asks the user to keep the server version or keep theirs as a copy; there is no automatic merge.
   - A read-only share link opens without a login.
   - Without an account the app still works on local storage.
4. **Studio AI (cloud slice 2, managed mode).** Built on `main`; it also comes before the alpha (owner decision 2026-11-15).
   - A signed-in user chats on the app's own DeepSeek key, free with a quota of 20 messages per account per day and a global budget of $30 per month with a kill switch (confirmed by the owner 2026-11-17).
   - With Studio, prompts and diagram content pass through our server to DeepSeek. With your own key they go straight to your provider.
5. **A way to give feedback.** Code done; form pending.
   - A **Send feedback** button previews a plain-text report (message, recent diagnostics, locale, provider, browser; keys redacted), copies it and opens the form.
   - Diagram content is included only if the tester ticks a box.
   - The button appears once `VITE_FEEDBACK_URL` is set in Cloudflare (Production) and the deployment is retried. Owner: product owner (Google Form).
6. **Small-screen notice.** ✅ Done. Below 768 px: "Best on a laptop or desktop", with **Continue anyway**, once per session. No mobile editing work.
7. **Tester kit (Indonesian, one page).** Written (`docs/TESTER-KIT.id.md`, web version `public/docs/index.html`; the tester-kit Playwright run passed K0-K2 and T1-T6 on 2026-11-06). Left: the feedback form link (the kit still says `[LINK FORM: isi sebelum dibagikan]`), the owner's confirmation of task 6, and a rewrite for the login, sync, share link and Studio.
   - What the app does.
   - How to get a DeepSeek API key and add a small balance.
   - Five tasks to try (below).
   - How to send feedback.
   - The privacy note (with your own key, prompts go to the AI provider and the key stays in the browser; with Studio, prompts and diagram content pass through our server to DeepSeek; signing in syncs diagrams only).
8. **Release gate.** In progress. The evals and smokes must be rerun on the release that includes slices 1 and 2.
   - `bun run eval:live` passes on DeepSeek for the four concrete prompts. Done 2026-11-04 on DeepSeek flash: corpus 6/6 prompts without a semantic or layout issue. Rerun 2026-11-17 on v0.20.0: precision 10/10 steps, corpus 5/6 on the first run and 6/6 when the failing prompt was rerun alone (`eval/results/2026-11-17-*`).
   - `bun run eval:live` with a key also runs the eight precision scenarios (`eval/scenarios.json`). Run it once per model you want to compare, read `eval/results/<date>-<model>.md`, and tune the scenarios after the first run. Owner: product owner (needs an API key). Done 2026-11-04 on DeepSeek flash: precision 10/10 steps.
   - A smoke test of JSON mode on DeepSeek passes: generate, edit and ask a question, then check the diagnostics. A `JSON mode unsupported` entry means DeepSeek refused the option and the app fell back to plain text; record it. Owner: product owner (needs an API key). Partly done 2026-11-04: `JSON mode unsupported` 0 and schema retry 0 over the 19 calls of the two runs above; the diagnostics panel was not inspected.
   - A smoke test on the deployed URL in a private window passes: generate, edit, explain, undo/redo, export PNG, and no CSP errors in the console. Mostly done 2026-11-04 on v0.14.2 (`e2e/live/`, 8 of 8 keyed scenarios and the keyless smoke pass): generate, edit, Undo AI change, export BPMN/SVG/PNG with re-import, wrong-key error and no CSP errors. Not covered: explain and redo. The keyless smoke passed again on 2026-11-17; the keyed one was not rerun.
   - Cloudflare preview deployments are off, so only `release` is public.

Also delivered for M1 before inviting testers:
- **Maintainability split** of the largest modules (behavior-preserving; `docs/superpowers/plans/2026-10-28-module-split.md`).
- **Tester polish:** Import and Reset lock while the assistant works; creating a diagram on full storage shows a message; the model history keeps the image tag in English; Safari's "Load failed" shows the friendly network message.
- **Trust and precision round** (phases A–D, [plan](superpowers/plans/2026-10-28-trust-and-precision.md)): the assistant says so when nothing changed, highlights and names what it changed, changes only what was asked and keeps names the user edited, and asks when a request is ambiguous. It also adds a state invariant with heal, typed container ops with a scope freeze, six process templates that work without a key, round-trip property tests, a per-model precision eval and provider JSON mode. The defects it fixed and the limits it leaves are in [KNOWN-ISSUES.md](../KNOWN-ISSUES.md).

- **Proposed, owner decision pending (2026-11-07): the requirements document as a hand-over.** The SRS read as a journey (one card per step, user tasks with their form and field list), then analyst notes per step, then a spec pack a coding agent can read. Plan, phases and open decisions: [FUTURE.md](../FUTURE.md#requirements-document-round-2-the-srs-as-a-journey-analyst-notes-and-a-developer-handoff). Not part of the alpha gate unless the owner adds it.

- **Releases since the first tester version (v0.1.0, 2026-10-28), through v0.20.0** ([CHANGELOG.md](../CHANGELOG.md)). Later releases (v0.12.0 to v0.20.0, among them decisions stored in the `.bpmn` file, the requirements document, video walkthroughs and interview mode) are listed there; the items below stop at v0.11.0:
  - Camunda engine selector with placeholders, an engine Properties panel, a hint to pick Camunda 7 or 8, open groups and field help, and live **Engine checks** (v0.5.0 to v0.11.0).
  - A floating layout with one Assistant card (v0.6.0), safer ids and text handling (v0.6.2), and clear messages for exhausted provider credit (v0.6.3).
  - Forms for every User Task, with AI generation and a walkthrough (v0.7.0), selection as context (v0.8.0), screen and forms context for answers (v0.8.1), and forms created and edited from the chat, also in batches (v0.10.0, v0.10.1).
  - Decisions (DMN) with a Business Rule Task link and chat edits (v0.9.0), and output values for PRIORITY and OUTPUT ORDER tables (v0.10.1).
  - The assistant draws what it makes (v0.10.0) and a short answer to a form or decisions question keeps its route (v0.11.0).

### Tester tasks (the MVP's acceptance script)

1. "Buat proses pengajuan cuti karyawan" — use one of the example chips or your own words.
2. Add a step: "Tambahkan langkah verifikasi dokumen oleh HR sebelum persetujuan".
3. Ask a question: "Siapa yang menyetujui cuti lebih dari 5 hari?"
4. Undo the last AI change, then redo it.
5. Export the diagram as PNG and paste it into a document or chat.

6. (Proposed in the Indonesian kit, not yet confirmed by the owner.) Open the leave-request template, compare it with a written rule ("leave over 3 days also needs HR approval"), find the part that does not match and fix it through chat only. This is the stakeholder task of the alpha gate.

Cloud tasks (to confirm with the owner when the tester kit is rewritten): sign in with Google, open the same diagram on a second device, and send a read-only share link to someone. If Studio is on, also create a diagram without your own key.

Optional: 7. Upload a photo of a hand-drawn flow. This needs a model with image support (OpenAI, Claude, Gemini, or DeepSeek Flash per the owner decision of 2026-10-30, not yet confirmed with a live image run); the attach button is disabled for models without it, such as DeepSeek V4 Pro.

### Out of scope for M1

Agent loop, long-term memory, RAG, connectors, live co-editing, teams and shared projects, billing, mobile editing, analytics beyond the feedback form. Sign-in is Google only. A Claude Free, Pro or Max subscription login is not offered (Anthropic bars those tokens from third-party products).

### Exit criteria

The three numbers below are a draft and not confirmed by the owner (NOTES: "not decided yet"). They will also need a login and sync check.

- [ ] At least 5 non-technical testers attempted the five tasks (draft, not confirmed).
- [ ] ≥ 4 of 5 tasks succeed for ≥ 70% of testers without help (draft, not confirmed).
- [ ] Median time to the first diagram ≤ 3 minutes (draft, not confirmed).
- [ ] A tester who signs in sees the same diagram on a second device, and a share link opens read-only without a login.
- [ ] No data-loss report (lost diagram, lost chat, wrong diagram after switching).
- [ ] Feedback triaged into: bug, confusing copy, missing feature, quality of AI output.
- [ ] Testers report the cost of their own key as acceptable (typical session under the price of a coffee).

### Decisions for the product owner (M1)

Updated 2026-11-26. The 2026-10-28 choice of a simpler alpha was extended by the owner decisions of 2026-11-14 (cloud phase order, alpha after slice 1, managed AI), 2026-11-15 (slice 2 also before the alpha) and 2026-11-17 (Studio quota and monthly budget).

| Decision | Decision |
|---|---|
| API key for testers | **BYOK stays.** The browser calls the provider directly and the key is never sent to our server. The Worker-based trial provider was dropped on 2026-11-14 and replaced by Studio, a managed DeepSeek mode behind login with a daily quota per account (slice 2). |
| Login and sync | **Google sign-in only**, optional. Diagrams sync; chat, settings and the key do not. A share link opens without a login. A conflicting save asks the user; no auto merge. Backend in `api/` of this repo (Go API + Postgres). Confirmed 2026-11-14. |
| When the alpha opens | **After cloud slices 1 and 2**, not before (2026-11-14; slice 2 added 2026-11-15). The tester kit, privacy note and exit numbers must then cover the login. |
| Studio limits | 20 messages per account per day and a global budget of $30 per month, confirmed 2026-11-17. A daily cost ceiling per account (0.50 USD) and a 256 KB body limit are proposals, unmeasured (2026-11-17). |
| Access to the URL | **Public**, no Cloudflare Access. Cloud features need a Google login. Revisit if the link spreads beyond the testers. |
| Hosting | **Cloudflare Pages from the `release` branch**; `main` stays undeployed. |
| Image upload during the alpha | Available with models that support images (see `modelCatalog.ts`); disabled for the others |
| Feedback channel | Google Form, linked through `VITE_FEEDBACK_URL` |
| Tester language | Indonesian UI by default for `id` browsers |

---

## M2 — Open beta

**Goal:** remove the invitation wall safely and learn from more users.

**In scope:**
- **Optional trial provider** (moved from M1): only if M1 shows that creating an API key is the main reason testers drop out. A small Cloudflare Worker at `/api/llm/v1` forwards to DeepSeek with a server-held key, behind a Turnstile check, per-IP and per-browser daily caps, and a global daily budget with a friendly "trial is busy, use your own key" fallback. **Changed 2026-11-14:** the owner decided on a managed free mode (Studio) with a required login (quota per account) as slice 2 of the [Cloud phase](../FUTURE.md#cloud-phase-after-the-alpha-gate), on the Go API; the Worker + Turnstile sketch above is superseded. Slice 1 (login, sync, share link) comes first, and the closed alpha (M1) opens after it (owner decision 2026-11-14). The M1 text above already covers both slices.
- **Privacy page and terms**; an opt-in, anonymous usage counter (events only, never diagram content).
- **Template gallery.** Ten built-in templates already ship on the empty state (six from the trust and precision round, four Indonesian processes added later); M2 decides whether to grow the set further or add a gallery view.
- **Clarifying questions decision** for vague first prompts, using M1 feedback and the live eval's vague-prompt results. Clarifying questions for ambiguous edits of an existing diagram already ship.
- **Fixes** from M1 feedback; a refreshed tester kit as an in-app "How it works" page.

**Exit criteria:**
- [ ] 100+ distinct users.
- [ ] Trial spend within budget (only if the trial provider ships).
- [ ] Top 5 feedback issues fixed.
- [ ] No open P1 defect.

---

## M3 — Agent v1 (architecture Phase A + B)

**Goal:** the agent can take several steps on its own, safely.

**In scope:**
- Extract the harness from `useChatLogic.ts` into a framework-free `src/agent/` with the `HarnessEvent` stream.
- Expose graph operations, validators and explain as Zod-typed tools.
- A bounded agent loop: step cap, token budget, verifier after every step, human confirmation for destructive changes. The current pipeline remains the fallback.
- Per-step model routing: a cheap model for routing, a strong one for generation.

**Exit criteria:**
- [ ] The harness's tests run in Node without React or bpmn-js.
- [ ] The agent loop matches or beats the pipeline on the live eval.
- [ ] Differential and E2E suites green.

---

## M4 — Brain v1 (architecture Phase C)

**Goal:** the agent remembers how this user works and can use their documents.

**In scope:**
- Skill registry: versioned prompt modules with per-skill eval cases.
- Long-term memory: naming conventions, glossary, roles; explicit "remember this", plus a page to review and delete memories.
- A context builder with a token budget.
- Small in-browser RAG over uploaded SOP documents.

**Exit criteria:**
- [ ] Measured improvement on eval cases that depend on conventions.
- [ ] Memory is fully local and deletable.

---

## M5 — Self-hosted (architecture tier 1)

**Goal:** a company runs the product inside its own network.

**In scope:**
- One `docker compose`: static UI, harness API (same `src/agent/` package), database.
- Server adapters for model, storage and knowledge.
- SSO (OIDC), org key custody, team memory and RAG.
- Internal traces.

**Exit criteria:** one organization runs it in production for 30 days.

---

## M6 — Managed SaaS (architecture tier 2)

**Goal:** teams sign up and pay.

**In scope:**
- The M5 stack operated by us, plus tenancy, metering, quotas, billing, sharing and comments.
- Compliance basics: data retention, DPA, audit log.

**Exit criteria:** first paying team; unit economics positive at the trial-to-paid rate observed in M2.

---

## Why this order

- **M1 before M3.** Testing with real non-technical users tells us whether generation quality and the UX are good enough. Building an agent loop first risks perfecting the wrong thing.
- **BYOK stays; cloud is additive.** Using the app does not need an account: the optional cloud layer (Google sign-in, sync, share links) is on top of local storage, and a user's own key never reaches our server. Studio, the managed DeepSeek mode, exists because creating an API key may be the main barrier for lay testers; M1 measures that. It carries a cost and abuse risk, so it has a quota per account and a kill switch.
- **Self-hosted before SaaS.** It proves the server adapters without tenancy and billing.
