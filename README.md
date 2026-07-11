# BPMN AI Studio

AI-powered BPMN 2.0 diagram editor. Describe a business process in natural language and the AI builds or edits the diagram for you.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **Incremental editing** — ask to add, rename, move, or connect nodes without regenerating the whole diagram
- **Lanes & pools** — multi-lane collaboration diagrams with correct visual tiling
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, or any OpenAI-compatible proxy
- **Dual pipeline mode**:
  - *Commands pipeline* (default) — JSON command array interpreted by bpmn-js modeler API
  - *Declarative pipeline* (experimental, toggle in Settings) — structured graph schema with Zod validation, XML generation, and patch ops

## Tech stack

| Layer | Library |
|---|---|
| UI | React 19, Tailwind CSS, Radix UI |
| State | Zustand |
| BPMN rendering | bpmn-js 18 |
| LLM transport | Vercel AI SDK v6 (`ai`, `@ai-sdk/*`) |
| Schema validation | Zod v4 |
| Build | Vite 8, TypeScript 6 |

## Getting started

```bash
# Install dependencies
bun install   # or npm install

# Start dev server
bun run dev   # or npm run dev
```

Open `http://localhost:5173`, click the settings icon, enter your API key and select a model.

## Configuration

Open **Settings** (gear icon) to configure:

| Setting | Description |
|---|---|
| Provider | `openai`, `anthropic`, `gemini`, or `router` (custom proxy) |
| API Key | Provider API key |
| Base URL | Required when provider is `router` — OpenAI-compatible endpoint |
| Model | Model ID to use (depends on provider) |
| Use New Pipeline | Toggle experimental declarative schema pipeline |

Settings are persisted in `localStorage`.

## Project structure

```
src/
  features/
    bpmn/        # BpmnModeler component (bpmn-js wrapper)
    chat/        # Chat panel, useChatLogic hook
  components/
    SettingsModal.tsx
    ResetConfirmModal.tsx
  lib/
    providers/         # LLM provider adapters (OpenAI / Anthropic / Gemini / Router)
    skill.ts           # System prompts (commands pipeline + declarative pipeline)
    llmTransport.ts    # streamLLMResponse, generateGraph, preprocessGraph
    graphSchema.ts     # Zod schemas: Node, Lane, Pool, FullGraph, PatchOp, GraphResponse
    graphToXml.ts      # FullGraph → BPMN 2.0 XML string
    graphExtract.ts    # bpmn-js modeler → FullGraph (for patch mode context)
    coordSystem.ts     # Logical grid → pixel coordinate system (CELL_SIZE=100)
    patchApply.ts      # Apply PatchOp array onto FullGraph
    bpmnCommands.ts    # Command executor for old pipeline (APPEND_AFTER, CONNECT, etc.)
    bpmnParser.ts      # Parse AI command array from chat response
  store/
    useAppStore.ts     # Zustand store: provider, apiKey, model, messages, useNewPipeline
```

## Pipelines

### Commands pipeline (default)

AI outputs a JSON array of commands (`CREATE_NODE`, `APPEND_AFTER`, `CONNECT`, `LAYOUT_PLAN`, …). These are executed directly against the bpmn-js modeler API. Works with all providers.

### Declarative schema pipeline (experimental)

AI outputs a single structured JSON object validated by Zod:

- **`mode: "full"`** — replaces the whole diagram. AI returns `{ nodes, lanes, pools }`.
- **`mode: "patch"`** — incremental edit. AI returns `{ ops: PatchOp[] }`.

The pipeline: `generateGraph` → `preprocessGraph` (normalise model output) → Zod parse → `applyPatch` or replace → `graphToXml` → `modeler.importXML`.

Patch ops: `add_node`, `remove_node`, `rename`, `move`, `set_lane`, `connect`, `disconnect`, `add_lane`, `remove_lane`.

## Development

```bash
# Type check
npx tsc --noEmit

# Lint
bun run lint

# Build
bun run build

# Run selfchecks (no test framework needed)
npx tsx src/lib/graphToXml.selfcheck.ts
npx tsx src/lib/patchApply.selfcheck.ts
npx tsx src/lib/bpmnParser.selfcheck.ts
```

## Supported node types

`bpmn:StartEvent`, `bpmn:EndEvent`, `bpmn:Task`, `bpmn:UserTask`, `bpmn:ServiceTask`, `bpmn:ScriptTask`, `bpmn:ExclusiveGateway`, `bpmn:ParallelGateway`

## License

MIT
