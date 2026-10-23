# BPMN AI Studio

AI-powered BPMN 2.0 diagram editor. Describe a business process in natural language and the AI builds or edits the diagram for you.

## Features

- **Chat-driven diagram generation** — type a requirement, get a rendered BPMN diagram
- **Full-state semantic editing** — every follow-up prompt returns the complete updated diagram; edits are always coherent
- **Lanes & pools** — multi-lane collaboration diagrams with correct visual tiling
- **Multiple LLM providers** — OpenAI, Anthropic Claude, Google Gemini, or any OpenAI-compatible proxy
- **Persistent state** — the current diagram is stored as a RichGraph JSON in `localStorage` and re-rendered on reload
- **Bounded edit history** — last 20 edits kept in `meta.editHistory`

## Known issues

Open defects, verified with file references, live in [KNOWN-ISSUES.md](KNOWN-ISSUES.md) — truncation recovery, dangling flow references, lane geometry with unassigned elements, and the canvas/persistence desync after a failed render are the current top items.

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

Tip: the semantic pipeline needs a model with strong structured-JSON output (GPT-4o, Claude Opus/Sonnet, Gemini Pro).

## Configuration

Open **Settings** (gear icon) to configure:

| Setting | Description |
|---|---|
| Provider | `openai`, `anthropic`, `gemini`, or `router` (custom proxy) |
| API Key | Provider API key |
| Base URL | Required when provider is `router` — OpenAI-compatible endpoint |
| Model | Model ID to use (depends on provider) |

Settings are persisted in `localStorage`.

## Project structure

```
src/
  features/
    bpmn/                          # BpmnCanvas + BpmnModelerContext (bpmn-js wrapper)
    chat/                          # Floating chat UI, useChatLogic hook
  components/
    SettingsModal.tsx
    ResetConfirmModal.tsx
  lib/
    providers/                     # LLM provider adapters (OpenAI / Anthropic / Gemini / Router)
    skill.ts                       # RICH_GRAPH_ANALYZE_PROMPT + RICH_GRAPH_EDIT_PROMPT
    llmTransport.ts                # streamLLMResponse, analyzeRichGraph, editRichGraph
    richGraphSchema.ts             # Zod schema for RichGraph
    richGraphStorage.ts            # localStorage load/save/clear + editHistory cap
    richGraphParse.ts              # extractJson + parseRichGraph (tsx-friendly)
    richGraphToRender.ts           # RichGraph → RenderGraph (auto-layout fallback)
    graphToXml.ts                  # RenderGraph → BPMN 2.0 XML string
    graphSchema.ts                 # Shared NodeType enum
    coordSystem.ts                 # Logical grid → pixel (CELL_SIZE=100)
  store/
    useAppStore.ts                 # Zustand store: provider, apiKey, model, richGraph
```

## Pipeline

Single semantic path — user prompt → LLM returns a full RichGraph JSON → save to `localStorage` → convert to `RenderGraph` (with deterministic auto-layout for missing coords) → serialize to BPMN 2.0 XML → import into bpmn-js.

- First prompt on empty state → `analyzeRichGraph(prompt)`.
- Subsequent prompts → `editRichGraph(currentGraph, prompt)`, which returns the fully updated RichGraph (no diffs, no patches).
- The chat only ever displays `richGraph.description` — element metadata stays internal.
- On page reload, the app restores the last diagram from `localStorage` key `bpmn-studio.richGraph.v1`.

## Development

```bash
# Type check + build
bun run build

# Lint
bun run lint

# Selfchecks (no test framework needed)
npx tsx src/lib/richGraphSchema.selfcheck.ts
npx tsx src/lib/graphToXml.selfcheck.ts
npx tsx src/lib/richGraphToRender.selfcheck.ts
npx tsx src/lib/semanticRender.selfcheck.ts
npx tsx src/lib/llmTransport.selfcheck.ts
```

## Supported node types

`bpmn:StartEvent`, `bpmn:EndEvent`, `bpmn:Task`, `bpmn:UserTask`, `bpmn:ServiceTask`, `bpmn:ScriptTask`, `bpmn:ExclusiveGateway`, `bpmn:ParallelGateway`

## License

MIT
