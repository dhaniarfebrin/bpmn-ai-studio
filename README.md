# BPMN AI Studio

AI-powered BPMN 2.0 diagram editor. Describe a business process in natural language and the AI builds or edits the diagram for you.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **Full-state semantic editing** — every follow-up prompt returns the complete updated diagram; edits are always coherent
- **Persisted chat** — the last 50 messages survive a reload
- **Cancel and progress** — cancel an in-flight request; the UI shows elapsed seconds while the model works
- **Pools and lanes** — multi-pool collaborations with equal lane bands per pool and cross-pool flows as message flows
- **Automatic layout** — generated XML is laid out by `bpmn-auto-layout` (pinned 2.0.0-alpha.2): 80 px pool gaps, gateway branches spread across rows, orthogonal edges routed around shapes. Layout runs in a Web Worker with a 5 s timeout; if layout or its validator fails, the base XML renders with an amber warning
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, DeepSeek, or any OpenAI-compatible proxy
- **Export** — download the current diagram as `.bpmn` or `.svg`
- **Persistent state** — the current diagram is stored as a RichGraph JSON in `localStorage` and re-rendered on reload
- **Bounded edit history** — last 20 edits kept in `meta.editHistory`

## Current status

Open defects and gaps, with code references, live in [KNOWN-ISSUES.md](KNOWN-ISSUES.md). The main open items are the single ≈2.6 MB bundle, the absence of a test framework beyond the selfcheck scripts, the API key in `localStorage`, structural diff ops falling back to a full re-import, no import of an existing `.bpmn` file, no multi-diagram support, and the pre-release auto-layout dependency (alpha dependency risk, ragged participant left edges, no expanded-subprocess fixture).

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
| CI | GitHub Actions (`build`, `lint`, all selfchecks) |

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
      components/                  # prompt card, response panel, alert banners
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
    richGraphParse.ts              # extractJson + preprocessRichGraph (tsx-friendly)
    richGraphNormalize.ts          # prunes dangling flows, repairs lanes/ids/pools
    richGraphStrip.ts              # edit-ready graph: strips layout/description/custom
    richGraphToRender.ts           # RichGraph → RenderGraph (topological auto-layout)
    graphToXml.ts                  # RenderGraph → BPMN 2.0 XML
    autoLayout.ts                  # worker-backed bpmn-auto-layout call, 5 s timeout
    layout.worker.ts               # module worker running bpmn-auto-layout off the main thread
    layoutValidate.ts              # geometry invariants on laid-out XML
    fixtures/                      # twoPool.bpmn, rich.bpmn, rich-laid-out.bpmn
    bpmnValidate.ts                # bpmn-moddle pre-validation of generated XML
    graphDiff.ts                   # structural diff → GraphOp list
    applyGraphOps.ts               # replays update-element ops on the live modeler
    graphSchema.ts                 # shared NodeType enum
    coordSystem.ts                 # logical grid → pixel (CELL_SIZE=100)
  store/
    useAppStore.ts                 # Zustand store: settings, richGraph, import warnings
```

## Pipeline

Single semantic path — user prompt → LLM returns a full RichGraph JSON → normalize → diff against the graph currently on canvas → apply → serialize to BPMN 2.0 XML → lay out → validate → import into bpmn-js.

- First prompt on empty state → `analyzeRichGraph(prompt)`.
- Subsequent prompts → `editRichGraph(stripForEdit(currentGraph), prompt)`, which returns the fully updated RichGraph (no diffs, no patches).
- Parse stage: fence stripping and `preprocessRichGraph`; one schema retry on failure; one compact retry when the model hits its output limit.
- Diff stage: `graphDiff` compares the previous and next graphs. Property-only changes (`update-element`) are replayed in place by `applyGraphOps`; structural changes still rebuild the XML and re-import.
- Render stage: `richGraphToRenderGraph` runs `normalizeRichGraph` first, then assigns coordinates for missing layout; `graphToXml` emits BPMN semantics + DI.
- Layout stage: `autoLayoutXml` sends that XML to `layout.worker.ts`, which runs `bpmn-auto-layout` 2.0.0-alpha.2. The call is disabled with `VITE_AUTO_LAYOUT=false` and times out after 5 s. In Node (selfchecks) the same call runs inline instead of in a worker.
- Layout validation: `validateLayoutXml` (bpmn-moddle + geometry) rejects output with `pool-gap`, `edge-diagonal`, `edge-through-shape`, `node-outside-lane`, `lane-outside-participant`, `node-overlap`, `gateway-same-row`, or `parse-error`.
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

# Selfchecks (no test framework needed; Node 22.12+ — required by bpmn-auto-layout 2.0)
for f in src/lib/*.selfcheck.ts; do npx tsx "$f" || exit 1; done
```

CI (`.github/workflows/ci.yml`) sets up Bun and Node 22.12, then runs `bun install --frozen-lockfile`, `bun run build`, `bun run lint`, and the same selfcheck loop.

Selfcheck files (13):

- `autoLayout.selfcheck.ts`
- `bpmnValidate.selfcheck.ts`
- `graphDiff.selfcheck.ts`
- `graphToXml.selfcheck.ts`
- `layoutValidate.selfcheck.ts`
- `llmTransport.selfcheck.ts`
- `providers.selfcheck.ts`
- `richGraphNormalize.selfcheck.ts`
- `richGraphParse.selfcheck.ts`
- `richGraphSchema.selfcheck.ts`
- `richGraphStrip.selfcheck.ts`
- `richGraphToRender.selfcheck.ts`
- `semanticRender.selfcheck.ts`

The layout selfchecks run against `src/lib/fixtures/`: `twoPool.bpmn` and `rich.bpmn` (semantic XML in, laid-out XML out, re-parsed) and `rich-laid-out.bpmn` (checked-in alpha output that must satisfy every invariant).

## Layout notes

- `bpmn-auto-layout` 2.0.0-alpha.2 is pinned; it is MIT and pre-release, so upgrades are deliberate.
- Layout is rule-based (alpha's own algorithm), not model-driven: the LLM never emits coordinates for this stage.
- Participant left edges can be ragged — the alpha lays out pools independently, so lane bands may not share a common left edge. Cosmetic.
- If layout or the validator fails, the base XML still renders; only a base-XML parse error blocks the import.

## Supported node types

`bpmn:StartEvent`, `bpmn:EndEvent`, `bpmn:Task`, `bpmn:UserTask`, `bpmn:ServiceTask`, `bpmn:ScriptTask`, `bpmn:ExclusiveGateway`, `bpmn:ParallelGateway`, `bpmn:EventBasedGateway`, `bpmn:IntermediateThrowEvent`, `bpmn:IntermediateCatchEvent`, `bpmn:DataObjectReference`, `bpmn:SubProcess`, `bpmn:BoundaryEvent`

## License

MIT
