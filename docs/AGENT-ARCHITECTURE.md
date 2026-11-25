# Agent Architecture

The reference model for growing BPMN AI Studio from a browser tool into an agent product and, later, a SaaS. Every new feature names the layer it belongs to and respects that layer's contract. Status reflects the app at v0.11.0 (2026-11-02), including forms, decisions (DMN), selection and screen context, and the technical Properties panel. How a request flows through the code today is in [INTERNALS.md](INTERNALS.md).

## 1. North star

A user describes, uploads or edits a business process in their own words. An agent turns it into a correct, readable BPMN diagram, explains it, keeps improving it with the user, and remembers the user's conventions. It runs locally with the user's own key (BYOK) today. The same agent must later run behind a server for teams, without being rewritten.

## 2. The layer model

Four vertical layers and two cross-cutting planes.

```
┌─────────────────────────────────────────────────────────────┐
│  Platform plane — UI shell, identity, tenancy, storage sync, │
│  billing, sharing, deployment                                │
├─────────────────────────────────────────────────────────────┤
│  L4  Brain        skills · memory · knowledge/RAG · context  │
│  L2  Harness      router · planner/agent loop · gates ·      │
│                   human-in-the-loop · transactions           │
│  L3  Tools & Env  domain model · compiler · validators ·     │
│                   canvas actuator · import/export · connectors│
│  L1  Model        providers · transport · structured output  │
├─────────────────────────────────────────────────────────────┤
│  Trust & Quality plane — evals, tests, observability,        │
│  safety, privacy                                              │
└─────────────────────────────────────────────────────────────┘
```

| Layer | One-line role | Analogy |
|---|---|---|
| **L1 Model** | Turns text (and images) into text. Interchangeable and untrusted. | The engine |
| **L2 Harness** | Decides what to ask, in which order, checks every answer, and owns the transaction. The only layer that talks to L1. | The driver |
| **L3 Tools & Environment** | Everything that reads or changes the world deterministically: the RichGraph domain model, compiler, layout, validators, canvas, files, external systems. | The hands and the world |
| **L4 Brain** | What the agent knows and remembers: skills (prompts), domain knowledge, memories, retrieved documents. A context builder packs it under a token budget. | The memory and expertise |

The "unknown" third layer in the usual LLM / Harness / ? / Brain framing is **L3 Tools & Environment**, the action space. A robust agent is mostly this layer. The model proposes; deterministic tools execute and verify.

### Why this split

- **Robustness.** The untrusted part (L1) is fenced by deterministic parts (L3) and an explicit judge (L2 gates). The model never owns coordinates, never writes XML and never mutates the canvas directly.
- **Efficiency.** L4 sends only what a step needs (stripped state, last N requests, relevant snippets). L3 does cheap work locally instead of spending tokens.
- **Portability.** L2–L4 must not depend on React or bpmn-js. The canvas is just one L3 actuator behind an interface, so the same harness can run in the browser (BYOK) or on a server (SaaS).

## 3. Layer contracts

Dependency direction: Platform → L2 → (L1, L3, L4). L1, L3 and L4 never call each other. L2 never imports UI code; it emits events the UI answers.

```ts
// L1 — one port, provider-agnostic
interface ModelPort {
  stream(req: { system: string; messages: UIMessage[]; model: string; signal?: AbortSignal }):
    AsyncIterable<{ type: 'delta'; text: string } | { type: 'finish'; usage: UsageTotals }>;
}

// L3 — deterministic tools with typed input
interface Tool<I, O> {
  name: string;
  input: ZodType<I>;          // validated before run
  run(input: I): Promise<O>;  // no LLM calls inside
}

// L4 — what the harness asks the brain for
interface ContextPack {
  skill: SkillId;             // which prompt module, versioned
  system: string;
  state: RichGraph;           // stripped
  history: string[];          // recent requests
  memory: MemoryItem[];       // conventions, glossary, preferences
  retrieved: Snippet[];       // RAG results
  budgetTokens: number;
}

// L2 — the harness emits events; the UI (or a server API) answers them
type HarnessEvent =
  | { type: 'progress'; label: string; elements?: number }
  | { type: 'confirm'; request: ConfirmRequest }   // human-in-the-loop
  | { type: 'result'; graph: RichGraph; summary: string }
  | { type: 'answer'; text: string }
  | { type: 'error'; message: string; diagnostic: string };
```

