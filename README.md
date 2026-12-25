# BPMN AI Studio

**Describe how work gets done in your own words, and get a clear process diagram back.**

BPMN AI Studio turns a plain description such as *"the employee submits a leave request, the manager approves or rejects it, and HR updates the records"* into a standard BPMN process diagram. You then change it by chatting, ask questions about it, add the forms and decision tables behind its steps, and export it as a picture, a `.bpmn` file for other tools (Camunda, Signavio, bpmn.io), a requirements document, or a video walkthrough that plays the process step by step. It runs in your browser with your own AI key; signing in with Google is optional and only syncs diagrams across devices; without it nothing is sent to us. English and Indonesian interface.

![A leave-request process with three lanes generated from one sentence, with the assistant's summary and its answer to "Who approves leave of more than 5 days?"](docs/screenshots/diagram-en.png)

**Try it:** https://bpmn-ai-studio.pages.dev (closed alpha, not open to testers yet; bring your own key, or sign in for sync and Studio AI on a build with the cloud layer). Release notes: [CHANGELOG.md](CHANGELOG.md).

## How it works

1. **Connect an AI provider.** Settings (gear icon): pick a provider and paste your API key. DeepSeek is the default and the cheapest. Without a key you can still open the sample or a template.
2. **Describe the process** in English or Indonesian, click an example, or attach a photo of a whiteboard sketch (providers with image support).
3. **Refine it by chatting.** Ask for a change (*"Add a document check by HR before approval"*), ask a question (*"Who approves leave longer than 5 days?"*), select shapes on the canvas and say *"rename this"*, or drag things yourself. **Undo AI change** rolls an edit back.
4. **Save or share it:** PNG, SVG, `.bpmn`, `.dmn`, a requirements document (PDF, Word, Markdown), MP4 walkthrough videos, or a JSON backup of the whole workspace.

| Start screen with example prompts | Choosing an AI provider | Indonesian interface | Selected shapes as the context of a request |
|---|---|---|---|
| ![Empty start screen with three example prompts and ten process templates](docs/screenshots/empty-state.png) | ![Settings dialog: language, AI provider, empty API key field and Test connection](docs/screenshots/settings.png) | ![The leave-request process with the interface in Indonesian](docs/screenshots/diagram-id.png) | ![Two selected steps shown as chips above the message box](docs/screenshots/selection.png) |

| Form workspace | Decisions workspace | Camunda 8 Properties and engine checks |
|---|---|---|
| ![Form workspace: field palette, a leave form with five fields and the field inspector](docs/screenshots/forms.png) | ![Decisions workspace: a decision table with four rules and its details](docs/screenshots/decisions.png) | ![Camunda 8 Properties panel on a call activity with a red empty field, and the Engine checks list with Show links](docs/screenshots/properties.png) |

Screenshots come from `bun run screenshots` (mock model, no key); the chat answers in them are canned.

## Features

**Diagram**
- Chat generates and edits the diagram: pools, nested lanes, subprocesses, events, gateways, data objects and annotations (26 BPMN types). Import a `.bpmn` and edit it with the assistant.
- Changes only what you asked: your hand-renamed names and your arrangement stay, changed shapes are outlined and listed in the reply, and the assistant draws what it made step by step.
- Selected shapes, flows, lanes and pools are the context for "this". An ambiguous request gets a question with buttons.
- Automatic layout, a **Tidy layout** button, ten process templates that work without a key, several diagrams per browser, undo and redo of AI changes.

**Forms**
- One form per User Task, in a form workspace (**Forms (n)** in the top bar) and a **Form** tab: drag fields, validation, "show only when", and a walkthrough of the process with sample data.
- **Generate with AI** drafts forms for all User Tasks; the chat creates and edits forms too (drafts you review with **Apply** or **Discard**, changes applied at once), with **Undo last AI forms**.

**Decisions (DMN)**
- A **Decisions** workspace (dmn-js) for decision tables, expressions and the DRD; import and export `.dmn` (1.1 and 1.2 are converted to 1.3); FEEL and per-engine checks; **Delete all decisions** (with Undo) clears them in one step.
- A Business Rule Task calls a decision from its **Decision** tab. The chat writes decision tables, rows and hit policies, including PRIORITY and OUTPUT ORDER output values, and can draw a process and its decisions in one request. Nothing is deployed.

**Requirements document**
- **Export → Requirements document…** builds a PRD or an SRS (English or Indonesian; the SRS walks the process step by step, one card per step with its form fields) from the diagram, its forms and its decisions, with a traceability matrix and open questions; download it as PDF (print), Word or Markdown. **Write with AI** drafts the narrative sections, which you apply or discard.

**Video walkthrough**
- **Export → Video walkthrough…** films the process as MP4 videos in your browser (Chrome, Edge or Firefox with WebCodecs): pick the main path, what-if alternatives, exceptions and the message exchange, with data captions, form fill-ins, optional sound effects and optional AI narration. It goes inside subprocesses, covers event subprocesses, link jumps, multi-instance tasks and compensation, checks linked decision tables with sample values, can add a requirements overview video, and plays a finished video in the form. Quality is one choice (Quick 720p, Sharp 1080p, Smooth 1080p/60 fps); two or more finished videos download as one zip. The form shows a token and cost estimate before anything is sent; without AI narration no request is made at all.
- Limits: needs WebCodecs (the menu item is hidden otherwise); Firefox renders slower than real time and writes no AAC audio; a call activity stays one step; subprocesses deeper than two levels stay one step; decision-table sample values are made up from the table. Details in the [0.13.0 release notes](CHANGELOG.md).

**Engines (Camunda 7 and 8)**
- Pick None, Camunda 7 or Camunda 8 per diagram. The engine's Properties panel appears, empty required settings get placeholders so the file deploys, and **Engine checks** list problems with a **Show** button that opens the field. Checks never block an export.

**Assistant and safety**
- Bring your own key: OpenAI, Anthropic, Google Gemini, DeepSeek or any OpenAI-compatible router. Questions are answered read-only from the diagram, the forms and the decisions; replies are checked, repaired once, and every fallback is logged locally (**Copy diagnostics**).
- Cancel, elapsed time and token count while it works; plain-language provider errors; a session cost estimate for priced models; first-run privacy notice; multi-tab guard; workspace backup.

**Privacy and cost.** Diagrams, chat and settings stay in this browser. Prompts and diagram contents go straight from your browser to the provider you chose, never to us (the exception is Studio AI, on a build with the cloud layer: signed in, prompts and diagram contents pass through our server to DeepSeek), so do not paste what you may not share with it. Your key stays in this browser (**Clear stored key** in Settings); use a key with a spending limit. A typical diagram costs a fraction of a cent with DeepSeek. If you sign in with Google to sync, the diagrams you sync (and any you share by link) are stored on our server; chat and your key are never synced, and a share link can be revoked.

*Ringkasan:* BPMN AI Studio mengubah penjelasan proses kerja dalam bahasa sehari-hari menjadi diagram BPMN, lengkap dengan form dan tabel keputusan. Dari diagram itu Anda bisa membuat dokumen kebutuhan (PRD/SRS) dan video walkthrough MP4 yang memutar prosesnya langkah demi langkah, langsung di browser. Tempel API key di Settings, ketik prosesnya, lalu minta perubahan lewat chat. Tanpa akun, diagram, chat, dan setelan tersimpan di browser Anda. Masuk dengan Google bersifat opsional dan hanya menyinkronkan diagram (tidak pernah chat, setelan, atau API key). Dengan API key sendiri, prompt langsung ke provider pilihan Anda; dengan Studio AI, prompt dan isi diagram melewati server kami ke DeepSeek.

## Quick start

Needs Node 22.20+ and [Bun](https://bun.sh) (the lockfile is `bun.lock`; npm would resolve other versions).

```bash
bun install
bun run dev          # http://localhost:5173, then Settings: provider and key
bun run build        # type check + production build into dist/
bun run preview      # serve the build
```

Settings are stored in `localStorage`. Build-time variables (`.env.local` or the host):

| Variable | Effect |
|---|---|
| `VITE_FEEDBACK_URL` | Link of the tester feedback form; shows the **Send feedback** button (hidden when unset) |
| `VITE_API_URL` | Base URL of the cloud API (`api/`); shows sign-in, sync, share links and Studio AI (no cloud UI when unset). See [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md) |
| `VITE_INCREMENTAL_APPLY=false` | Always import the full diagram instead of patching the canvas (kill switch) |

Tip: the pipeline needs a model with solid structured JSON output (GPT, Claude, Gemini or DeepSeek class).

## Run on your laptop

A local version lets you sign in with ChatGPT (Plus or Pro) instead of pasting an API key. It needs Node 22+ and bun.

```bash
./run.sh            # installs and builds when needed, then opens http://127.0.0.1:4141
```

Sign-in, data folder and options: [local/README.md](local/README.md).

## Testing

```bash
bun run lint
bun run test                  # 16 selfcheck files + 3629 Vitest tests in 338 files
bun run test:unit             # Vitest only
bunx playwright install chromium   # once
bun run e2e                   # 452 E2E tests in 70 spec files; production build, every viewport
bun run e2e:quick             # fix rounds: skips the @viewport-matrix tests
bunx playwright test --last-failed
bun run screenshots           # rewrites docs/screenshots/*.png (mock LLM, own ports 5311 and 4511)
bun run validate:bpmn <dir>   # structural checks on .bpmn files
bun run validate:dmn <dir>    # FEEL, structure and per-engine checks on .dmn files
bun run eval:live             # real provider, needs a key; manual, never in CI
```

- Counts come from `bunx vitest list src` and `bunx playwright test --list` at v0.14.0. E2E uses a deterministic mock LLM server and runs against a production build by default; details in [docs/INTERNALS.md](docs/INTERNALS.md#tests-and-fixtures).
- Live evaluation (setup, keys, suites, metrics): [eval/README.md](eval/README.md).
- Smoke tests against the deployed site (not in CI, no mock server): `bunx playwright test -c e2e/live/playwright.keyless.config.ts` needs no key (throttled reload, CSP errors, one video render); `LIVE_E2E_KEY=<DeepSeek key> bunx playwright test -c e2e/live/playwright.live.config.ts` generates, edits, undoes and exports with the real provider. `LIVE_URL` points either at another site.
- Camunda smoke deploys with Docker (7.22 and 8.8.5, not in CI): [scripts/smoke/README.md](scripts/smoke/README.md).
- CI (`.github/workflows/ci.yml`) runs build and lint on `main` and pull requests; tests run before a release or in the manual **Full tests** workflow.

## Deploy

Static Vite site on Cloudflare Pages; the `release` branch is what testers see. Steps, headers, the release check and how to cut a version: [DEPLOY.md](DEPLOY.md).

## Project structure

```
src/features/   bpmn (canvas, Properties panel, reveal), chat (assistant, submit pipeline), forms, dmn,
                reqdoc (requirements document page), video (walkthrough dialog, canvas renderer, encoder)
src/components/ top bar, settings, workspace, onboarding, shared dialogs
src/lib/        providers, routing, RichGraph model, validators, layout, forms, dmn, engine checks, transports,
                reqdoc (document model and DOCX/Markdown renderers), video (scenario walker, storyboard, cost estimate)
src/i18n/       English and Indonesian texts
src/store/      Zustand store
e2e/            Playwright specs and the mock LLM server
eval/           key-gated live evaluation
scripts/        selfchecks, validate-bpmn, validate-dmn, Camunda smoke
docs/           internals, architecture, milestones, screenshots, archive
```

Tech: React 19, Tailwind, Radix, Zustand, bpmn-js 18, dmn-js 18, Vercel AI SDK 6, Zod 4, Vite 8, TypeScript 6, Vitest 5, Playwright, docx 9 (Word export), mediabunny 1 (in-browser MP4/WebM encoding). Layout runs in a Web Worker on a vendored fork of `bpmn-auto-layout` 2.0.0-alpha.2 (`src/lib/layoutEngine/`).

## Documentation

| Document | What is in it |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | What changed in each release |
| [docs/INTERNALS.md](docs/INTERNALS.md) | Request flow, routing, apply path, layout, data model, storage keys, source map, tests |
| [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md) | Layer model, deployment tiers, status per component |
| [docs/MILESTONES.md](docs/MILESTONES.md) | Milestones M0 to M6; M1 closed alpha is not opened yet (it follows cloud slices 1 and 2) |
| [KNOWN-ISSUES.md](KNOWN-ISSUES.md) | Open limits and resolved defects with their evidence |
| [FUTURE.md](FUTURE.md) | Open decisions, parked items, deferred release gates |
| [DEPLOY.md](DEPLOY.md) | Hosting, branches, release check |
| [eval/README.md](eval/README.md) | Live evaluation suites |
| [scripts/smoke/README.md](scripts/smoke/README.md) | Camunda 7 and 8 smoke deploys |
| [docs/archive/](docs/archive/) | Historical plans and drafts (not a source of truth) |

## License

MIT, see [LICENSE](LICENSE). (c) Dhaniar Febrin.
