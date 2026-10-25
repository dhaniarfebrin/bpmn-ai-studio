# BPMN AI Studio

AI-powered BPMN 2.0 diagram editor. Describe a business process in natural language and the AI builds or edits the diagram for you.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **First-run privacy gate** — explains that prompts/diagrams go to the selected provider and the key stays in browser storage; acknowledged once
- **Full-state semantic editing** — every follow-up prompt returns the complete updated diagram; edits are always coherent
- **Persisted chat** — the last 50 messages survive a reload
- **Completion feedback** — a toast reports generated/updated diagrams, answers, imports and restores; a hidden tab gets a title marker until you return
- **Token visibility** — the prompt row shows the token total of the last request
- **Local diagnostics** — a capped local log records prompt, import, render and restore failures; error banners expose **Copy diagnostics**
- **Cancel and progress** — cancel an in-flight request; the UI shows elapsed seconds while the model works
- **Pools and lanes** — multi-pool collaborations with nested lanes (`childLaneSet`), content-driven lane heights and cross-pool flows as message flows
- **Nested lanes and subprocess geometry** — nested lanes round-trip through import, normalization, XML emission and renderer rows; subprocess children are checked for containment on a shared DI plane and overlap on nested planes
- **Artifacts and off-page links** — text annotations, data stores and groups; paired `link` events as off-page connectors; a detached lower box becomes a second pool, never a lane-less subprocess
- **Deterministic placement for new types** — artifacts skip lane assignment, and in a multi-pool diagram each artifact joins the pool of its association partner (a group joins a member's pool)
- **Automatic layout** — generated XML is laid out by `bpmn-auto-layout` (pinned 2.0.0-alpha.2): 80 px pool gaps, gateway branches spread across rows, orthogonal edges routed around shapes. Layout runs in a Web Worker with a 5 s timeout; if layout or its validator fails, the base XML renders with an amber warning
- **Semantic validation before render** — duplicate ids, dangling references, invalid event definitions, boundary hosts/triggers, unpaired links and gateway degree errors block the import; warnings (no start, multiple starts, missing end, degenerate gateways) render with an amber banner
- **Explain mode and semantic repair** — question-shaped prompts are routed to a read-only explanation instead of an edit; a failed semantic check triggers one bounded repair pass before the render is blocked
- **Model-emitted ops** — local edits return a compact operation plan (update/create/remove element or flow) that is applied deterministically; structural requests fall back to the full-graph edit. Set `VITE_OPS_EDIT=false` to disable the ops path.
- **Incremental apply and structural review** — element/flow changes, boundary events, subprocess children and text annotations/associations apply in place; edits that add, remove or reconnect elements open an in-app change review modal with a per-element summary and safe-action focus. Same-container re-imports preserve manual shape positions and reroute connections. Pool/lane/process changes use an explicit destructive discard dialog. The same dialog handles `.bpmn` import replacement
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, DeepSeek, or any OpenAI-compatible proxy
- **Onboarding** — provider key links, explicit Test connection, and an Explore sample button that works without a key
- **No backend required** — BYOK, RichGraph JSON, deterministic layout and browser storage; there is no server-side account, database or proxy
- **Private-beta hardening** — provider keys can be cleared from Settings, prompts disclose that content goes to the provider, and `public/_headers` adds CSP and related security headers on Cloudflare Pages
- **Lazy canvas** — bpmn-js and the properties panel load as a separate async chunk, keeping the main bundle at ≈796 KB
- **Import and export** — open a `.bpmn` file from the toolbar and edit it with the assistant; download the current diagram as `.bpmn` or `.svg`. Imported XML is converted to RichGraph; unsupported elements are skipped and listed, and layout is recomputed
- **Multiline prompt** — Enter submits, Shift+Enter adds a line, and the field grows up to its max height
- **Persistent state** — the current diagram is stored as a RichGraph JSON in `localStorage` and re-rendered on reload
- **Manual-edit persistence** — canvas edits are saved as a draft tied to the current graph revision and restored after reload; before an AI edit the live canvas is re-imported so manual additions, renames and deletions reach the model and the next saved graph
- **Restore previous diagram** — the last five applied states are stored locally with their exact XML; the restore button shows the snapshot count and a redo control undoes the restore
- **Bounded edit history** — last 20 edits kept in `meta.editHistory`

## Current status

Twelve documented product limits remain in [KNOWN-ISSUES.md](KNOWN-ISSUES.md); the broader P0–P3 backlog and recommended sequence live in [FUTURE.md](FUTURE.md). See [DEPLOY.md](DEPLOY.md) for the private-beta hosting and access checklist.

The main open risks are:

- the API key is stored in `localStorage` (BYOK has no server-side scope/revocation), though Settings can now clear it and the copy accurately says it goes to the provider;
- rare BPMN types and unknown event definitions are still skipped above the supported subset;
- a pool/lane/process change cannot preserve manual positions safely, so it keeps the explicit discard dialog;
- `bpmn-auto-layout` is a pinned pre-release, and participant left edges can be ragged;
- there is one diagram per browser profile, not a multi-diagram workspace;
- the lazy canvas chunk is ≈1.5 MB, though the initial main chunk is ≈796 KB.

Manual canvas edits now persist through reload and are reconciled into the AI context before an edit; the last five applied states can be restored with their exact XML, and a redo control undoes a restore. Same-container fallback cases preserve existing shape positions and re-route connections. Nested lanes, transactions, call activities, event subprocesses, participant message-flow endpoints, complex gateways, compensation activities, artifacts and link events are covered by round-trip checks and local E2E.

A live DeepSeek run has exercised the artifact and link paths end to end; see [Live verification](#live-verification). No backend or coordinate-owning model is involved.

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

Settings are persisted in `localStorage`.

## Project structure

```
src/
  features/
    bpmn/
      BpmnCanvas.tsx               # bpmn-js modeler, properties panel, zoom, export, warnings
      BpmnModelerContext.tsx       # shares the modeler instance with the chat
      BpmnImporterModule.ts        # forwards import warnings onto the event bus
    chat/
      ChatWindow.tsx               # floating prompt card + response panel
      chatHistoryStorage.ts        # last 50 messages in bpmn-studio.chat.v1
      hooks/useChatLogic.ts        # submit, diff/apply, render, persistence, cancel
      components/                  # prompt card, response panel, alert banners,
                                   # ConfirmDialog (structural/manual-edit review)
      types.ts
  components/
    SettingsModal.tsx
    ResetConfirmModal.tsx
    ErrorBoundary.tsx
  lib/
    providers/                     # OpenAI / Anthropic / Gemini / DeepSeek / Router adapters
    skill.ts                       # RICH_GRAPH_ANALYZE_PROMPT + RICH_GRAPH_EDIT_PROMPT
    llmLimits.ts                   # MAX_TOKENS, request timeout, retryable statuses
    llmTransport.ts                # streamLLMResponse, analyzeRichGraph, editRichGraph
    richGraphSchema.ts             # Zod schema for RichGraph
    richGraphStorage.ts            # load/save/clear + editHistory cap
    canvasDraftStorage.ts          # manual canvas XML draft keyed by graph revision
    graphSnapshotStorage.ts        # last 5 graph/XML snapshots for restore
    richGraphParse.ts              # extractJson + preprocessRichGraph (tsx-friendly)
    richGraphNormalize.ts          # prunes dangling flows, repairs lanes/ids/pools
    richGraphOps.ts                # model edit plan -> deterministic graph operations
    bpmnImport.ts                  # BPMN XML -> RichGraph, loss report, unsupported-element rejection
    semanticValidate.ts            # semantic rules: ids, starts, event defs, boundary, links, gateways
    richGraphStrip.ts              # edit-ready graph: strips layout/description/custom
    richGraphToRender.ts           # RichGraph → RenderGraph (topological auto-layout)
    graphToXml.ts                  # RenderGraph → BPMN 2.0 XML
    autoLayout.ts                  # worker-backed bpmn-auto-layout call, 5 s timeout
    layout.worker.ts               # module worker running bpmn-auto-layout off the main thread
    layoutValidate.ts              # geometry invariants on laid-out XML
    fixtures/                      # layout: twoPool.bpmn, rich.bpmn, rich-laid-out.bpmn,
                                   # contract-laid-out.bpmn, artifacts.bpmn,
                                   # two-pool-detached.bpmn, link.bpmn, participant-order.bpmn
    bpmnValidate.ts                # bpmn-moddle pre-validation of generated XML
    graphDiff.ts                   # structural diff → GraphOp list
    applyGraphOps.ts               # replays supported element/flow/hosted/annotation ops live
    graphSchema.ts                 # shared NodeType enum
    coordSystem.ts                 # logical grid → pixel (CELL_SIZE=100)
  store/
    useAppStore.ts                 # Zustand store: settings, richGraph, import warnings
  test files                      # *.test.ts(x) unit tests (Vitest)
```

Deployment and release: `DEPLOY.md`, `wrangler.toml`, and `public/_headers`.


E2E:

```
e2e/
  app.spec.ts                     # import, explain, repair, dialog, incremental/fallback preservation
  mock-llm-server.mjs             # deterministic OpenAI-compatible SSE server
  fixtures/
    coverage-valid.bpmn           # extended node/event/loop coverage
    nested-boundary.bpmn          # boundary inside a subprocess
    transaction.bpmn              # transaction with children
    event-subprocess.bpmn         # triggered event subprocess
    nested-lanes.bpmn             # childLaneSet hierarchy
    participant-message.bpmn      # participant message-flow endpoints
```

## Pipeline

Single semantic path — user prompt → LLM returns a full RichGraph JSON → normalize → semantic validate → diff against the graph currently on canvas → apply → serialize to BPMN 2.0 XML → lay out → validate → import into bpmn-js.

- Import path: a `.bpmn` file read from the toolbar → `importBpmnXml` parses with `bpmn-moddle`, maps processes, pools, nested lanes, message flows including participant endpoints, artifacts, boundary events (including inside subprocesses), subprocesses, event subprocesses, transactions, call activities, loops, timer details and the supported event definitions to RichGraph, then joins the same normalize → semantic validate → layout → import path. DI is ignored and recomputed. Unsupported element types and flows that change scope are rejected with a list instead of being silently dropped. A pool with no lanes receives a synthetic lane so its process membership survives the multi-pool renderer.
- Agent stage: when the graph exists and the prompt looks like a question, `determineIntent` classifies it as `talk` or `modify`. `talk` calls `explainRichGraph` with the graph and appends the answer without mutating state; `modify` continues to the edit path. A router failure falls back to `modify`.
- Repair stage: errors from `validateGraphSemantics` are fed back to one `repairRichGraph` call. If the repaired graph still fails, the normal blocker surfaces the remaining errors.
- Review stage: for an existing graph, a structural diff asks for confirmation (`Apply structural change?` with added/removed/updated counts) before rendering. Property-only changes skip the prompt.
- First prompt on empty state → `analyzeRichGraph(prompt)`.
- Subsequent prompts → `editRichGraph(stripForEdit(currentGraph), prompt)`, which returns the fully updated RichGraph (no diffs, no patches).
- Parse stage: fence stripping and `preprocessRichGraph`; one schema retry on failure; one compact retry when the model hits its output limit. The analyze prompt already asks for compact output — no `layout`, `description` and `attributes` only when essential, short ids — and forbids dropping any step, event, flow or artifact.
- Ops stage: for an existing graph, `proposeGraphOps` asks for a compact `{ ops }` plan. `applyGraphEditPlan` applies it to a copy, validates the result and returns the new graph. `needsFullGraph` or any invalid op falls back to `editRichGraph`.
- Diff stage: `graphDiff` compares the previous and next graphs. `applyGraphOps` replays property updates and supported create/remove/reconnect ops in place, including boundary events, subprocess children and text annotation/association creates, when `sameContainers` confirms pools, lanes and process identity are unchanged. If an op is unsupported but containers still match, the full import captures and restores existing shape positions and reroutes connections. Pool/lane/process changes rebuild the XML and require the explicit discard dialog.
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
- On page reload, the app restores the last diagram from `localStorage` key `bpmn-studio.richGraph.v1`.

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

# Browser E2E (Playwright + mock OpenAI-compatible server; local only, not in CI)
bunx playwright install chromium
bun run e2e
```

CI (`.github/workflows/ci.yml`) sets up Bun and Node 22.20, then runs `bun install --frozen-lockfile`, `bun run build`, `bun run lint`, `bun run test`, installs Chromium, and runs `bun run e2e`. The selfcheck runner is `scripts/run-selfchecks.mjs`; Vitest runs `src/**/*.test.ts(x)`.

Selfcheck files (16), plus 39 Vitest unit tests (`src/store/useAppStore.test.ts`, `useChatLogic.test.tsx`, `autoLayout.test.ts`, `llmTransport.test.ts`, `canvasDraftStorage.test.ts`, `graphSnapshotStorage.test.ts`, `richGraphStorage.test.ts`, `providerModels.test.ts`, `OnboardingGate.test.tsx`, `usage.test.ts`, `diagnostics.test.ts`, `containerIds.test.ts`) and 31 local E2E tests:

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
