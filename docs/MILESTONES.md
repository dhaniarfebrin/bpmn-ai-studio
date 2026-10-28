# Milestones

From prototype to something a non-technical person can try, then to an agent and a product. Each milestone has a goal, a scope (in / out), exit criteria and an owner for steps that need the product owner. Architecture terms (L1–L4, tiers) come from [AGENT-ARCHITECTURE.md](AGENT-ARCHITECTURE.md); the detailed backlog lives in [../FUTURE.md](../FUTURE.md).

## Overview

| Milestone | Goal | Audience | Status |
|---|---|---|---|
| **M0 — Hardened prototype** | Finish the current robustness and usability round | Developer | Done (merged to `main` 2026-10-28) |
| **M1 — Closed alpha (MVP)** | 5–10 invited non-technical testers create a real diagram without help | Invited testers | Next |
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
- [x] `bun run build`, `bun run lint`, `bun run test` and `npx playwright test` are green (16 selfchecks, 181 Vitest, 67 E2E).
- [x] Branch merged to `main`.

The live provider check and `bun run eval:live` moved to the M1 release gate (see FUTURE.md, Deferred release gates).

---

## M1 — Closed alpha (the MVP)

**Goal:** a person who has never heard of BPMN opens a link, describes a process in Indonesian or English, and ends with a diagram they can explain, edit and export, without help, in under 10 minutes.

### In scope

1. **A URL testers can open.**
   - Activate Cloudflare Pages and Cloudflare Access (email one-time PIN) as described in `DEPLOY.md`.
   - Access limits the alpha to invited emails.
   - Owner: product owner (Cloudflare account).
2. **No API key needed to start: a trial provider.**
   - A tiny Cloudflare Worker exposes an OpenAI-compatible endpoint at the same origin (`/api/llm/v1`) and forwards to DeepSeek with a server-held key.
   - It accepts only requests that carry a valid Access identity.
   - It enforces a per-tester daily token cap (KV counter) and returns a plain message when the cap is reached.
   - The app gets a **Trial** provider preset: the existing Custom Router pointed at `/api/llm/v1`, model `deepseek-chat`, no key field. It is the default when the endpoint answers; BYOK stays available.
   - This is the first server adapter for `ModelPort` (tier 1 in the architecture), not a fork.
   - Owner of the key and budget: product owner.
3. **A way to give feedback.**
   - A **Send feedback** button opens a short form (Google Form or similar) with the diagnostics summary prefilled.
   - Diagram content is included only if the tester ticks a box.
4. **Small-screen notice.** On narrow screens: "Best on a laptop or desktop", with a "Continue anyway" option. No mobile editing work.
5. **Tester kit (Indonesian, one page).**
   - What the app does.
   - Five tasks to try (below).
   - How to send feedback.
   - The privacy note (prompts go to the AI provider).
6. **Release gate.**
   - `bun run eval:live` passes on DeepSeek for the four concrete prompts.
   - A smoke test on the deployed URL in a private window passes: generate, edit, explain, restore, export PNG, image upload.

### Tester tasks (the MVP's acceptance script)

1. "Buat proses pengajuan cuti karyawan" — use one of the example chips or your own words.
2. Add a step: "Tambahkan langkah verifikasi dokumen oleh HR sebelum persetujuan".
3. Ask a question: "Siapa yang menyetujui cuti lebih dari 5 hari?"
4. Undo the last AI change, then redo it.
5. Export the diagram as PNG and paste it into a document or chat.

Optional: 6. Upload a photo of a hand-drawn flow (with the Trial provider this needs a vision model; see Decisions).

### Out of scope for M1

Agent loop, long-term memory, RAG, connectors, sharing or collaboration, accounts, billing, mobile editing, analytics beyond the feedback form.

### Exit criteria

- [ ] At least 5 non-technical testers attempted the five tasks.
- [ ] ≥ 4 of 5 tasks succeed for ≥ 70% of testers without help.
- [ ] Median time to the first diagram ≤ 3 minutes.
- [ ] No data-loss report (lost diagram, lost chat, wrong diagram after switching).
- [ ] Feedback triaged into: bug, confusing copy, missing feature, quality of AI output.
- [ ] Trial cost per tester per day stays under the chosen cap.

### Decisions for the product owner (M1)

Decided 2026-10-28: the product owner accepted all defaults below.

| Decision | Decision (default) |
|---|---|
| Fund a trial key (who pays, daily cap per tester) | DeepSeek key with a small daily token cap per tester |
| Image upload during the alpha | Hidden for the Trial provider (DeepSeek chat is text-only); available with BYOK vision providers |
| Feedback channel | Google Form |
| Tester language | Indonesian UI by default for `id` browsers |

---

## M2 — Open beta

**Goal:** remove the invitation wall safely and learn from more users.

**In scope:**
- **Public access** with abuse protection: a Turnstile check before the Trial provider, per-IP and per-browser daily caps, a global daily budget with a friendly "trial is busy, use your own key" fallback.
- **Privacy page and terms**; an opt-in, anonymous usage counter (events only, never diagram content).
- **Template gallery** (5–10 common processes) as an extra starting point next to the example chips.
- **Clarifying questions decision**, using M1 feedback and the live eval's vague-prompt results.
- **Fixes** from M1 feedback; a refreshed tester kit as an in-app "How it works" page.

**Exit criteria:**
- [ ] 100+ distinct users.
- [ ] Trial spend within budget.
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
- **The trial provider is the smallest server we can add.** It removes the biggest barrier (no API key) and doubles as the first server adapter the architecture needs later.
- **Self-hosted before SaaS.** It proves the server adapters without tenancy and billing.