Rules that keep the split robust:

1. **L1 is replaceable.** Swapping a provider touches only `src/lib/providers/*`.
2. **L3 is pure or transactional.** Tools are deterministic, unit-tested without a model, and every canvas mutation is verifiable and reversible.
3. **L2 owns retries, budgets and stop conditions.** No unbounded loops: every loop has a step cap, a timeout, and a verifier after each step.
4. **L4 is data, not code paths.** Skills, memories and knowledge are versioned data that the context builder packs; adding knowledge never needs a harness change.
5. **Every fallback is recorded** in diagnostics with a code (today: `incremental-*`, `Schema retry`, `Truncation retry`, `Auto-fixed`).

## 4. Deployment modes

| Mode | Where L2–L4 run | Keys | State | Status |
|---|---|---|---|---|
| **Local BYOK** (today) | Browser | User's key in localStorage | IndexedDB per diagram (localStorage fallback) | Shipping |
| **Self-hosted** | Org-run server harness (same package) or browser harness + org server for keys, memory, RAG | Org key on the server | Org database | Not started (needs Phase A) |
| **Managed SaaS** | Server harness (same package), browser keeps the canvas actuator | Server-held keys, metered | Multi-tenant DB | Not started (needs Phase A, then self-hosted) |

Design rule: build the harness once, as a framework-free module, and run it in both places. Do not fork a "server version".

### 4.1 Can this architecture be built frontend-only or self-hosted?

**Short answer: yes, for both.**
- **Frontend-only** carries every layer for a single user, including an agent loop, long-term memory and small-scale RAG.
- **Self-hosted** carries everything a team needs except billing.
- **Managed SaaS** is the self-hosted stack, operated by us, plus tenancy and billing.

The difference between the modes is never the agent's logic. It is only **where three ports point**:

| Port | Frontend-only | Self-hosted / SaaS |
|---|---|---|
| `ModelPort` | Browser calls the provider with the user's key | Browser calls our server; the server holds the keys |
| `StoragePort` (graphs, chats, memory) | localStorage / IndexedDB | Server database (SQLite/Postgres) |
| `KnowledgePort` (RAG index) | In-browser index (IndexedDB + cosine search) | Server index (e.g. Postgres + pgvector) |

Feasibility per component (✅ full · ⚠️ works with limits · ❌ not possible):

| Component | Frontend-only (static site, BYOK) | Self-hosted (org runs Docker: static UI + small API + DB) | Managed SaaS |
|---|---|---|---|
| **L1** Provider calls | ✅ direct; Anthropic needs its browser-access header, some proxies need CORS | ✅ via server proxy | ✅ |
| L1 Key safety | ⚠️ key lives in the user's browser (fine for one person, not for a team) | ✅ org key in the server, never in the browser | ✅ vault + per-tenant keys |
| L1 Budgets / caps | ⚠️ soft, client-side only | ✅ enforced on the server | ✅ metered |
| L1 Prompt caching | ⚠️ provider-side caching works when the provider supports it from the browser | ✅ | ✅ |
| **L2** Harness, agent loop, gates, transactions | ✅ runs in the tab | ✅ same package on the server, or still in the browser | ✅ |
| L2 Long or background jobs (batch import, scheduled re-checks) | ❌ stops when the tab closes | ✅ worker / queue | ✅ |
| **L3** Domain model, compiler, layout, validators, canvas | ✅ already browser-native | ✅ (canvas stays in the browser) | ✅ |
| L3 External connectors (Jira, Confluence, Camunda, Drive) | ⚠️ only OAuth-PKCE + CORS-friendly APIs (e.g. Google Drive); no stored secrets | ✅ server keeps the secrets | ✅ |
| **L4** Skills, short-term memory | ✅ | ✅ | ✅ |
| L4 Long-term memory (conventions, glossary) | ✅ IndexedDB, per browser | ✅ per user and shared per team | ✅ |
| L4 RAG over the user's own documents | ⚠️ in-browser parsing (pdf.js) + provider embeddings + brute-force search; fine up to ~10k chunks | ✅ server index, shared, any size | ✅ |
| L4 Team knowledge, process library | ❌ (only via exported files) | ✅ | ✅ |
| **Trust** Tests, differential suite, live eval | ✅ | ✅ | ✅ |
| Trust Runtime traces / telemetry | ⚠️ local only, opt-in export | ✅ internal | ✅ |
| **Platform** Multi-device sync | ⚠️ only via export/backup, or the user's own cloud through OAuth | ✅ | ✅ |
| Platform Auth / SSO, sharing, comments, audit | ❌ | ✅ (OIDC / SSO) | ✅ |
| Platform Billing, multi-tenant isolation | ❌ | — (not needed for one org) | ✅ |

