# Milestones

From prototype to something a non-technical person can try, then to an agent and a product. Each milestone has a goal, a scope (in / out), exit criteria and an owner for steps that need the product owner. Architecture terms (L1–L4, tiers) come from [AGENT-ARCHITECTURE.md](AGENT-ARCHITECTURE.md); the detailed backlog lives in [../FUTURE.md](../FUTURE.md).

## Overview

| Milestone | Goal | Audience | Status |
|---|---|---|---|
| **M0 — Hardened prototype** | Finish the current robustness and usability round | Developer | Done (merged to `main` 2026-10-28) |
| **M1 — Closed alpha (MVP)** | 5–10 invited non-technical testers create a real diagram without help | Invited testers | In progress (v0.11.0 live at `bpmn-ai-studio.pages.dev`) |
| **M2 — Open beta** | Anyone can try it safely; learn from usage at scale | Public | Planned |
| **M3 — Agent v1** | Harness extracted; tools + bounded agent loop | Public | Planned |
| **M4 — Brain v1** | Memory, skill registry, small RAG | Public | Planned |
| **M5 — Self-hosted** | A company runs it inside its network | First org customer | Planned |
| **M6 — Managed SaaS** | Teams sign up and pay | Teams | Planned |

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

**Goal:** a person who has never heard of BPMN opens a link, describes a process in Indonesian or English, and ends with a diagram they can explain, edit and export, without help, in under 10 minutes.

### In scope

Status as of 2026-11-02 (v0.11.0). The scope changed on 2026-10-28: testers bring their own API key, so the trial provider and the access gate are no longer part of M1 (see Decisions).

1. **A URL testers can open.** ✅ Done.
   - Cloudflare Pages builds the `release` branch and serves `https://bpmn-ai-studio.pages.dev`.
   - `main` is development and is not deployed. A change reaches testers only when `release` is fast-forwarded to `main` (see `DEPLOY.md`).
   - No Cloudflare Access: the URL is public, and each visitor pays only for their own key.
   - Link previews for WhatsApp and Telegram (Open Graph tags and a preview image) are live.
   - Owner: product owner (Cloudflare account).
2. **Testers use their own API key.** ✅ Already supported.
   - Each tester enters a provider key in Settings; DeepSeek is the default and the cheapest tested path.
   - The key stays in that browser; prompts go directly to the provider.
   - The tester kit explains how to create a DeepSeek key and top up a small balance.
3. **A way to give feedback.** Code done; form pending.
   - A **Send feedback** button previews a plain-text report (message, recent diagnostics, locale, provider, browser; keys redacted), copies it and opens the form.
   - Diagram content is included only if the tester ticks a box.
   - The button appears once `VITE_FEEDBACK_URL` is set in Cloudflare (Production) and the deployment is retried. Owner: product owner (Google Form).
4. **Small-screen notice.** ✅ Done. Below 768 px: "Best on a laptop or desktop", with **Continue anyway**, once per session. No mobile editing work.
5. **Tester kit (Indonesian, one page).** Written (`docs/TESTER-KIT.id.md`, web version `public/docs/index.html`; the tester-kit Playwright run passed K0-K2 and T1-T6 on 2026-11-06). Left: the feedback form link (the kit still says `[LINK FORM: isi sebelum dibagikan]`) and the owner's confirmation of task 6.
   - What the app does.
   - How to get a DeepSeek API key and add a small balance.
   - Five tasks to try (below).
   - How to send feedback.
   - The privacy note (prompts go to the AI provider; the key stays in the browser).
6. **Release gate.** In progress.
   - `bun run eval:live` passes on DeepSeek for the four concrete prompts. Done 2026-11-04 on DeepSeek flash: corpus 6/6 prompts without a semantic or layout issue.
   - `bun run eval:live` with a key also runs the eight precision scenarios (`eval/scenarios.json`). Run it once per model you want to compare, read `eval/results/<date>-<model>.md`, and tune the scenarios after the first run. Owner: product owner (needs an API key). Done 2026-11-04 on DeepSeek flash: precision 10/10 steps.
   - A smoke test of JSON mode on DeepSeek passes: generate, edit and ask a question, then check the diagnostics. A `JSON mode unsupported` entry means DeepSeek refused the option and the app fell back to plain text; record it. Owner: product owner (needs an API key). Partly done 2026-11-04: `JSON mode unsupported` 0 and schema retry 0 over the 19 calls of the two runs above; the diagnostics panel was not inspected.
   - A smoke test on the deployed URL in a private window passes: generate, edit, explain, undo/redo, export PNG, and no CSP errors in the console. Mostly done 2026-11-04 on v0.14.2 (`e2e/live/`, 8 of 8 keyed scenarios and the keyless smoke pass): generate, edit, Undo AI change, export BPMN/SVG/PNG with re-import, wrong-key error and no CSP errors. Not covered: explain and redo.
   - Cloudflare preview deployments are off, so only `release` is public.

