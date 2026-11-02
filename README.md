# BPMN AI Studio

**Describe how work gets done in your own words, and get a clear process diagram back.**

BPMN AI Studio turns a plain description such as *"the employee submits a leave request, the manager approves or rejects it, and HR updates the records"* into a standard business-process diagram. You can then change it by chatting, ask questions about it, and download it as a picture for a document or a presentation. No diagramming or BPMN knowledge is needed.

![A leave-request process generated from one sentence, with the AI assistant's summary and its answer to "Who approves the leave request?"](docs/screenshots/diagram-en.png)

## What is this, in plain language?

Every organisation has processes: approving leave, handling an order, onboarding a new hire, resolving an IT incident. They are usually explained in long documents or in someone's head. A **process diagram** shows the same thing as one picture:

- **who** does each step,
- **in which order** the steps happen,
- **where a decision** sends the work one way or another.

**BPMN** (Business Process Model and Notation) is the international standard for drawing these diagrams, so the result can be opened by other BPMN tools (Camunda, Signavio, bpmn.io and others). Drawing BPMN by hand takes time and training. This app lets an AI do the drawing while you stay in control of the content.

**Who it is for:** process owners, HR and operations staff, business analysts, auditors, students and anyone who needs to explain or improve a process.

## How it works

1. **Connect an AI provider.** Open Settings (gear icon), choose a provider (DeepSeek is the default and low-cost) and paste your API key. Without a key you can still open the built-in sample or start from a template to look around.
2. **Describe the process.** Type it the way you would explain it to a colleague, in English or Indonesian, or click one of the example prompts. You can also attach a photo of a whiteboard sketch (with a provider that supports images).
3. **Refine it by chatting.**
   - Ask for a change: *"Add a document check by HR before approval."*
   - Ask a question: *"Who approves leave longer than 5 days?"*
   - Drag shapes on the canvas yourself; the AI keeps your manual changes and your arrangement, unless a change would not fit it. The **Tidy layout** button re-arranges the whole diagram.
   - Use **Undo AI change** to roll back an AI edit.
4. **Save or share it.** Download the diagram as PNG (for documents and chat), SVG, or `.bpmn` (for other BPMN tools). Keep several diagrams in one workspace and back them all up to one file.

### What the assistant does for you

- **It says so honestly when nothing changed.** If your request leads to no change, the assistant tells you in the chat instead of announcing an update.
- **It highlights what it changed and names it.** After an edit, the new or changed shapes are outlined for a few seconds, and the reply ends with a short line such as *Changed: Added step "Verify documents"*.
- **It changes only what you asked and keeps names you edited yourself.** Everything else in the diagram stays as it was, and a step you renamed on the canvas keeps your name.
- **It asks when your request is ambiguous.** If you say "rename the pool" and there are two, it asks which one and offers the choices as buttons, instead of guessing.
- **It offers templates, so you can start without a key.** Leave request, purchase order, customer complaint, employee onboarding, invoice approval and IT incident open as ready-made diagrams that you can then edit by chatting.

### Reading the diagram

| Shape | Meaning |
|---|---|
| Thin circle | Where the process starts |
| Thick circle | Where the process ends |
| Rounded box | A step someone (or a system) performs |
| Diamond with an X | A decision: the path depends on the answer (for example *Yes* / *No*) |
| Horizontal band (lane) | Who is responsible for the steps inside it (for example Employee, Manager, HR) |
| Arrow | The order of the steps |

### Screenshots

| Start screen with example prompts | Indonesian interface |
|---|---|
| ![Empty start screen with three example prompts](docs/screenshots/empty-state.png) | ![The same leave-request process with the interface in Indonesian](docs/screenshots/diagram-id.png) |

| Choosing an AI provider |
|---|
| ![Settings dialog: language, AI provider, API key and a Test connection button](docs/screenshots/settings.png) |

### Privacy and cost

- **No account and no app server.** The app runs in your browser. Your diagrams, chat and settings are stored only in this browser.
- **Your text goes to the AI provider you choose.** Prompts and diagram contents are sent directly from your browser to that provider (for example DeepSeek or OpenAI), never to us. Do not paste confidential information you are not allowed to share with that provider.
- **Your API key stays in this browser.** Use a key with a spending limit. Settings has a **Clear stored key** button.
- **Cost:** you pay the AI provider for what you use. A typical diagram costs a fraction of a cent with DeepSeek.

### Ringkasan (Bahasa Indonesia)

BPMN AI Studio mengubah penjelasan proses kerja dalam bahasa sehari-hari menjadi diagram proses standar (BPMN). Contohnya: *"karyawan mengajukan cuti, atasan menyetujui atau menolak, HR memperbarui data."*

Cara pakainya:

1. Buka Settings (ikon gerigi), pilih penyedia AI, lalu tempel API key.
2. Ketik prosesnya dengan kata-kata sendiri, atau klik salah satu contoh.
3. Minta perubahan atau ajukan pertanyaan lewat chat, misalnya *"Tambahkan verifikasi dokumen oleh HR"* atau *"Siapa yang menyetujui cuti?"*.
4. Unduh diagramnya sebagai PNG, SVG atau `.bpmn`.

Tampilan tersedia dalam bahasa Indonesia, otomatis mengikuti bahasa browser, dan bisa diganti di Settings.

Semua data hanya tersimpan di browser Anda. Teks yang Anda ketik dikirim langsung ke penyedia AI yang Anda pilih.

### Try it

A hosted link for invited testers is planned for the closed alpha (see [docs/MILESTONES.md](docs/MILESTONES.md), M1). Until then, run it locally as described in [Getting started](#getting-started).

---

The rest of this README is for developers.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **English and Indonesian UI** — a small in-repo dictionary (`src/i18n/`, no library). The locale is detected from the browser, persisted, and switchable in Settings. Model prompts, diagnostics and ids stay English; model answers follow the language the user writes in
- **Empty state with examples** — a new diagram offers example prompt chips; the properties panel starts collapsed and DeepSeek is the default provider with a short key walk-through (hidden for the custom router)
- **Multiple diagrams** — a workspace keeps a diagram list with a per-diagram graph, chat, snapshots and canvas draft in `localStorage`; create, rename, delete and switch from the header
- **Image input** — attach a photo, whiteboard or screenshot and the model extracts the process semantically (no coordinates); disabled for providers without vision, such as DeepSeek. A replace confirmation protects an existing diagram
- **First-run privacy gate** — explains that prompts/diagrams go to the selected provider and the key stays in browser storage; acknowledged once
- **Full-state semantic editing** — every follow-up prompt returns the complete updated diagram; edits are always coherent
- **Persisted chat** — the last 50 messages survive a reload; the recent conversation (your requests, the assistant's replies and questions, whether an edit was applied or declined; about 2,000 characters, newest first) is also sent to the model as `[HISTORY]`, so follow-ups such as "add that" or "undo that" have context; the current diagram always stays the source of truth
- **Selection as context** — select one or more steps, flows, lanes or pools on the canvas and they appear as chips above the prompt box; "rename this", "add an approval after this" or "what does this step do?" then target exactly those items (the model gets them as `[SELECTION]`: kind, id and name, nothing else). The X on a chip deselects the item on the canvas, and an applied edit clears the selection
- **Screen context for answers** — a question to the assistant also carries what you see around the diagram, built by code and sent to the answer call only (`[SCREEN]`: diagram name, engine, the temporary placeholders the app filled in, the warnings of the Issues list, the interface language and the names of the buttons; `[FORMS]`: every User Task with its form and status, and the fields of the selected or named task). A question about a form is answered from this context; creating and changing forms is the next feature below. Engine settings (assignee, job type, listeners) are not sent; it points to the Properties panel and treats placeholders as placeholders. Field variable names are shown only when you ask
- **Forms from the chat** — ask the assistant to create the form of a User Task (or of all of them) and it generates a draft you review with **Apply** or **Discard**, or to change fields (add, remove, rename, make required, reorder, change the type or the options, show a field only when another has an answer) and it applies them at once with the changes listed and an **Open form** button. A change is one step of the form workspace's Undo, and **Undo last AI forms** takes back all forms the chat changed. A form kept as it is asks first. Select fields in the form workspace (chips above the prompt box) for "this field"; with the workspace open, the open form is the implicit context. Changes are typed ops applied together or not at all, checked and corrected once when they fail. A router call decides between diagram, form and answer only when the request carries a form signal
- **Decisions (DMN)** — the **Decisions** button in the top bar opens a second workspace on the same canvas for decision tables, expressions and the DRD, edited with dmn-js (the bpmn.io watermark stays visible). Decisions live per diagram in the browser (and in the JSON backup), follow the diagram's engine (None, Camunda 7 or Camunda 8: platform attributes, the Camunda 7 history time to live, per-engine warnings) and are imported and exported as `.dmn` (DMN 1.1 and 1.2 files are migrated to 1.3). A Business Rule Task has a **Decision** tab in the Properties panel that picks or creates the decision it calls (`camunda:decisionRef`, `zeebe:calledDecision`, or the neutral `studio:decisionRef` without an engine). Validation (ids, FEEL syntax with `@bpmn-io/feel-lint`, engine rules) feeds the Issues list in the language of the screen; `bun run validate:dmn <dir>` runs the same checks on files. Nothing is deployed
- **Decisions from the chat** — a request that gives rules, bands or DMN words ("tabel keputusan kredit: skor di bawah 600 ditolak ...") is routed by one extra router call (a code gate decides first, so plain diagram requests cost nothing extra; three `if ... then` clauses or two numeric bands with a condition open it) to the diagram, the decisions or both. Decision changes are typed ops (add or change rows, columns, hit policy, expressions) applied headless, checked (FEEL, column counts) and corrected once if they fail; the file is written only when everything applies, with **Undo AI change** in the Decisions workspace. Selecting a decision, row or column in the workspace gives the assistant "this row" as context (`[SELECTION]`), and questions are answered from a `[DECISIONS]` block. A request for a process and the decisions behind it is two commits: the diagram first (one Business Rule Task per decision), then the tables and their links; if the second fails the process stays and a card offers to create the tables
- **Technical Properties panel (Camunda 7 and 8)** — the official bpmn-js properties panel with a technical layer around it (`src/features/bpmn/panelConfig.ts`, `StudioPanelModule.ts`, `src/lib/engineLint/`). On engine None a hint under the panel offers **Camunda 7** and **Camunda 8**. For an engine, the groups you reach for most start open, the fields carry the package's tooltips, and 18 fields have a one-line help in English and Indonesian (`src/i18n/panel.en.ts`, `panel.id.ts`). The app's own `bpmnStudio.placeholder` marker row is hidden in the panel (it stays in the XML). **Engine checks** run on the live canvas (debounced, in a lazy chunk of about 51 kB gzip): the `bpmnlint-plugin-camunda-compat` rules of the version the diagram declares (Camunda 7.20 to 7.24, 8.6 to 8.11) and our own Camunda 7 rules (`c7Rules.ts`). Results go to the issues card as **Engine checks (n)** with **Show**, which opens the Properties tab and focuses the field, and an error also marks the field in the panel (`setErrors`). Warnings appear only in the list, and `info` is hidden. The placeholder count in the engine card follows panel edits, a Camunda 8 user task gets a `zeebe:userTask` and a form reference placeholder, and checks never block an export. A Docker smoke (`scripts/smoke/`, not part of CI) deploys diagrams with real panel values on Camunda 7.22 and 8.8.5. Limits: [KNOWN-ISSUES.md](KNOWN-ISSUES.md) #24
- **Send feedback** — when `VITE_FEEDBACK_URL` is set, a header button opens a short form: the tester describes the problem, optionally includes the diagram, previews exactly what is sent (recent diagnostics, locale, provider, browser; API keys are redacted), then the text is copied and the feedback form opens in a new tab
- **Small-screen notice** — on screens narrower than 768 px a one-time notice says the app works best on a laptop or desktop, with **Continue anyway**
- **Completion feedback** — a toast reports generated/updated diagrams, answers, imports and restores; a hidden tab gets a title marker until you return
- **Token visibility** — the prompt row shows the token total of the last request
- **Local diagnostics** — a capped local log records prompt, import, render and restore failures; error banners expose **Copy diagnostics**
- **Cancel, progress and timeouts** — the UI shows elapsed seconds and the number of elements streamed so far while the model writes. A request fails after 60 s of silence once the provider has started streaming (`REQUEST_IDLE_TIMEOUT_MS`; reasoning parts count as activity, so thinking models are not cut off) or 5 minutes in total per model call (`REQUEST_MAX_MS`), not after a fixed budget. Cancel aborts the model call, stops validation and rendering, and frees the prompt, so a second prompt cannot race the first
- **Plain-language messages** — provider failures (401, 402, 404, 429, network) become sentences with the provider name; warnings and review lines use element names instead of ids; cosmetic auto-fixes go to diagnostics only, while content-affecting repairs stay visible; a second truncated response explains how to split the request
- **Pools and lanes** — multi-pool collaborations with nested lanes (`childLaneSet`), content-driven lane heights and cross-pool flows as message flows
- **Nested lanes and subprocess geometry** — nested lanes round-trip through import, normalization, XML emission and renderer rows; subprocess children are checked for containment on a shared DI plane and overlap on nested planes
- **Black-box pools** — an empty or blank pool, or an external party whose inner steps are unknown, is a pool with `blackBox: true`: no lanes or elements, drawn as a full-width band with no process behind it, reachable by message flows. A participant without `processRef` (bpmn-js "Empty pool/participant", or an imported file) round-trips as one; the editor, generator and ops prompts and `create-pool`/`update-pool` accept `blackBox`
- **Artifacts and off-page links** — text annotations, data stores and groups; paired `link` events as off-page connectors; a detached lower box becomes a second pool, never a lane-less subprocess
- **Deterministic placement for new types** — artifacts skip lane assignment, and in a multi-pool diagram each artifact joins the pool of its association partner (a group joins a member's pool)
- **Automatic layout** — generated XML is laid out by our fork of `bpmn-auto-layout` 2.0.0-alpha.2 (`src/lib/layoutEngine/`, MIT; changes listed in its `UPSTREAM.md`): pools in declared order, one dock per gateway branch, tasks and labels sized from their text, orthogonal edges routed around shapes. A polish step (`polishLayout`) then aligns pools, indents nested lanes, routes message flows between pools, separates flows that share a line and places labels clear of shapes and borders. A corpus of about 250 diagrams (`src/lib/layoutQuality.corpus.test.ts`) keeps hard layout defects at zero and soft metrics from regressing per diagram. Layout runs in a Web Worker with a 5 s timeout; if layout or its validator fails, the base XML renders with an amber warning
- **Semantic validation before render** — duplicate ids, dangling references, invalid event definitions, boundary hosts/triggers, unpaired links and gateway degree errors block the import; warnings (no start, multiple starts, missing end, degenerate gateways) render with an amber banner
- **Explain mode and semantic repair** — question-shaped prompts are routed to a read-only explanation instead of an edit; a failed semantic check triggers one bounded repair pass before the render is blocked
- **Model-emitted ops** — local edits return a compact operation plan (update/create/remove element or flow) that is applied deterministically; structural requests fall back to the full-graph edit.
- **Typed container ops** — the ops plan also edits pools, lanes and the process: `create-pool`, `update-pool`, `remove-pool`, `create-lane`, `update-lane`, `remove-lane` and `update-process` (`src/lib/richGraphOps.ts`). A plan applies all-or-nothing on a clone, then runs normalize and semantic validation. An unknown id, a pool that still has lanes, a lane that is still in use, a parent cycle or a lone `create-pool` on a lanes-only graph rejects the plan, and the edit falls back to the full-graph path. Lane `order` inserts at the requested slot and renumbers the siblings
- **Scope freeze with safety valves** — a full-graph fallback must carry `scope: { elements, containers }`. `freezeOutOfScope` (`src/lib/editScope.ts`) restores everything outside that scope from the base graph, measured against what the model saw, and the reply notes "Kept N other item(s) unchanged." No scope means no freeze. The freeze is skipped, with a `Freeze skipped` warning in diagnostics, when it would turn the model's result into a no-change, or when a repair pass needed an out-of-scope change. The user's request beats drift protection
- **User-name locks** — before an edit, `reconcileCanvas` compares the live canvas with the applied XML and records the ids of elements and lanes the user renamed by hand in `meta.lockedNames`. The model never sees the list. A full-graph edit cannot rename a locked name unless the plan's scope names that id. Pool locks do not work yet (see [KNOWN-ISSUES.md](KNOWN-ISSUES.md))
- **Honest outcome** — when an edit result equals the base graph (no diff and no change to editable content), `applyResult` returns `no-change`: it says so in the chat with a neutral info toast and writes no history, snapshot, draft or redo entry
- **State invariant with heal** — after every programmatic canvas change (AI apply, undo, redo, import, image, template, boot render) `checkAppliedState` (`src/lib/stateInvariant.ts`) compares the canvas with the expected render of the stored graph, and the stored graph with the applied graph. On a mismatch `healIfDiverged` (`src/features/chat/submit/healIfDiverged.ts`) logs `State divergence`, re-renders from the stored graph (keeping manual positions when the containers are unchanged) and re-syncs the applied state. It heals each revision at most once and never throws
- **Change highlighting** — `highlightChanges` (`src/features/bpmn/highlightChanges.ts`) marks the created or updated shapes, flows, lanes and pools with the `ai-changed` canvas marker (orange dashed outline, never written to the XML) for 6 s or until the next canvas command. The reply ends with a `Changed: …` line (`changedSummary`)
- **Clarifying questions** — on the ops path the model may return `{ clarify: { question, options } }` (2–4 distinct options) when a named pool, lane or step matches two or more items. The chat shows the options as buttons, active only on the latest assistant message, and a pick resends the request with the choice. A clarify writes no graph, snapshot, history or toast
- **Process templates** — six bilingual templates in `src/features/chat/templates/`, shown on the empty state and through a **Use a template** button in Settings when no key is set. Loading one makes no model call, confirms only when something is drawn on the canvas, and goes through the same render, snapshot and invariant path as an import
- **Property tests** — `src/lib/testing/randomGraph.ts` is a seeded generator of valid RichGraphs (pools, nested lanes, unicode and empty names). `roundTrip.property.test.ts` runs 150 seeds through normalize, render, XML, auto-layout, layout validation and import and compares an id-independent signature. `graphDiff.property.test.ts` checks that replaying `diffGraphs` ops reproduces the edited graph and that `containersChanged` is exact. The generator exposed a pool without lanes that vanished on render, now fixed in `normalizeRichGraph` (rule 0)
- **Precision eval** — `eval/scenarios.json` holds eight edit scenarios (four English, four Indonesian) run against fixed base graphs (`eval/bases.json`) through the app's own edit routing. `eval/precision.ts` scores each step for compliance (expected changes present) and precision (nothing else touched) per provider and model, and `bun run eval:live` writes `eval/results/<date>-<model>.md`. A key-free dry run and unit tests (`src/lib/evalPrecision.test.ts`) cover the scoring. See `eval/README.md`
- **JSON mode** — analyze, image analyze, edit, repair, ops plan and intent calls ask the provider for JSON output; explain stays plain prose (`src/lib/providers/jsonMode.ts`, through the AI SDK `output` option). It is on for OpenAI, DeepSeek and Gemini, and off for Anthropic and the custom router. When a provider answers 400 or 422 naming the option, the call retries once without it and the rejection is remembered per provider and model for the session. A schema retry runs without JSON mode
- **Hybrid apply with verification** — every edit builds one target diagram (`graphToXml`, auto-layout, validation). When pools, lanes and process identity are unchanged, or only existing elements are updated (all ops are `update-element`), the live canvas is patched in place from that target: business objects are copied with bpmn-js `moddleCopy`, new shapes are placed relative to an anchor neighbour, and only connections touching changed elements are re-routed. After every incremental apply the canvas is read back and compared semantically with the target; a mismatch or a throw restores the pre-apply XML and takes the full import. See [Incremental apply](#incremental-apply-and-kill-switches)
- **Structural review** — an edit that changes the set of pools or lanes, changes the process kind, adds or removes a cross-pool flow, or changes more than 30% of the existing elements opens an in-app review dialog (`Apply structural change?`) with a per-element summary and safe-action focus. Smaller element and flow edits apply without a dialog. Pool/lane/process changes use an explicit destructive discard dialog. The same dialog handles `.bpmn` import replacement
- **Layout policy and Tidy layout** — an edit that adds, removes or reconnects shapes (`isStructuralEdit`, `src/lib/layoutPolicy.ts`) gets a fresh auto-layout on a diagram the user never arranged by hand (unless auto-layout would only produce the fallback grid), so the new step is placed with the rest. Renames, types and properties keep every position. A diagram counts as arranged by hand once a manual canvas change is saved as a draft (a per-diagram flag, `src/lib/arrangedByHand.ts`, covered by delete and backup); then structural edits keep the positions, and `validateLayoutXml` compares the result with the pre-edit canvas: a new `node-overlap` or `edge-through-shape` lays the diagram out afresh and the reply says so. Incremental apply can reconnect a flow's source or target (`update-flow` with `from`/`to`). The **Tidy layout** toolbar button (`TidyLayoutButton`, disabled while the assistant works) re-renders the current graph with a fresh layout through the replace path: manual canvas edits are folded into the graph first, the old arrangement is snapshotted for **Undo AI change**, and the flag is cleared. A template, import, image or reset also clears it
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, DeepSeek (default), or any OpenAI-compatible proxy
- **Onboarding** — provider key links and steps, explicit Test connection (with plain-language errors for every provider), and an Explore sample button that works without a key
- **No backend required** — BYOK, RichGraph JSON, deterministic layout and browser storage; there is no server-side account, database or proxy
- **Private-beta hardening** — provider keys can be cleared from Settings, prompts disclose that content goes to the provider, and `public/_headers` adds CSP and related security headers on Cloudflare Pages
- **Lazy canvas** — bpmn-js and the properties panel load as a separate async chunk, keeping the main bundle at ≈917 KB (≈259 KB gzip)
- **Import and export** — open a `.bpmn` file from the toolbar and edit it with the assistant; download the current diagram as `.bpmn`, `.svg` or `.png`. Imported XML is converted to RichGraph; unsupported elements are skipped and listed, and layout is recomputed
- **Workspace backup and restore** — export all diagrams with their chats and manual canvas edits to one JSON file and restore it later as imported diagrams. Invalid entries are skipped and counted, a storage failure leaves no half-written import, and the backup never contains settings or the API key
- **Multi-tab guard** — when another tab deletes or switches away from the active diagram, or changes its stored data, a dialog offers a reload instead of silently overwriting
- **Multiline prompt** — Enter submits, Shift+Enter adds a line, and the field grows up to its max height
- **Persistent state** — the current diagram is stored as a RichGraph JSON in `localStorage` and re-rendered on reload
- **Manual-edit persistence** — canvas edits are saved as a draft tied to the current graph revision and restored after reload; before an AI edit the live canvas is re-imported so manual additions, renames and deletions reach the model and the next saved graph
- **Undo AI change** — the last five applied states are stored locally with their exact XML; the labelled **Undo AI change** button shows the snapshot count and a redo control undoes the restore. A snapshot is taken only after a successful render, and a reset starts a clean session (applied state cleared, history kept)
- **Bounded edit history** — last 20 edits kept in `meta.editHistory`; a manual canvas edit keeps it
- **Live evaluation corpus** — `bun run eval:live` runs four concrete prompts and two vague prompts against a real provider with semantic and layout invariants, plus the precision scenarios above. It needs an API key, is manual, and never runs in CI
- **Differential and regression tests** — the same edit scenarios run through the incremental and the full path and must produce semantically identical diagrams; a diagnostics report copied with **Copy diagnostics** becomes a fixture in `e2e/fixtures/regressions/`

## Current status

Milestone M0 (hardened prototype, the `feat/future-development` round, Tasks 0–19) is complete and merged to `main`: every confirmed defect, robustness risk and non-technical-user finding from [FUTURE.md](FUTURE.md) is resolved, each with a named test in [KNOWN-ISSUES.md](KNOWN-ISSUES.md). The trust-and-precision round (phases A–D, [plan](docs/superpowers/plans/2026-10-28-trust-and-precision.md)) is complete on `feat/trust-precision`: honest outcomes, a state invariant, typed container ops with a scope freeze, change highlighting, clarifying questions, templates, property tests, a precision eval and JSON mode. Eighteen documented product limits remain in KNOWN-ISSUES.md. [FUTURE.md](FUTURE.md) keeps the open decisions, rabbit holes, deferred release gates and parked items. Where the product is going next:

- [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md) — the layer model (Model, Harness, Tools and Environment, Brain), deployment tiers (local BYOK, self-hosted, managed SaaS) and a per-component status table.
- [docs/MILESTONES.md](docs/MILESTONES.md) — milestones M0–M6; the next one is the M1 closed alpha for non-technical testers.

See [DEPLOY.md](DEPLOY.md) for the private-beta hosting and access checklist. Historical plans and issue drafts live in [docs/archive/](docs/archive/).

The main open risks are:

- the API key is stored in `localStorage` by default (BYOK has no server-side scope/revocation); Settings can clear it, and turning off "Remember key on this browser" keeps it in `sessionStorage` only, gone when the tab closes;
- rare BPMN types and unknown event definitions are still skipped above the supported subset;
- a pool/lane/process change cannot preserve manual positions safely, so it keeps the explicit discard dialog;
- the layout engine is a fork of a pre-release (`bpmn-auto-layout` 2.0.0-alpha.2), maintained here;
- storage is `localStorage` only; there is no sync between devices (use workspace backup);
- the lazy canvas chunk is ≈1.56 MB, though the initial main chunk is ≈917 KB.

Manual canvas edits persist through reload and are reconciled into the AI context before an edit; the last five applied states can be restored with their exact XML, and a redo control undoes a restore. Nested lanes, transactions, call activities, event subprocesses, participant message-flow endpoints, complex gateways, compensation activities, artifacts and link events are covered by round-trip checks and local E2E.

The live checks with DeepSeek and one image-capable provider, `bun run eval:live` (which now includes the precision scenarios) and a smoke test of JSON mode on DeepSeek are deferred to the M1 release gate (see [FUTURE.md](FUTURE.md) and [docs/MILESTONES.md](docs/MILESTONES.md)) because they need an API key. The only live evidence on record is the 2026-10-24 DeepSeek run in [Live verification](#live-verification). No backend or coordinate-owning model is involved.

Canvas overlays — sticky notes, numbered badges, `+` markers — are out of scope. The canvas renders the BPMN diagram and nothing else; annotations belong to `bpmn:TextAnnotation` nodes in the graph.

## Tech stack

| Layer | Library |
|---|---|
| UI | React 19, Tailwind CSS, Radix UI |
| State | Zustand |
| BPMN rendering | bpmn-js 18 |
| Auto-layout | fork of `bpmn-auto-layout` 2.0.0-alpha.2 (MIT) in `src/lib/layoutEngine/`, run in a Web Worker |
| LLM transport | Vercel AI SDK v6 (`ai`, `@ai-sdk/*`) |
| Schema validation | Zod v4 |
| Build | Vite 8, TypeScript 6 |
| Tests | Vitest 5, jsdom 30, Testing Library, Playwright Chromium |
| CI | GitHub Actions (`build`, `lint`; unit and E2E tests via the manual Full tests workflow) |

## Getting started

```bash
# Install dependencies
bun install   # or npm install

# Start dev server
bun run dev   # or npm run dev
```

Open `http://localhost:5173`, click the settings icon, enter your API key and select a model.

Tip: the semantic pipeline needs a model with strong structured-JSON output (GPT-4o, Claude Opus/Sonnet, Gemini Pro, DeepSeek).

## Configuration

Open **Settings** (gear icon) to configure:

| Setting | Description |
|---|---|
| Provider | `openai`, `anthropic`, `gemini`, `deepseek`, or `router` (custom proxy) |
| API Key | Provider API key |
| Base URL | Required when provider is `router` — OpenAI-compatible endpoint |
| Model | Model ID to use (depends on provider) |
| Language | English or Indonesian; defaults to the browser language |

Settings are persisted in `localStorage`. DeepSeek is the default provider.

Build-time variables (set in `.env.local` or the hosting provider):

| Variable | Effect |
|---|---|
| `VITE_FEEDBACK_URL` | Link of the tester feedback form (for example a Google Form). Shows the **Send feedback** button; unset hides it |
| `VITE_INCREMENTAL_APPLY=false` | Disables incremental canvas patching (always full import) |

Deployment and the `main` / `release` branch flow are described in [DEPLOY.md](DEPLOY.md).

## Project structure

```
src/
  features/
    bpmn/
      BpmnCanvas.tsx               # canvas chrome: toolbar, zoom, properties panel, warnings, reset
      useModelerLifecycle.ts       # create/destroy the modeler, listeners, initial render
      useCanvasDraft.ts            # manual-edit draft save on change, pagehide flush
      canvasExport.ts              # BPMN / SVG / PNG export
      BpmnModelerContext.tsx       # shares the modeler instance with the chat; importBpmnFile waits for the lazy modeler
      BpmnImporterModule.ts        # forwards import warnings onto the event bus
      canvasSync.ts                # buildDiagramXml, renderToModeler, position capture/restore, fit
      highlightChanges.ts          # ai-changed canvas marker for what the assistant changed, changed-id mapping
      panelConfig.ts               # Properties panel layout (open groups), tooltip provider and field help per engine
      StudioPanelModule.ts         # hides the app's placeholder marker row in the Camunda panels
      EngineHint.tsx               # None hint with Camunda 7 / Camunda 8 buttons
      EngineIssues.tsx             # "Engine checks (n)" in the issues card, Show per item
      useEngineReadiness.ts        # live placeholders and engine issues from the canvas (debounced)
      usePanelErrors.ts            # field errors in the panel for the selected step
      showEngineIssue.ts           # Show: select the step, open the card, focus the entry
      engineIssueText.ts           # en/id sentence per engine check code
    chat/
      ChatWindow.tsx               # Assistant sheet (left column) with the composer docked in it, minimized rail, Ctrl/Cmd+K
      chatHistoryStorage.ts        # last 50 messages per diagram
      downscaleImage.ts            # long side at most 1568 px, JPEG 0.85, falls back to the original
      imageAttachment.ts           # image validation (png/jpeg/webp, 20 MB) and reading
      opsSummary.ts                # per-element change summary for the review dialog
      hooks/useChatLogic.ts        # chat state and the submit orchestration (calls submit/*)
      hooks/useSnapshots.ts        # Undo AI change / redo, snapshot save after render
      hooks/useBpmnImport.ts       # .bpmn import with replace confirmation
      hooks/useConfirmation.ts     # promise-based review/discard/replace dialog
      hooks/useElapsedProgress.ts  # elapsed seconds and streamed element count
      hooks/useAppliedCanvas.ts    # single owner of the graph/XML currently applied to the canvas
      hooks/useBootRender.ts       # renders the stored graph or manual draft on load
      hooks/useModelSelection.ts   # model list and selected model for the composer
      hooks/useAssistantSheet.ts   # open/minimized/drawer state, one-sheet rule below 1280px, unread dot
      submit/                      # React-free submit steps: reconcileCanvas (manual edits, name locks),
                                   # runModel (question/edit/generate/image + repair, clarify, scope freeze),
                                   # applyResult (no-change outcome, review gate, incremental or full apply, rollback),
                                   # healIfDiverged (state invariant heal after programmatic canvas changes),
                                   # applyImage (image-generated diagram), waitForModeler
      templates/                   # six bilingual process templates (JSON) + index.ts (listTemplates, getTemplate)
      components/                  # AssistantSheet (+ rail), Composer, alert banners, empty state (examples, templates),
                                   # clarify option chips, completion toast, ConfirmDialog (review/discard/replace)
      types.ts
  components/
    SettingsModal.tsx
    DiagramsModal.tsx              # workspace: list, create, rename, delete, switch, backup
    OnboardingGate.tsx             # first-run privacy gate
    FeedbackDialog.tsx             # tester feedback: preview, copy, open form (VITE_FEEDBACK_URL)
    SmallScreenNotice.tsx          # one-time notice below 768 px
    ResetConfirmModal.tsx
    ErrorBoundary.tsx
    ui/                            # button, dialog, input, textarea
  i18n/
    en.ts, id.ts                   # UI dictionaries
    panel.en.ts, panel.id.ts       # field help texts of the Properties panel
    index.ts, locale.ts            # t(), locale detection and persistence
  lib/
    providers/                     # OpenAI / Anthropic / Gemini / DeepSeek / Router adapters
                                   # jsonMode.ts: JSON output spec, rejection matcher, per-model memory
    engineLint/                    # engine checks: lintDefinitions, version configs, generated rule cache, entry ids, own Camunda 7 rules
    providerModels.ts              # model-list fetch and Test connection
    providerErrors.ts              # status -> plain-language provider errors
    skill.ts                       # analyze / edit / ops / explain / repair / intent / image prompts
    llmLimits.ts                   # MAX_TOKENS, idle and max request timeouts, retryable statuses
    llmTransport.ts                # streamLLMResponse, analyzeRichGraph(+FromImage), editRichGraph, [HISTORY], [SELECTION]
    usage.ts                       # token usage normalization
    diagnostics.ts                 # capped local log, coded fallbacks, Copy diagnostics
    download.ts                    # downloadBlob (exports and workspace backup)
    feedbackSummary.ts             # tester feedback text, key redaction
    friendlyMessages.ts            # names instead of ids, normalize/semantic messages in plain words
    richGraphSchema.ts             # Zod schema for RichGraph
    richGraphStorage.ts            # load/save/clear + editHistory cap
    workspace.ts                   # diagram list, per-diagram storage keys, backup export/import
    tabSync.ts                     # multi-tab guard (storage events)
    canvasDraftStorage.ts          # manual canvas XML draft keyed by graph revision
    graphSnapshotStorage.ts        # last 5 graph/XML snapshots for restore
    richGraphParse.ts              # extractJson + preprocessRichGraph (tsx-friendly)
    richGraphNormalize.ts          # prunes dangling flows, repairs lanes/ids/pools
    richGraphOps.ts                # model edit plan (element, flow, pool, lane, process, clarify) -> deterministic graph operations
    editScope.ts                   # scope freeze: restores out-of-scope changes from the base graph, honours name locks
    stateInvariant.ts              # checkAppliedState: canvas vs stored vs applied graph
    testing/randomGraph.ts         # seeded RichGraph generator and graphSignature for the property tests
    bpmnImport.ts                  # BPMN XML -> RichGraph, loss report, unsupported-element rejection
    bpmnImport/                    # phases: xml helpers, scopes (resolve + parse), nodes (+ subprocess recursion), events, lanes, flows, errors
    semanticValidate.ts            # runs the semantic RULES in order
    semanticValidate/              # one file per rule, in RULES order: ids, endpoints, coverage, eventSubprocesses,
                                   # eventDefinitions, compensation, loopMarkers, boundaries, links, gateways
    richGraphStrip.ts              # edit-ready graph: strips layout/description/custom
    richGraphToRender.ts           # RichGraph -> RenderGraph (topological auto-layout)
    graphToXml.ts                  # RenderGraph -> BPMN 2.0 XML
    autoLayout.ts                  # worker-backed layout engine call, 5 s timeout
    polishLayout.ts                # label placement and gateway branch separation after the layout
    layout.worker.ts               # module worker running the layout engine off the main thread
    layoutValidate.ts              # geometry invariants on laid-out XML
    fixtures/                      # layout: twoPool.bpmn, rich.bpmn, rich-laid-out.bpmn,
                                   # contract-laid-out.bpmn, artifacts.bpmn,
                                   # two-pool-detached.bpmn, link.bpmn, participant-order.bpmn
    bpmnValidate.ts                # bpmn-moddle pre-validation of generated XML
    graphDiff.ts                   # structural diff -> GraphOp list, structural flag, sameContainers
    applyGraphOps.ts               # patches the live canvas from the target diagram (moddleCopy)
    applyGraphOps/                 # validateOps (reject before mutating), mutations per op kind, target parse
    applyVerify.ts                 # read-back verification, fallback codes, kill switches
    incrementalPlacement.ts        # anchor-relative placement and collision nudging
    containerIds.ts                # aligns re-imported pool/process ids to the reference graph
    exportPng.ts                   # SVG -> PNG
    fitViewport.ts                 # fit inside the free area between the canvas chrome
    graphSchema.ts                 # shared NodeType enum
    coordSystem.ts                 # logical grid -> pixel (CELL_SIZE=100)
  store/
    useAppStore.ts                 # Zustand store: settings, locale, richGraph, import warnings, usage
  test files                       # *.test.ts(x) unit tests (Vitest) and *.selfcheck.ts
eval/                              # key-gated live evaluation (bun run eval:live), never in CI
  corpus.json                      # four concrete and two vague generation prompts
  scenarios.json                   # eight edit scenarios (4 EN, 4 ID) for the precision eval
  bases.json                       # fixed base graph per locale for the scenarios
  precision.ts                     # scoring (compliance, precision), scenario runner, results table
  live.eval.test.ts                # corpus and precision suites, key-gated; dry run without a key
  dmn.json, dmn.ts, dmn.eval.test.ts  # live DMN suites: decision change, router, "both" chain (see eval/README.md); routing.json holds the router prompts
  README.md                        # how to run per model and read eval/results/
docs/
  AGENT-ARCHITECTURE.md            # layer model, deployment tiers, component status
  MILESTONES.md                    # M0-M6 plan
  archive/                         # historical plans and issue drafts
  screenshots/                     # README screenshots (seeded demo diagram, 1440x900 @2x)
  superpowers/plans/               # execution plans
```

Deployment and release: `DEPLOY.md`, `wrangler.toml`, and `public/_headers`.


E2E (`e2e/`, 424 tests in 65 spec files; the shared helpers are `helpers.ts`):

```
e2e/
  import.spec.ts                  # .bpmn import fixtures, partial import, import diagnostics
  incremental.spec.ts             # manual moves preserved through incremental apply, fallback
  edit-review.spec.ts             # explain without change, structural review, pool ids after manual edit
  restore.spec.ts                 # manual-edit draft after reload, restore before AI edit, manual deletion
  validation.spec.ts              # semantic warnings and repair
  properties-*.spec.ts            # Properties panel: engine hint, open groups and help, hidden marker, live placeholder count, engine checks with Show
  onboarding-settings.spec.ts     # privacy gate, sample without key, settings and provider defaults
  feedback.spec.ts                # Send feedback and the small-screen notice
  busy-toolbar.spec.ts            # Import and Reset locked while the assistant works
  container-edits.spec.ts         # pool/lane/process-only edits render, survive reload, undo
  honest-outcome.spec.ts          # a request that changes nothing says so and writes no history or snapshot
  precise-edits.spec.ts           # typed pool ops, scope freeze on full-graph edits, hand-typed name survives
  highlight.spec.ts               # changed shapes are marked and named in the reply; a move or 6 s clears the marks
  clarify.spec.ts                 # ambiguous request asks which pool, a picked option applies, old chips are inert
  selection-context.spec.ts       # canvas selection as chips, "rename this" targets the selected step, the chip X deselects
  chat-forms-context.spec.ts      # the assistant lists the fields of the selected task from its stored form; a form request changes nothing
  dmn-chat.spec.ts                # decision requests through the router: table created, row edited from a chip, decision questions, router failure falls back
  dmn-both.spec.ts                # process plus decisions in two commits, offer card when the second fails
  templates.spec.ts               # template loads without a key, two-pool template, double click loads once
  app-render-draft.spec.ts        # an AI render never becomes a manual draft
  differential.spec.ts            # incremental vs full path: built-in scenarios plus every regression fixture
  placement.spec.ts               # new shapes land next to their source
  reset.spec.ts                   # reset, restore, edit history
  canvas-chrome.spec.ts           # controls reachable, fit inside the canvas and clear of its chrome
  errors.spec.ts                  # plain-language provider errors, cancel, submit before canvas
  workspace.spec.ts               # multi-diagram isolation and rename
  export.spec.ts                  # PNG export, backup restore
  multitab.spec.ts                # multi-tab guard
  vision.spec.ts                  # image attachment
  empty-state.spec.ts, onboarding.spec.ts, i18n.spec.ts
  mock-llm-server.mjs             # deterministic OpenAI-compatible SSE server
  fixtures/
    coverage-valid.bpmn           # extended node/event/loop coverage
    nested-boundary.bpmn          # boundary inside a subprocess
    transaction.bpmn              # transaction with children
    event-subprocess.bpmn         # triggered event subprocess
    nested-lanes.bpmn             # childLaneSet hierarchy
    participant-message.bpmn      # participant message-flow endpoints
    partial-unsupported.bpmn      # skipped-element report
    sketch.png                    # image attachment
    regressions/                  # Copy diagnostics reports promoted to fixtures
```

## Pipeline

Single semantic path — user prompt → LLM returns a full RichGraph JSON → normalize → semantic validate → diff against the graph currently on canvas → apply → serialize to BPMN 2.0 XML → lay out → validate → import into bpmn-js.

- Import path: a `.bpmn` file read from the toolbar → `importBpmnXml` parses with `bpmn-moddle`, maps processes, pools, nested lanes, message flows including participant endpoints, artifacts, boundary events (including inside subprocesses), subprocesses, event subprocesses, transactions, call activities, loops, timer details and the supported event definitions to RichGraph, then joins the same normalize → semantic validate → layout → import path. DI is ignored and recomputed. Unsupported element types and flows that change scope are rejected with a list instead of being silently dropped. A pool with no lanes receives a synthetic lane so its process membership survives the multi-pool renderer.
- Agent stage: when the graph exists and the prompt looks like a question, `determineIntent` classifies it as `talk` or `modify`. `talk` calls `explainRichGraph` with the graph and appends the answer without mutating state; `modify` continues to the edit path. A router failure falls back to `modify`.
- Repair stage: errors from `validateGraphSemantics` are fed back to one `repairRichGraph` call. If the repaired graph still fails, the normal blocker surfaces the remaining errors.
- Review stage: for an existing graph, `diffGraphs` sets `structural` when the pool ids differ, the lane ids differ, the process kind changes, a cross-pool flow is added or removed, or more than 30% of the existing elements are created, removed or updated. A structural diff with at least one op asks for confirmation (`Apply structural change?` with a per-element summary) before rendering. Smaller edits, including a few added or removed elements, skip the prompt.
- First prompt on empty state → `analyzeRichGraph(prompt)`. With an attached image, `analyzeRichGraphFromImage` sends the image as semantic input only and the result goes through the same normalize, semantic validate and repair path; an existing diagram is replaced only after a confirmation.
- Request stage: every model call streams through `streamLLMResponse`. The stream fails after 60 s without any part (once the first part has arrived) or 5 minutes in total, retryable statuses (429/5xx) retry, and a cancel aborts the call and stops validation and rendering. Provider errors are mapped to plain language by `providerErrors.ts`; schema and truncation retries are recorded in diagnostics.
- Subsequent prompts → `editRichGraph(stripForEdit(currentGraph), prompt)`, which returns the fully updated RichGraph (no diffs, no patches).
- Parse stage: fence stripping and `preprocessRichGraph`; one schema retry on failure; one compact retry when the model hits its output limit. The analyze prompt already asks for compact output — no `layout`, `description` and `attributes` only when essential, short ids — and forbids dropping any step, event, flow or artifact.
- Ops stage: for an existing graph, `proposeGraphOps` asks for a compact `{ ops }` plan. `applyGraphEditPlan` applies it to a copy, validates the result and returns the new graph. `needsFullGraph` or any invalid op falls back to `editRichGraph`.
- Diff stage: `graphDiff` compares the previous and next graphs. When `sameContainers` confirms pools, lanes and process identity are unchanged, or every op is `update-element`, `applyGraphOps` patches the live canvas from the target diagram and `applyVerify` checks the result (see [Incremental apply](#incremental-apply-and-kill-switches)). If an op is unsupported, the apply throws or verification finds a difference, the pre-apply XML is restored and the full import runs, capturing and restoring existing shape positions and re-routing connections. Pool/lane/process changes rebuild the XML and require the explicit discard dialog.
- Semantic stage: `validateGraphSemantics` runs on the normalized graph before any XML is emitted. Errors (duplicate ids, dangling endpoints, invalid event definition for the event type, bad boundary host, unpaired link, gateway with no in/out flow) set the amber warning list and abort the import; warnings (no start, multiple starts, missing end, boundary without trigger, one-out exclusive/event-based gateway) continue to render. BPMN permits a process with no Start Event, so that case is a warning, not a blocker. The validator is a pure module and is covered by `semanticValidate.selfcheck.ts`.
- Render stage: `richGraphToRenderGraph` runs `normalizeRichGraph` first, then assigns coordinates for missing layout; `graphToXml` emits BPMN semantics + DI. Artifacts (`bpmn:TextAnnotation`, `bpmn:DataStoreReference`, `bpmn:Group`) take no lane; they sit on the base grid and the layout stage places them with their host. In a collaboration, an artifact's process comes from its `association` partner and a group's from one of its members; only leftovers fall back to the first process.
- Link events: a pair of intermediate events with `eventDefinition: 'link'` and the same `linkName` is emitted as `bpmn:linkEventDefinition`; the pair is never joined by a sequence flow. A missing or unmatched `linkName` raises a `link-unpaired` normalize warning and a semantic error, which blocks the import. Groups emit a `bpmn:Group` plus a `bpmn:CategoryValue`, and members reference it through `categoryValueRef`.
- Layout stage: `autoLayoutXml` sends that XML to `layout.worker.ts`, which runs the forked engine in `src/lib/layoutEngine/` (from `bpmn-auto-layout` 2.0.0-alpha.2). The call times out after 5 s. In Node (selfchecks) the same call runs inline instead of in a worker.
- Layout validation: `validateLayoutXml` (bpmn-moddle + geometry) rejects output with `pool-gap`, `participant-order`, `edge-diagonal`, `edge-through-shape`, `node-outside-lane`, `lane-outside-participant`, `node-overlap`, `subprocess-child-outside`, `subprocess-child-overlap`, `gateway-same-row`, or `parse-error`.
- Fallback rule: a layout failure, validator rejection, or unparsable laid-out XML renders the base XML and adds a warning to the amber banner. A parse error in the base XML still aborts the import.
- XML validation: `bpmnValidate` parses the final XML with bpmn-moddle before import. Parse errors abort the import; advisory warnings reach the amber banner.
- `layoutConnections` then routes only connections that still lack DI waypoints; laid-out edges keep their worker waypoints.
- Persistence happens only after a successful render; `meta.updatedAt` and `meta.editHistory` are written by the app, not the model.
- The chat only ever displays `richGraph.description` — element metadata stays internal.
- On page reload, the app restores the active diagram from `localStorage`. The default diagram keeps the unsuffixed keys (`bpmn-studio.richGraph.v2` and `bpmn-studio.graphSnapshots.v2` for the graph and undo snapshots, `bpmn-studio.chat.v1`, `bpmn-studio.canvasDraft.v1`); only v2 is written. At load, v0.3.x data in `*.richGraph.v1` and `*.graphSnapshots.v1` (every diagram in the workspace) is moved to v2 and the v1 key removed once the v2 copy is written, so a rollback to v0.3.x finds an empty workspace; data that cannot be moved or read stays in v1 and shows in the diagnostics; data from a newer version (v3 or later) is never read, written or removed; every other diagram uses the same key with an `@<diagramId>` suffix, and the diagram list lives in `bpmn-studio.workspace.v1`.

## Incremental apply and kill switches

Both paths start from one target: `buildDiagramXml` runs `graphToXml`, auto-layout and validation once. The full path imports that XML. The incremental path patches the live canvas from it:

1. **Semantics.** Business objects are copied from the target with bpmn-js `moddleCopy`; the target XML is parsed with a separate `BpmnModdle` so ids are not already claimed. References that `moddleCopy` skips (`attachedToRef`, `dataStoreRef`, `categoryValueRef`) are re-wired.
2. **Placement.** A new shape takes its offset from an anchor neighbour in the target layout (a boundary event anchors on its host first) and applies it to the anchor's live position; a collision is nudged to the first free spot.
3. **Re-routing.** Only connections touching changed elements are re-routed.
4. **Verification.** After the apply the canvas is read back (`importBpmnXml(saveXML())`), container ids are aligned and the result is compared with the target graph. Any difference restores the pre-apply XML and takes the full path.

Every fallback is recorded in local diagnostics with a code, the op list and the difference:

| Code | Meaning |
|---|---|
| `incremental-unsupported` | an op has no incremental form (for example a `group` patch or a lane move), or its patch was rejected before any change |
| `incremental-mismatch` | the canvas read back differently from the target |
| `incremental-threw` | the apply threw midway; the pre-apply XML was restored |

Two kill switches force the full path (`src/lib/applyVerify.ts`):

- build time: `VITE_INCREMENTAL_APPLY=false`;
- runtime, per browser: `localStorage['bpmn-studio.debug.forceFullImport'] = '1'`.

### Bug intake

A user clicks **Copy diagnostics** on an error banner. The report becomes a fixture in `e2e/fixtures/regressions/` (see `example-notify-legal.json`) and `e2e/differential.spec.ts` runs it through both paths, which must produce semantically identical diagrams.

## Development

```bash
# Type check + build
bun run build

# Lint
bun run lint

# Selfchecks + unit tests (Node 22.20+ — required by jsdom→undici 8 and the layout engine)
bun run test

# Unit tests only
bun run test:unit

# Selfchecks only
bun run test:selfcheck

# Browser E2E (Playwright + mock OpenAI-compatible server)
bunx playwright install chromium
bun run e2e                          # full gate / release check: production build, all viewports, 4 workers
bun run e2e:quick                    # fix rounds: skips the @viewport-matrix tests (every size but 1280x900)
bun run e2e:quick -- e2e/import.spec.ts   # one spec
bunx playwright test --last-failed   # rerun only what failed
bun run e2e:dev                      # same as e2e:quick, on the Vite dev server instead of a production build
```

E2E runs in parallel (4 workers locally, 2 on CI; `E2E_WORKERS=<n>` overrides). By default it builds into `dist-e2e/<port>` and serves that with `vite preview`, so it tests the shipped bundle and never touches `dist/`. `E2E_SERVER=dev` serves the Vite dev server instead. Each worker uses its own `/w<n>` URL prefix on the mock server, so the mock's `/__count` counters do not mix. Parallel agents set `E2E_PORT` and `MOCK_LLM_PORT` as before. `e2e/live/` (real site, real key) is not part of the default run.

```bash
# Live corpus against a real provider (needs an API key; manual, never in CI)
bun run eval:live
```

CI (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests. It sets up Bun and Node 22.20, then runs `bun install --frozen-lockfile`, `bun run build` and `bun run lint`. Unit and E2E tests run locally before a release, or through the manual Full tests workflow (`.github/workflows/full-tests.yml`: `bun run test`, then Chromium install and `bun run e2e`). The selfcheck runner is `scripts/run-selfchecks.mjs`; Vitest runs `src/**/*.test.ts(x)`.

Final counts on this branch: `bun run test` runs 16 selfcheck files and 3123 Vitest tests in 297 files (as listed by `bunx vitest list src`), and `bunx playwright test --list` lists 424 E2E tests in 65 spec files. The Vitest files sit next to the code they cover (`src/**/*.test.ts(x)`: store, chat hook, transport, storage modules, workspace, tab sync, provider errors, friendly messages, apply verification, incremental placement, i18n, templates, the state invariant, scope freeze, JSON mode, the property tests and more). The live corpus and precision scenarios under `eval/` are excluded from `bun run test` and run only with `bun run eval:live` (the scoring code has key-free tests in `src/lib/evalPrecision.test.ts`).

Selfcheck files (16):

- `autoLayout.selfcheck.ts`
- `bpmnImport.selfcheck.ts`
- `bpmnValidate.selfcheck.ts`
- `graphDiff.selfcheck.ts`
- `graphToXml.selfcheck.ts`
- `layoutValidate.selfcheck.ts`
- `llmTransport.selfcheck.ts`
- `providers.selfcheck.ts`
- `richGraphNormalize.selfcheck.ts`
- `richGraphParse.selfcheck.ts`
- `richGraphOps.selfcheck.ts`
- `richGraphSchema.selfcheck.ts`
- `richGraphStrip.selfcheck.ts`
- `richGraphToRender.selfcheck.ts`
- `semanticRender.selfcheck.ts`
- `semanticValidate.selfcheck.ts`

The layout selfchecks run against `src/lib/fixtures/`: `twoPool.bpmn` and `rich.bpmn` (semantic XML in, laid-out XML out, re-parsed), `rich-laid-out.bpmn` (checked-in alpha output that must satisfy every invariant), and `participant-order.bpmn` (message flow + link pair). Unit tests cover the store, chat hook smoke behavior, auto-layout inline fallback and LLM usage/truncation retry.

Additional fixtures:

- `artifacts.bpmn` — one pool with a text annotation and a data store reference, each joined to a task by an `association`, plus an expanded subprocess.
- `two-pool-detached.bpmn` — a main pool and a detached second pool, a group whose member carries `categoryValueRef`, and one message flow across the pools.
- `link.bpmn` — a paired `link` throw/catch with a shared `linkName`, no sequence flow between them.
- `participant-order.bpmn` — cross-pool message flow plus a link pair; guards DI participant order.
- `contract-laid-out.bpmn` — real three-lane contract diagram with subprocess internals.
- E2E-only fixtures add nested lanes, nested boundary, transaction, event subprocess and participant message flows.

## Live verification

A manual DeepSeek + Chromium run (2026-10-24) submitted a two-pool contract prompt that asked for every new type at once. The app rendered:

- two participants, `Contract Management` and `Contract Draft Subprocess`, 80 px apart, with the second pool below the first;
- one text annotation, one data store reference and one group, with the group's bounds enclosing its member;
- a paired `link` throw/catch with no sequence flow between them;
- zero diagonal edges and zero edges crossing unrelated shapes;
- a `.bpmn` export that re-parsed with the same invariants, with no amber fallback banner.

This is happy-path evidence for the artifact and link paths, not a claim of pixel fidelity with a hand-drawn reference. Overlay-only features (sticky notes, numbered badges, custom `+` markers) remain out of scope.

### Agent loop

The same live setup was used to exercise the agent loop:

- a question about the approval gateway made two API posts (intent classification + explanation), returned an answer that cited `gateway_approval` and the two end events, and left every element id and flow unchanged;
- a graph seeded with an invalid `link` StartEvent plus a rename prompt made two posts (edit + repair), removed the invalid event definition, and rendered 24 shapes with only the existing lane-coverage warnings;
- a lane-change prompt opened the custom review modal with `1 elements updated`; choosing **Apply change** added the `Legal` lane and moved the task; repeating the prompt and choosing **Keep current diagram** left the lane and task unchanged;
- a rename command returned one ops plan in a single API call and applied without a full-graph response.

## Layout notes

- The layout engine is vendored from `bpmn-auto-layout` 2.0.0-alpha.2 (MIT, Camunda Services GmbH) into `src/lib/layoutEngine/`; upstream changes are taken by hand and every engine change is recorded in its `UPSTREAM.md`.
- Layout is rule-based (alpha's own algorithm), not model-driven: the LLM never emits coordinates for this stage.
- Participant left edges can be ragged — the alpha lays out pools independently, so lane bands may not share a common left edge. Cosmetic.
- Nested lanes are emitted as recursive `childLaneSet`; the base emitter expands a parent lane over its child lanes, and the auto-layout stage refines the final DI.
- Same-plane subprocess children are checked inside the parent; nested-plane children are checked for overlap rather than parent bounds because they use a separate DI coordinate plane.
- If layout or the validator fails, the base XML still renders; only a base-XML parse error blocks the import.

## Supported node types

`bpmn:StartEvent`, `bpmn:EndEvent`, `bpmn:Task`, `bpmn:UserTask`, `bpmn:ServiceTask`, `bpmn:ScriptTask`, `bpmn:ManualTask`, `bpmn:SendTask`, `bpmn:ReceiveTask`, `bpmn:BusinessRuleTask`, `bpmn:ExclusiveGateway`, `bpmn:InclusiveGateway`, `bpmn:ComplexGateway`, `bpmn:ParallelGateway`, `bpmn:EventBasedGateway`, `bpmn:IntermediateThrowEvent`, `bpmn:IntermediateCatchEvent`, `bpmn:DataObjectReference`, `bpmn:SubProcess`, `bpmn:Transaction`, `bpmn:CallActivity`, `bpmn:BoundaryEvent`, `bpmn:TextAnnotation`, `bpmn:DataStoreReference`, `bpmn:Group`

Element fields beyond `id`/`type`/`name`/`laneId`:

| Field | Applies to | Meaning |
|---|---|---|
| `eventDefinition` | events | `message`, `timer`, `signal`, `error`, `escalation`, `conditional`, `link`, `terminate`, or `compensate` |
| `timer` | timer events | `{ type: "duration" \| "date" \| "cycle", value: string }`; emitted as `timeDuration`/`timeDate`/`timeCycle` |
| `loop` | tasks and subprocesses | `standard` loop or `sequential`/`parallel` multi-instance, with optional condition/cardinality/completion condition |
| `text` | `bpmn:TextAnnotation` | note body; `name` is an internal short label only — `bpmn:textAnnotation` has no `name` attribute, so the emitter does not write it |
| `linkName` | `link` events | pair key; the throw and catch must share it and are never joined by a sequence flow |
| `group` | any element except `bpmn:Group` | name of the owning `bpmn:Group` frame |
| `calledElement` | `bpmn:CallActivity` | called process id |
| `transaction` | `bpmn:Transaction` | optional `{ method?: "##Compensate" \| "##Image" \| "##WebService", protocol?: string }` |
| `triggeredByEvent` | `bpmn:SubProcess` | event subprocess; exactly one triggered start event, no sequence flows |
| `isForCompensation` | activities | marks a compensation handler |
| `subprocessId` | flow nodes | parent subprocess/transaction id |
| `attachedTo` | `bpmn:BoundaryEvent` | host activity id |
| `cancelActivity` | `bpmn:BoundaryEvent` | `false` for non-interrupting boundaries |

Lanes are flat records with `id`, `name`, `order`, optional `poolId`, optional `parentLaneId`, and optional `role`/`responsibilities`. `parentLaneId` represents a BPMN `childLaneSet`; `order` is the position among siblings, not a global row. The importer, normalizer, emitter and renderer preserve this hierarchy.

Flows use `kind`: `sequence`, `message` (cross-pool), or `association` (artifact to a flow node). A message flow may use a participant/pool id as an endpoint in a collaboration with at least two pools. A group is a frame, not a container — it has no flows and no lane.

## License

MIT