What each mode is good for:

- **Frontend-only (tier 0, today).**
  - For: individuals, demos and privacy-sensitive users. Nothing leaves the browser except the call to the chosen provider.
  - Ceiling: one person, one browser, no shared knowledge, no background work, and the key sits in the browser.
- **Self-hosted (tier 1).**
  - For: companies whose process diagrams are confidential (BPMN often describes internal operations).
  - What they get: data and keys stay inside their network, team memory and RAG, SSO, and connectors.
  - Shape: one `docker compose` with the static UI, a small harness API (same `src/agent/` package) and a database.
  - Ceiling: the customer runs operations; there is no billing.
- **Managed SaaS (tier 2).** The tier 1 stack operated by us, plus tenancy, metering, billing and compliance.

**Decision:** local-first, self-hostable, SaaS-optional.
- The current guardrail ("no required server") stays true for tier 0.
- Tiers 1 and 2 are adapters behind the same ports, never a fork.
- This makes Phase A (extract the harness) the single most valuable step: it is what lets one codebase serve all three tiers.

**Rabbit holes for this decision:**
- Do not build tier 2 before tier 1 has a real user. Self-hosted proves the server adapters without billing or tenancy work.
- Do not put embeddings in the browser with a local model (transformers.js, ~30+ MB) until provider embeddings are proven insufficient.

## 5. Status per layer

Legend: ✅ robust (tested, fallbacks, used in production paths) · 🟢 implemented (works, known gaps are minor) · 🟡 partial · ⬜ not started · ⛔ parked (needs a backend or a product decision).

### L1 Model

| Component | Code | Status | Gap / next step |
|---|---|---|---|
| Provider adapters (OpenAI, Anthropic, Gemini, DeepSeek, router) | `src/lib/providers/*`, `providerModels.ts` | ✅ | — |
| Transport: streaming, idle/max timeouts, 429/5xx/529 retry, abort | `llmTransport.ts` (`streamLLMResponse`), `llmLimits.ts` | ✅ | A 429 that reports exhausted quota is not retried by the app; the SDK still retries it twice |
| Error normalization to plain language | `providerErrors.ts` | 🟢 | Exhausted-quota 429, Gemini 400 for a bad key and a low-credit 400 map to plain messages; any 404 reads as "model not available"; wording matches come from recollection, not live responses |
| Multimodal input (images) | `llmTransport.ts` (`analyzeRichGraphFromImage`) | 🟢 | Downscaled to 1568 px JPEG before sending; `modelCatalog.ts` lists DeepSeek Flash as image-capable (owner decision 2026-10-30, no live image run yet) and DeepSeek V4 Pro as not |
| Structured output | `richGraphParse.ts`, `providers/jsonMode.ts`, schema/truncation retries | 🟡 | Native JSON mode for OpenAI-style providers and Gemini, with a per-session fallback when a model rejects it; Anthropic and router stay prompt-JSON. No schema or tool mode. Retry diagnostics carry provider and model: measure per provider before adopting more |
| Per-step model routing (cheap classifier, strong generator) | — | ⬜ | Every call uses the selected model |
| Usage and cost accounting | `usage.ts`, `modelPricing.ts`, store `lastUsage` / `sessionTokens` / `sessionCost` | 🟡 | Tokens, plus a session cost estimate for models with a verified price (an upper estimate for DeepSeek); no budget caps; see KNOWN-ISSUES #19 |
| Prompt caching | — | ⬜ | Worth it on the server (static system prompts) |
| Key custody | store (`bpmn-ai-storage`) | 🟡 local / ⛔ SaaS | Server vault and proxy needed for SaaS |