Also delivered for M1 before inviting testers:
- **Maintainability split** of the largest modules (behavior-preserving; `docs/superpowers/plans/2026-10-28-module-split.md`).
- **Tester polish:** Import and Reset lock while the assistant works; creating a diagram on full storage shows a message; the model history keeps the image tag in English; Safari's "Load failed" shows the friendly network message.
- **Trust and precision round** (phases A–D, [plan](superpowers/plans/2026-10-28-trust-and-precision.md)): the assistant says so when nothing changed, highlights and names what it changed, changes only what was asked and keeps names the user edited, and asks when a request is ambiguous. It also adds a state invariant with heal, typed container ops with a scope freeze, six process templates that work without a key, round-trip property tests, a per-model precision eval and provider JSON mode. The defects it fixed and the limits it leaves are in [KNOWN-ISSUES.md](../KNOWN-ISSUES.md).

- **Proposed, owner decision pending (2026-11-07): the requirements document as a hand-over.** The SRS read as a journey (one card per step, user tasks with their form and field list), then analyst notes per step, then a spec pack a coding agent can read. Plan, phases and open decisions: [FUTURE.md](../FUTURE.md#requirements-document-round-2-the-srs-as-a-journey-analyst-notes-and-a-developer-handoff). Not part of the alpha gate unless the owner adds it.

- **Releases since the first tester version (v0.1.0, 2026-10-28), through v0.11.0** ([CHANGELOG.md](../CHANGELOG.md)):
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

Optional: 7. Upload a photo of a hand-drawn flow. This needs a model with image support (OpenAI, Claude, Gemini, or DeepSeek Flash per the owner decision of 2026-10-30, not yet confirmed with a live image run); the attach button is disabled for models without it, such as DeepSeek V4 Pro.

### Out of scope for M1

Agent loop, long-term memory, RAG, connectors, sharing or collaboration, accounts, billing, mobile editing, analytics beyond the feedback form.

### Exit criteria

- [ ] At least 5 non-technical testers attempted the five tasks.
- [ ] ≥ 4 of 5 tasks succeed for ≥ 70% of testers without help.
- [ ] Median time to the first diagram ≤ 3 minutes.
- [ ] No data-loss report (lost diagram, lost chat, wrong diagram after switching).
- [ ] Feedback triaged into: bug, confusing copy, missing feature, quality of AI output.
- [ ] Testers report the cost of their own key as acceptable (typical session under the price of a coffee).

### Decisions for the product owner (M1)

Updated 2026-10-28. The first set of defaults was replaced after the product owner chose a simpler alpha.

| Decision | Decision |
|---|---|
| API key for testers | **Testers bring their own key** (BYOK). No shared trial key, no server proxy, no usage caps. The trial provider moves to M2 as an option. |
| Access to the URL | **Public**, no Cloudflare Access. Revisit if the link spreads beyond the testers. |
| Hosting | **Cloudflare Pages from the `release` branch**; `main` stays undeployed. |
| Image upload during the alpha | Available with models that support images (see `modelCatalog.ts`); disabled for the others |
| Feedback channel | Google Form, linked through `VITE_FEEDBACK_URL` |
| Tester language | Indonesian UI by default for `id` browsers |

---

## M2 — Open beta

**Goal:** remove the invitation wall safely and learn from more users.

**In scope:**
- **Optional trial provider** (moved from M1): only if M1 shows that creating an API key is the main reason testers drop out. A small Cloudflare Worker at `/api/llm/v1` forwards to DeepSeek with a server-held key, behind a Turnstile check, per-IP and per-browser daily caps, and a global daily budget with a friendly "trial is busy, use your own key" fallback. **Changed 2026-11-14:** the owner decided on a managed free mode with a required login (quota per account) as slice 2 of the [Cloud phase](../FUTURE.md#cloud-phase-after-the-alpha-gate), on the Go API; the Worker + Turnstile sketch above is superseded. Slice 1 (login, sync, share link) comes first, and the closed alpha (M1) opens after it (owner decision 2026-11-14), so the M1 text above describes the alpha without a login until it is rewritten for slice 1.
- **Privacy page and terms**; an opt-in, anonymous usage counter (events only, never diagram content).
- **Template gallery.** Six built-in templates already ship on the empty state (trust and precision round); M2 decides whether to grow the set (5–10 common processes) or add a gallery view.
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
- **BYOK first, trial provider only if needed.** The alpha needs no server to use: the optional cloud layer (sign-in, sync, share links) is additive and the app works without it. M1 measures whether creating an API key is really the barrier; only then is the trial provider (the first server adapter the architecture needs later) worth its cost and abuse risk.
- **Self-hosted before SaaS.** It proves the server adapters without tenancy and billing.
