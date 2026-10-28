# BPMN AI Studio

AI-powered BPMN 2.0 diagram editor. Describe a business process in natural language and the AI builds or edits the diagram for you.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **English and Indonesian UI** — a small in-repo dictionary (`src/i18n/`, no library). The locale is detected from the browser, persisted, and switchable in Settings. Model prompts, diagnostics and ids stay English; model answers follow the language the user writes in
- **Empty state with examples** — a new diagram offers example prompt chips; the properties panel starts collapsed and DeepSeek is the default provider with a short key walk-through (hidden for the custom router)
- **Multiple diagrams** — a workspace keeps a diagram list with a per-diagram graph, chat, snapshots and canvas draft in `localStorage`; create, rename, delete and switch from the header
- **Image input** — attach a photo, whiteboard or screenshot and the model extracts the process semantically (no coordinates); disabled for providers without vision, such as DeepSeek chat. A replace confirmation protects an existing diagram
- **First-run privacy gate** — explains that prompts/diagrams go to the selected provider and the key stays in browser storage; acknowledged once
- **Full-state semantic editing** — every follow-up prompt returns the complete updated diagram; edits are always coherent
- **Persisted chat** — the last 50 messages survive a reload; the last five edit prompts are also sent to the model as `[HISTORY]` so follow-ups such as "undo that" have context
- **Completion feedback** — a toast reports generated/updated diagrams, answers, imports and restores; a hidden tab gets a title marker until you return
- **Token visibility** — the prompt row shows the token total of the last request
- **Local diagnostics** — a capped local log records prompt, import, render and restore failures; error banners expose **Copy diagnostics**
- **Cancel, progress and timeouts** — the UI shows elapsed seconds and the number of elements streamed so far while the model writes. A request fails after 60 s of silence once the provider has started streaming (`REQUEST_IDLE_TIMEOUT_MS`; reasoning parts count as activity, so thinking models are not cut off) or 5 minutes in total per model call (`REQUEST_MAX_MS`), not after a fixed budget. Cancel aborts the model call, stops validation and rendering, and frees the prompt, so a second prompt cannot race the first
- **Plain-language messages** — provider failures (401, 402, 404, 429, network) become sentences with the provider name; warnings and review lines use element names instead of ids; cosmetic auto-fixes go to diagnostics only, while content-affecting repairs stay visible; a second truncated response explains how to split the request
- **Pools and lanes** — multi-pool collaborations with nested lanes (`childLaneSet`), content-driven lane heights and cross-pool flows as message flows
- **Nested lanes and subprocess geometry** — nested lanes round-trip through import, normalization, XML emission and renderer rows; subprocess children are checked for containment on a shared DI plane and overlap on nested planes
- **Artifacts and off-page links** — text annotations, data stores and groups; paired `link` events as off-page connectors; a detached lower box becomes a second pool, never a lane-less subprocess
- **Deterministic placement for new types** — artifacts skip lane assignment, and in a multi-pool diagram each artifact joins the pool of its association partner (a group joins a member's pool)
- **Automatic layout** — generated XML is laid out by `bpmn-auto-layout` (pinned 2.0.0-alpha.2): 80 px pool gaps, gateway branches spread across rows, orthogonal edges routed around shapes. Layout runs in a Web Worker with a 5 s timeout; if layout or its validator fails, the base XML renders with an amber warning
- **Semantic validation before render** — duplicate ids, dangling references, invalid event definitions, boundary hosts/triggers, unpaired links and gateway degree errors block the import; warnings (no start, multiple starts, missing end, degenerate gateways) render with an amber banner
- **Explain mode and semantic repair** — question-shaped prompts are routed to a read-only explanation instead of an edit; a failed semantic check triggers one bounded repair pass before the render is blocked
- **Model-emitted ops** — local edits return a compact operation plan (update/create/remove element or flow) that is applied deterministically; structural requests fall back to the full-graph edit. Set `VITE_OPS_EDIT=false` to disable the ops path.
- **Hybrid apply with verification** — every edit builds one target diagram (`graphToXml`, auto-layout, validation). When pools, lanes and process identity are unchanged, or only existing elements are updated (all ops are `update-element`), the live canvas is patched in place from that target: business objects are copied with bpmn-js `moddleCopy`, new shapes are placed relative to an anchor neighbour, and only connections touching changed elements are re-routed. After every incremental apply the canvas is read back and compared semantically with the target; a mismatch or a throw restores the pre-apply XML and takes the full import. See [Incremental apply](#incremental-apply-and-kill-switches)
- **Structural review** — an edit that changes the set of pools or lanes, changes the process kind, adds or removes a cross-pool flow, or changes more than 30% of the existing elements opens an in-app review dialog (`Apply structural change?`) with a per-element summary and safe-action focus. Smaller element and flow edits apply without a dialog. Pool/lane/process changes use an explicit destructive discard dialog. The same dialog handles `.bpmn` import replacement
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, DeepSeek (default), or any OpenAI-compatible proxy
- **Onboarding** — provider key links and steps, explicit Test connection (with plain-language errors for every provider), and an Explore sample button that works without a key
- **No backend required** — BYOK, RichGraph JSON, deterministic layout and browser storage; there is no server-side account, database or proxy
- **Private-beta hardening** — provider keys can be cleared from Settings, prompts disclose that content goes to the provider, and `public/_headers` adds CSP and related security headers on Cloudflare Pages
- **Lazy canvas** — bpmn-js and the properties panel load as a separate async chunk, keeping the main bundle at ≈865 KB (≈245 KB gzip)
- **Import and export** — open a `.bpmn` file from the toolbar and edit it with the assistant; download the current diagram as `.bpmn`, `.svg` or `.png`. Imported XML is converted to RichGraph; unsupported elements are skipped and listed, and layout is recomputed
- **Workspace backup and restore** — export all diagrams with their chats and manual canvas edits to one JSON file and restore it later as imported diagrams. Invalid entries are skipped and counted, a storage failure leaves no half-written import, and the backup never contains settings or the API key
- **Multi-tab guard** — when another tab deletes or switches away from the active diagram, or changes its stored data, a dialog offers a reload instead of silently overwriting
- **Multiline prompt** — Enter submits, Shift+Enter adds a line, and the field grows up to its max height
- **Persistent state** — the current diagram is stored as a RichGraph JSON in `localStorage` and re-rendered on reload
- **Manual-edit persistence** — canvas edits are saved as a draft tied to the current graph revision and restored after reload; before an AI edit the live canvas is re-imported so manual additions, renames and deletions reach the model and the next saved graph
- **Undo AI change** — the last five applied states are stored locally with their exact XML; the labelled **Undo AI change** button shows the snapshot count and a redo control undoes the restore. A snapshot is taken only after a successful render, and a reset starts a clean session (applied state cleared, history kept)
- **Bounded edit history** — last 20 edits kept in `meta.editHistory`; a manual canvas edit keeps it
- **Live evaluation corpus** — `bun run eval:live` runs four concrete prompts and two vague prompts against a real provider with semantic and layout invariants. It needs an API key, is manual, and never runs in CI
- **Differential and regression tests** — the same edit scenarios run through the incremental and the full path and must produce semantically identical diagrams; a diagnostics report copied with **Copy diagnostics** becomes a fixture in `e2e/fixtures/regressions/`

## Current status

The `feat/future-development` round (Tasks 0–19) is complete: every confirmed defect, robustness risk and non-technical-user finding from [FUTURE.md](FUTURE.md) is resolved, each with a named test in [KNOWN-ISSUES.md](KNOWN-ISSUES.md). Twelve documented product limits remain in KNOWN-ISSUES.md. [FUTURE.md](FUTURE.md) keeps the open decisions, rabbit holes, deferred release gates and parked items. Where the product is going next:

- [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md) — the layer model (Model, Harness, Tools and Environment, Brain), deployment tiers (local BYOK, self-hosted, managed SaaS) and a per-component status table.
- [docs/MILESTONES.md](docs/MILESTONES.md) — milestones M0–M6; the next one is the M1 closed alpha for non-technical testers.

See [DEPLOY.md](DEPLOY.md) for the private-beta hosting and access checklist. Historical plans and issue drafts live in [docs/archive/](docs/archive/).

The main open risks are:

- the API key is stored in `localStorage` (BYOK has no server-side scope/revocation), though Settings can clear it and the copy says it goes to the provider;
- rare BPMN types and unknown event definitions are still skipped above the supported subset;
- a pool/lane/process change cannot preserve manual positions safely, so it keeps the explicit discard dialog;
- `bpmn-auto-layout` is a pinned pre-release, and participant left edges can be ragged;
- storage is `localStorage` only; there is no sync between devices (use workspace backup);
- the lazy canvas chunk is ≈1.56 MB, though the initial main chunk is ≈865 KB.

Manual canvas edits persist through reload and are reconciled into the AI context before an edit; the last five applied states can be restored with their exact XML, and a redo control undoes a restore. Nested lanes, transactions, call activities, event subprocesses, participant message-flow endpoints, complex gateways, compensation activities, artifacts and link events are covered by round-trip checks and local E2E.

The live checks with DeepSeek and one image-capable provider, and `bun run eval:live`, are deferred to the M1 release gate (see [FUTURE.md](FUTURE.md) and [docs/MILESTONES.md](docs/MILESTONES.md)) because they need an API key. The only live evidence on record is the 2026-10-24 DeepSeek run in [Live verification](#live-verification). No backend or coordinate-owning model is involved.

Canvas overlays — sticky notes, numbered badges, `+` markers — are out of scope. The canvas renders the BPMN diagram and nothing else; annotations belong to `bpmn:TextAnnotation` nodes in the graph.

## Tech stack

| Layer | Library |
|---|---|
| UI | React 19, Tailwind CSS, Radix UI |
| State | Zustand |
| BPMN rendering | bpmn-js 18 |
| Auto-layout | `bpmn-auto-layout` 2.0.0-alpha.2 (MIT, pinned) in a Web Worker |
| LLM transport | Vercel AI SDK v6 (`ai`, `@ai-sdk/*`) |
| Schema validation | Zod v4 |
| Build | Vite 8, TypeScript 6 |
| Tests | Vitest 5, jsdom 30, Testing Library, Playwright Chromium |
| CI | GitHub Actions (`build`, `lint`, selfchecks, Vitest, Playwright Chromium) |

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

## Project structure

```
src/
  features/
    bpmn/
      BpmnCanvas.tsx               # bpmn-js modeler, properties panel, zoom, export (BPMN/SVG/PNG), backup, warnings
      BpmnModelerContext.tsx       # shares the modeler instance with the chat; importBpmnFile waits for the lazy modeler
      BpmnImporterModule.ts        # forwards import warnings onto the event bus
      canvasSync.ts                # buildDiagramXml, renderToModeler, position capture/restore, fit
    chat/
      ChatWindow.tsx               # floating prompt card + response panel
      chatHistoryStorage.ts        # last 50 messages per diagram
      imageAttachment.ts           # image validation (png/jpeg/webp, 4 MB) and reading
      opsSummary.ts                # per-element change summary for the review dialog
      hooks/useChatLogic.ts        # submit, diff/apply, render, persistence, cancel
      components/                  # prompt card, response panel, alert banners, empty state,
                                   # completion toast, ConfirmDialog (review/discard/replace)
      types.ts
  components/
    SettingsModal.tsx
    DiagramsModal.tsx              # workspace: list, create, rename, delete, switch, backup
    OnboardingGate.tsx             # first-run privacy gate
    ResetConfirmModal.tsx
    ErrorBoundary.tsx
    ui/                            # button, dialog, input, textarea
  i18n/
    en.ts, id.ts                   # UI dictionaries
    index.ts, locale.ts            # t(), locale detection and persistence
  lib/
    providers/                     # OpenAI / Anthropic / Gemini / DeepSeek / Router adapters
    providerModels.ts              # model-list fetch and Test connection
    providerErrors.ts              # status -> plain-language provider errors
    skill.ts                       # analyze / edit / ops / explain / repair / intent / image prompts
    llmLimits.ts                   # MAX_TOKENS, idle and max request timeouts, retryable statuses
    llmTransport.ts                # streamLLMResponse, analyzeRichGraph(+FromImage), editRichGraph, [HISTORY]
    usage.ts                       # token usage normalization
    diagnostics.ts                 # capped local log, coded fallbacks, Copy diagnostics
    friendlyMessages.ts            # names instead of ids, normalize/semantic messages in plain words
    richGraphSchema.ts             # Zod schema for RichGraph
    richGraphStorage.ts            # load/save/clear + editHistory cap
    workspace.ts                   # diagram list, per-diagram storage keys, backup export/import
    tabSync.ts                     # multi-tab guard (storage events)
    canvasDraftStorage.ts          # manual canvas XML draft keyed by graph revision
    graphSnapshotStorage.ts        # last 5 graph/XML snapshots for restore
    richGraphParse.ts              # extractJson + preprocessRichGraph (tsx-friendly)
    richGraphNormalize.ts          # prunes dangling flows, repairs lanes/ids/pools
    richGraphOps.ts                # model edit plan -> deterministic graph operations
    bpmnImport.ts                  # BPMN XML -> RichGraph, loss report, unsupported-element rejection
    semanticValidate.ts            # semantic rules: ids, starts, event defs, boundary, links, gateways
    richGraphStrip.ts              # edit-ready graph: strips layout/description/custom
    richGraphToRender.ts           # RichGraph -> RenderGraph (topological auto-layout)
    graphToXml.ts                  # RenderGraph -> BPMN 2.0 XML
    autoLayout.ts                  # worker-backed bpmn-auto-layout call, 5 s timeout
    layout.worker.ts               # module worker running bpmn-auto-layout off the main thread
    layoutValidate.ts              # geometry invariants on laid-out XML
    fixtures/                      # layout: twoPool.bpmn, rich.bpmn, rich-laid-out.bpmn,
                                   # contract-laid-out.bpmn, artifacts.bpmn,
                                   # two-pool-detached.bpmn, link.bpmn, participant-order.bpmn
    bpmnValidate.ts                # bpmn-moddle pre-validation of generated XML
    graphDiff.ts                   # structural diff -> GraphOp list, structural flag, sameContainers
    applyGraphOps.ts               # patches the live canvas from the target diagram (moddleCopy)
    applyVerify.ts                 # read-back verification, fallback codes, kill switches
    incrementalPlacement.ts        # anchor-relative placement and collision nudging
    containerIds.ts                # aligns re-imported pool/process ids to the reference graph
    exportPng.ts                   # SVG -> PNG
    fitViewport.ts                 # fit inside the free area between floating chrome
    graphSchema.ts                 # shared NodeType enum
    coordSystem.ts                 # logical grid -> pixel (CELL_SIZE=100)
  store/
    useAppStore.ts                 # Zustand store: settings, locale, richGraph, import warnings, usage
  test files                       # *.test.ts(x) unit tests (Vitest) and *.selfcheck.ts
eval/                              # key-gated live corpus (bun run eval:live), never in CI
docs/
  AGENT-ARCHITECTURE.md            # layer model, deployment tiers, component status
  MILESTONES.md                    # M0-M6 plan
  archive/                         # historical plans and issue drafts
  superpowers/plans/               # execution plans
```

Deployment and release: `DEPLOY.md`, `wrangler.toml`, and `public/_headers`.


E2E (`e2e/`, 66 tests in 13 spec files; the shared helpers are `helpers.ts`):

```
e2e/
  app.spec.ts                     # import, explain, repair, dialog, incremental/fallback preservation
  differential.spec.ts            # incremental vs full path: built-in scenarios plus every regression fixture
  placement.spec.ts               # new shapes land next to their source
  reset.spec.ts                   # reset, restore, edit history
  canvas-chrome.spec.ts           # controls reachable, fit clear of floating chrome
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
- Layout stage: `autoLayoutXml` sends that XML to `layout.worker.ts`, which runs `bpmn-auto-layout` 2.0.0-alpha.2. The call is disabled with `VITE_AUTO_LAYOUT=false` and times out after 5 s. In Node (selfchecks) the same call runs inline instead of in a worker.
- Layout validation: `validateLayoutXml` (bpmn-moddle + geometry) rejects output with `pool-gap`, `participant-order`, `edge-diagonal`, `edge-through-shape`, `node-outside-lane`, `lane-outside-participant`, `node-overlap`, `subprocess-child-outside`, `subprocess-child-overlap`, `gateway-same-row`, or `parse-error`.
- Fallback rule: a layout failure, validator rejection, or unparsable laid-out XML renders the base XML and adds a warning to the amber banner. A parse error in the base XML still aborts the import.
- XML validation: `bpmnValidate` parses the final XML with bpmn-moddle before import. Parse errors abort the import; advisory warnings reach the amber banner.
- `layoutConnections` then routes only connections that still lack DI waypoints; laid-out edges keep their worker waypoints.
- Persistence happens only after a successful render; `meta.updatedAt` and `meta.editHistory` are written by the app, not the model.
- The chat only ever displays `richGraph.description` — element metadata stays internal.
- On page reload, the app restores the active diagram from `localStorage`. The default diagram keeps the original keys (`bpmn-studio.richGraph.v1`, `bpmn-studio.chat.v1`, `bpmn-studio.graphSnapshots.v1`, `bpmn-studio.canvasDraft.v1`); every other diagram uses the same key with an `@<diagramId>` suffix, and the diagram list lives in `bpmn-studio.workspace.v1`.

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

# Selfchecks + unit tests (Node 22.20+ — required by jsdom→undici 8 and bpmn-auto-layout 2.0)
bun run test

# Unit tests only
bun run test:unit

# Selfchecks only
bun run test:selfcheck

# Browser E2E (Playwright + mock OpenAI-compatible server)
bunx playwright install chromium
bun run e2e

# Live corpus against a real provider (needs an API key; manual, never in CI)
bun run eval:live
```

CI (`.github/workflows/ci.yml`) sets up Bun and Node 22.20, then runs `bun install --frozen-lockfile`, `bun run build`, `bun run lint`, `bun run test`, installs Chromium, and runs `bun run e2e`. The selfcheck runner is `scripts/run-selfchecks.mjs`; Vitest runs `src/**/*.test.ts(x)`.

Final counts on this branch: `bun run test` runs 16 selfcheck files and 181 Vitest tests in 28 files, and `npx playwright test` lists 67 E2E tests. The Vitest files sit next to the code they cover (`src/**/*.test.ts(x)`: store, chat hook, transport, storage modules, workspace, tab sync, provider errors, friendly messages, apply verification, incremental placement, i18n and more). The live corpus under `eval/` is excluded from `bun run test` and runs only with `bun run eval:live`.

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

- `bpmn-auto-layout` 2.0.0-alpha.2 is pinned; it is MIT and pre-release, so upgrades are deliberate.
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