### L2 Harness

| Component | Code | Status | Gap / next step |
|---|---|---|---|
| Task router (talk / modify / generate / image) | `runModel.ts`, `determineIntent` | 🟢 | Question-shaped prompts go through the classifier when the router gate stays closed; fine |
| Router (`bpmn` / `dmn` / `both` / `form`, and `talk` / `modify`) with a code gate | `routing/decisionSignals.ts`, `routing/formSignals.ts`, `routing/routeRequest.ts`, `routeModelRequest`, `runModel.ts` | 🟢 | A pre-check without a model call decides whether to ask (a decision or form signal, an open workspace, a selected Business Rule Task, or a sticky follow-up); one JSON router call replaces the classifier when it opens, and a failed call falls back to a diagram edit. Live (DeepSeek flash): decisions 21 of 23 correct after two prompt rounds, gate precision 90% and recall 100% on 44 prompts; forms routing has its own live suite; other providers not run |
| Sticky route (a short answer continues the form or decisions turn) | `routing/stickyRoute.ts`, `conversationContext.ts` (`stickyRouteOf`, `stampRoute`) | 🟢 | Only the next user turn, at most 120 characters and 16 words, and not a clear diagram edit (edit verb plus diagram noun); `e2e/sticky-route.spec.ts` and a key-gated live check |
| Forms path (create drafts, edit fields by typed ops) | `submit/applyForms.ts`, `submit/formBatches.ts`, `submit/formTargets.ts`, `lib/forms/formEdit*.ts` | 🟢 | All-or-nothing apply, one schema retry and one correction turn; batches of up to 5 forms, at most 20 per request; live on DeepSeek flash only; see KNOWN-ISSUES #22 |
| Two-commit chain (process, then its decisions) with an offer fallback | `chainDecisions.ts`, `applyDecisions.ts`, `DmnHost.tsx` | 🟢 | 3 of 3 live; the second commit failing keeps the process and offers the tables again |
| Fixed pipeline: ops plan → full edit → one bounded repair | `llmTransport.ts`, `richGraphOps.ts`, `repairIfInvalid` in `runModel.ts` | 🟢 | Pipeline, not a model-driven loop |
| Verification gates: schema, semantic, layout, post-apply semantic | `richGraphSchema.ts`, `semanticValidate.ts`, `layoutValidate.ts`, `applyVerify.ts` | ✅ | — |
| Transactions and recovery: snapshots, restore/redo, rollback, kill switch | `graphSnapshotStorage.ts`, `useChatLogic`, `applyVerify.ts`; forms and decisions have their own restore points | ✅ | — |
| Cancellation, timeouts, single in-flight request, multi-tab guard | `useChatLogic`, `llmTransport`, `tabSync.ts` | ✅ | Diagram switch during an in-flight request is a narrow residual race |
| Human-in-the-loop (structural review, replace/discard confirms, form draft Apply / Discard, clarify buttons) | `ConfirmDialog`, `requestConfirmation`, `FormsHost.tsx` | 🟢 | Coupled to React; should become a `confirm` harness event |
| Context builder (stripped state, `[HISTORY]`, `[SELECTION]`, answer-only `[SCREEN]`, `[FORMS]`, `[DECISIONS]`) | `richGraphStrip.ts`, `historyBlock`, `conversationContext.ts`, `selectionContext.ts`, `screenContext.ts`, `forms/formChatContext.ts`, `dmn/dmnChatContext.ts` | 🟡 | `[HISTORY]` is capped at about 2,000 characters; no token budget or summarization for very large graphs |
| **Harness portability** (framework-free, runs on a server) | logic lives in `useChatLogic.ts` (about 640 lines) and the React-free steps in `src/features/chat/submit/` | 🟡 | **Biggest blocker** for an agent loop and SaaS: extract into `src/agent/` |
| Agent loop (multi-step, model chooses tools, observe → act → verify) | — | ⬜ | Needs Phase A and B |
| Clarifying questions for vague prompts | — | ⬜ | Deferred until the live eval shows vague-prompt failure rates; an ambiguous edit of an existing diagram already asks, with buttons (ops path, `richGraphOps.ts`) |

### L3 Tools & Environment

| Component | Code | Status | Gap / next step |
|---|---|---|---|
| Domain model (RichGraph schema + normalize) | `richGraphSchema.ts`, `richGraphNormalize.ts`, `graphSchema.ts` | ✅ | — |
| Deterministic compiler and layout | `richGraphToRender.ts`, `graphToXml.ts`, `autoLayout.ts`, `layout.worker.ts`, `layoutValidate.ts` | ✅ | Forked engine in `src/lib/layoutEngine/`, gated by the layout quality corpus |
| Canvas actuator (hybrid incremental apply + verification, reveal of AI changes) | `applyGraphOps.ts`, `incrementalPlacement.ts`, `canvasSync.ts`, `features/bpmn/reveal/`, `lib/motion/` | ✅ | Differential suite guards both paths; the reveal is cosmetic and skippable |
| Import / export (.bpmn, SVG, PNG, workspace backup) | `bpmnImport.ts`, `BpmnCanvas.tsx`, `exportPng.ts`, `workspace.ts` | 🟢 | Imported DI is recomputed; the diagram itself has no PDF export |
| Requirements document (PRD / SRS: derive, compose, Markdown, DOCX, PDF via the print dialog, sidecar in the backup) | `src/lib/reqdoc/*`, `src/features/reqdoc/*` (`docx` loaded lazily) | 🟢 | Deterministic from graph, forms and decisions; PDF only through the browser print dialog; no chat entry, HTML export, form images or document history yet (FUTURE.md) |
| Analysis tools (semantic checks, explain) | `semanticValidate.ts`, explain skill | 🟡 | No best-practice lint, no path or KPI analysis |
| Typed tool interface for the model | `GraphOp` protocol (`graphDiff.ts`, `richGraphOps.ts`) | 🟡 | The ops JSON protocol is the seed; expose it as Zod-typed tools |
| Workspace storage (multi-diagram) | `workspace.ts` + scoped storage modules | 🟢 local / ⛔ SaaS | IndexedDB (localStorage fallback); server copy through the cloud layer |
| Decisions (DMN): model, link, validation, workspace | `src/lib/dmn/*`, `src/features/dmn/*` (dmn-js 18, dmn-moddle, FEEL lint) | 🟢 | Typed ops applied headless, per-engine target, Business Rule Task link, `validate:dmn`; no deploy or evaluation, no cross-diagram library; see KNOWN-ISSUES #23 |
| Forms (model, generate, chat edit ops, walkthrough, storage) | `src/lib/forms/*`, `src/features/forms/*` | 🟢 | One form per User Task, stored beside the graph; Export > BPMN + forms (.zip) writes Camunda Forms `.form` files and links them (`formDefinition` on C8, `formRef` on C7) in a copy of the XML; not yet proven on a real engine; measured on DeepSeek only |
| Engine target, placeholders and engine checks | `engineTarget.ts`, `enginePlaceholders.ts`, `src/lib/engineLint/*`, `src/features/bpmn/panelConfig.ts` | 🟢 | Camunda 7 and 8; lint rules 7.20 to 7.24 and 8.6 to 8.11; no deploy; limits in KNOWN-ISSUES #24 |
| External connectors (Camunda/Zeebe deploy, Jira, Confluence, Drive) | — | ⬜ | Add one only with a target user; the Docker smoke (`scripts/smoke/`) deploys fixtures by hand, not from the app |

### L4 Brain

| Component | Code | Status | Gap / next step |
|---|---|---|---|
| Skills (analyze, edit, ops, explain, repair, intent, image, route) | `skill.ts` | 🟡 | One file of strings: no versioning, no registry; the route and decision skills have a live eval (`eval/dmn.json`, `eval/routing.json`), the others only the precision scenarios and the guardrail cases |
| Form skills (generate, edit ops) | `src/lib/forms/formSkill.ts`, `formEditSkill.ts` | 🟢 | Live evals `eval/forms.json` and `eval/formEdit.json`; generation first reply valid 94.7% over 57 calls on DeepSeek, every case complete after at most one retry |
| Requirements narrative skill (summary, goals, scope, NFR notes as drafts) | `src/lib/reqdoc/ai/reqdocSkill.ts`, `reqdocTransport.ts`, `reqdocCheck.ts` | 🟡 | JSON mode, one retry, refs and number guard, Apply or Discard by the user; mock e2e and a dry eval (`eval/reqdoc.json`) pass, the live run with a key has not been done |
| Decision skill (typed ops over a JSON view) | `src/lib/dmn/dmnSkill.ts`, `dmnTransport.ts` | 🟢 | Static prompt per engine, one schema retry, one correction turn; first-reply validity 11 of 11 live on one model |
| Domain knowledge (BPMN rules) | embedded in prompts and `semanticValidate.ts` | 🟡 | Not retrievable or extensible as data |
| Working memory (current graph) | store `richGraph`, stripped state in prompts | ✅ | — |
| Short-term memory (chat 50, edit history 20, `[HISTORY]` about 2,000 characters, canvas selection as `[SELECTION]`) | `chatHistoryStorage.ts`, `meta.editHistory`, `conversationContext.ts`, `selectionContext.ts` | 🟢 | Local only |
| Language and persona | answer-in-user-language prompts (`skill.ts`), English and Indonesian UI (`src/i18n/{en,id,index,locale}.ts`; locale auto-detected from the browser, persisted, switch in Settings) | 🟢 | A few messages stay English in the Indonesian UI (listed under Parked minors in FUTURE.md) and the Properties panel labels are English only (KNOWN-ISSUES #24); no persona or per-user tone |
| Long-term memory (naming conventions, glossary, roles, preferences) | — | ⬜ | Start local (IndexedDB), explicit "remember this" |
| Workspace memory (reuse across diagrams, shared sub-processes) | — | ⬜ | Workspace exists but is never used as context |
| RAG (SOP documents, templates, process library) | — | ⬜ | Small client-side index is possible; server index for teams |
| Learning loop from corrections | signals exist (manual reconciliation, discarded reviews, diagnostics) | ⬜ | Turn signals into memories and eval cases, not fine-tuning |

### Trust & Quality plane

| Component | Code | Status | Gap / next step |
|---|---|---|---|
| Deterministic E2E with mock LLM | `e2e/*.spec.ts`, `e2e/mock-llm-server.mjs` | ✅ | — |
| Differential tests (incremental vs full) and regression intake | `e2e/differential.spec.ts`, `e2e/fixtures/regressions/` | ✅ | — |
| Unit tests and selfchecks | `src/**/*.test.ts`, `src/lib/*.selfcheck.ts` | ✅ | — |
| Live eval corpus | `eval/` (`bun run eval:live`) | 🟢 | Manual and key-gated; the DMN, forms, routing, guardrail and sticky-route suites have run live on DeepSeek flash (`eval/results`, git-ignored); the corpus and precision suites ran once on DeepSeek and need more models at the M1 release gate; no score history |
| Observability | `diagnostics.ts` (local, coded) | 🟡 | No per-request trace of steps, tokens and latency; no telemetry |
| Safety (trust boundaries, CSP, no model-owned coordinates) | import/backup/image validation, `public/_headers`, `disclosure.ts`, `productFacts.ts` | 🟢 | Ids from the model are escaped and block markers inside diagram text, imports and history are neutralised (v0.6.2); the guardrail cases (`eval/guardrails.json`) probe indirect injection in text; injection inside an image is not tested |
| Privacy (privacy gate, BYOK, local data) | `OnboardingGate.tsx` | 🟢 local / ⛔ SaaS | SaaS needs retention, DPA and PII handling |

### Platform plane

| Component | Status | Note |
|---|---|---|
| UI shell (floating canvas layout, assistant card, forms and decisions workspaces, settings, onboarding, empty state, workspace, i18n) | 🟢 | English and Indonesian; desktop-first, no mobile pass |
| Deployment (Cloudflare Pages) | 🟢 | Live: the `release` branch is served at https://bpmn-ai-studio.pages.dev, public, no Access; see [DEPLOY.md](../DEPLOY.md) |
| Identity and auth | ⛔ | SaaS only |
| Multi-tenant storage and sync | ⛔ | SaaS only |
| Metering, quotas and billing | ⛔ | Needs usage accounting from L1 |
| Sharing, comments and collaboration | ⛔ | Needs identity and storage |
| Admin and audit log | ⛔ | Teams only |

### Scorecard

| Layer | ✅ | 🟢 | 🟡 | ⬜ | ⛔ | Verdict |
|---|---|---|---|---|---|---|
| L1 Model | 2 | 2 | 3 | 2 | (key custody) | Solid for BYOK; routing and caching are the next wins |
| L2 Harness | 3 | 7 | 2 | 2 | — | Safe and reliable as a pipeline; not yet portable or agentic |
| L3 Tools & Env | 3 | 5 | 2 | 1 | (server storage) | Strongest layer |
| L4 Brain | 1 | 4 | 2 | 4 | — | Weakest layer; most agent value is here |
| Trust & Quality | 3 | 3 | 1 | — | (SaaS privacy) | Strong testing, weak runtime observability |
| Platform | — | 2 | — | — | 5 | Local product, hosted as a static site |

## 6. Roadmap toward an agent and a SaaS

The product milestones that schedule these phases (including the M1 closed-alpha MVP for non-technical testers) are in [MILESTONES.md](MILESTONES.md).

Ordered. Each phase ships something usable and keeps every gate green.

**Phase A — Extract the harness (prerequisite for everything else).**
- Create a framework-free `src/agent/` holding the router, pipeline, repair, gates orchestration, transaction logic and the `HarnessEvent` stream.
- `useChatLogic` becomes a thin adapter: it renders events and answers `confirm`.
- The canvas actuator stays behind an L3 interface.
- Done when the harness runs its tests in Node with a fake `ModelPort` and a fake canvas, and the full E2E is unchanged.

**Phase B — Tools as first-class, then an agent loop.**
- Expose `GraphOp`s, validators, explain and layout as Zod-typed tools.
- Add a bounded agent loop (step cap, budget, verifier after every step) that uses AI SDK tool calling, with the current pipeline as the fallback.
- Add per-step model routing: a cheap model for routing and classification, a strong one for generation.

**Phase C — Brain.**
- A skill registry: versioned prompt modules, each with its own eval cases.
- Long-term memory: conventions, glossary, roles, with an explicit "remember this" and a review UI.
- A context builder with a token budget.
- Small RAG over user-provided SOP documents.
- Corrections become eval cases.

**Phase D — Self-hosted, then SaaS.**
- First, self-hosted: the same harness runs behind an HTTP/SSE API with server adapters for `ModelPort`, `StoragePort` and `KnowledgePort`, SSO, server key custody and per-request traces. It ships as one `docker compose`.
- Only then managed SaaS: tenancy, metering, quotas, billing and prompt caching on top of the self-hosted stack.
- BYOK frontend-only mode stays a first-class tier throughout.

**Gate between phases.** The live eval corpus passes; differential and E2E suites stay green; diagnostics show no new fallback codes at a higher rate than before.

## 7. Rabbit holes (agent/SaaS edition)

1. **Multi-agent orchestration before a single agent loop is reliable.** One verified loop beats five chatty agents.
2. **Vector database and embedding infrastructure before there are documents to retrieve.** Start with a tiny local index; add infrastructure only when retrieval quality is measured.
3. **Fine-tuning.** Memory, skills and evals capture user conventions faster and reversibly.
4. **Adopting a heavy agent framework.** The Vercel AI SDK already covers streaming, tools and multimodal input; a second abstraction hides failures.
5. **Unbounded autonomous loops.** Every loop needs a step cap, a budget, a verifier and a human checkpoint for destructive changes.
6. **RAG over BPMN XML.** Retrieve RichGraph and plain-text process descriptions; XML is noise for the model.
7. **Real-time collaboration (CRDT) before sharing and comments exist.**
8. **Building a custom LLM gateway early.** The provider adapters plus a thin server proxy are enough until metering demands more.

## 8. Checklist for every new feature

- [ ] Which layer does it live in? If it spans layers, which contract carries it?
- [ ] Does L2 stay framework-free, and does L3 stay deterministic?
- [ ] What is the fallback, and which diagnostic code records it?
- [ ] Which test proves it: unit for L3, mock E2E for L2 + UI, live eval for L1 + L4 quality?
- [ ] What does it cost in tokens and latency, and is that visible to the user?
- [ ] Does it work in Local BYOK mode, and does it block the SaaS mode later?
- [ ] Update the status table in this file.
