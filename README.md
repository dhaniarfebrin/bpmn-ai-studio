# BPMN AI Studio

**Describe how work gets done in your own words, and get a clear process diagram back.**

BPMN AI Studio turns a plain description such as *"the employee submits a leave request, the manager approves or rejects it, and HR updates the records"* into a standard BPMN process diagram. You then change it by chatting, ask questions about it, add the forms and decision tables behind its steps, and export it as a picture, a `.bpmn` file for other tools (Camunda, Signavio, bpmn.io), a requirements document or a video walkthrough. It runs on your own computer with your ChatGPT account or your own AI key. English and Indonesian interface, MIT license.

![A leave-request process with three lanes generated from one description, with the assistant's summary and its answer to "Who approves leave of more than 5 days?"](docs/screenshots/diagram-en.png)

[Install](#install) · [Your first diagram](#your-first-diagram) · [Features](#features) · [Privacy and cost](#privacy-and-cost) · [Development](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Install

You need [Node.js](https://nodejs.org) 22 or newer. Tested on macOS only; Windows and Linux are untested.

**With npm:**

```bash
npx bpmn-ai-studio
```

**From source** (also needs [Bun](https://bun.sh); use macOS, Linux or WSL, because `run.sh` is a shell script):

```bash
git clone https://github.com/dhaniarfebrin/bpmn-ai-studio.git
cd bpmn-ai-studio
./run.sh
```

Either way the app opens at http://127.0.0.1:4141. Stop it with Ctrl+C. The first start from source installs packages and builds the app, so it takes longer than later starts.

Common options: `--no-open` (do not open the browser) and `--port <number>`. Keep the same port, because the browser stores diagrams per address. Updating, removing and the data folder: [local/README.md](local/README.md).

## Your first diagram

### 1. Connect your AI

Open **Settings** (gear icon) and choose **Continue with ChatGPT** if you have ChatGPT Plus or Pro. Requests then use your plan. Otherwise paste an API key from DeepSeek, OpenAI, Anthropic or Google Gemini, or set up an OpenAI-compatible router. No account yet? **Try a sample first**, or open one of the ten templates; neither needs AI.

![Connect your AI dialog with Continue with ChatGPT, an API key field and the provider](docs/screenshots/settings.png)

### 2. Describe the process

Write it the way you would explain it to a colleague: who does what, who decides, and what happens on a no. You can also click an example, choose **Interview me** to answer one question at a time, or attach a photo of a whiteboard sketch (providers with image support).

![Start screen with Interview me, three example prompts and the process templates](docs/screenshots/empty-state.png)

### 3. Check the outline

For a larger request the assistant first shows what it plans to draw. Choose **Draw this**, skip it, or type what is wrong.

![Outline with five phases and two decisions, and the buttons Draw this and Skip, draw now](docs/screenshots/outline.png)

### 4. Refine it by chatting

Ask for a change (*"Add a document check by HR before approval"*) or select shapes and say what to do with them. You can also drag things yourself. **Undo AI change** rolls an edit back.

![Two selected steps shown as chips above the message "Add a reminder after 2 days if nobody answered"](docs/screenshots/selection.png)

Ask *"Can you check this diagram for problems?"* and each problem gets its own card. **Show on diagram** marks the step, **Apply** makes the fix.

![Two problem cards in the chat; the step of the first one is outlined on the diagram](docs/screenshots/findings.png)

For long answers, widen the Assistant with the arrows at the top of the panel.

![Widened Assistant with a table of who does what in the process](docs/screenshots/reading.png)

### 5. Add forms and decisions

**Create forms** drafts a form for every User Task, which you review and edit. **Decisions** in the top bar holds the decision tables (DMN) behind the process.

| Forms | Decisions |
|---|---|
| ![Form workspace: field palette, a leave form with five fields and the field inspector](docs/screenshots/forms.png) | ![Decisions workspace: a decision table with four rules and its details](docs/screenshots/decisions.png) |

### 6. Export and share

**Export** saves a picture (PNG, SVG) or a `.bpmn` or `.dmn` file, and opens the requirements document (PDF, Word, Markdown) and the video walkthrough (MP4, for a diagram that has forms).

![Export menu with BPMN, SVG, PNG, requirements document and video walkthrough](docs/screenshots/export-menu.png)

| Requirements document | Video walkthrough |
|---|---|
| ![Product requirements document generated from the leave-request process](docs/screenshots/requirements.png) | ![Video walkthrough dialog with the main path, what-if scenarios and quality](docs/screenshots/video.png) |

Diagrams live in your browser. To keep a copy, click the diagram name at the top left and choose **Download backup**.

| Indonesian interface | Camunda 8 Properties and engine checks |
|---|---|
| ![The leave-request process with the interface in Indonesian](docs/screenshots/diagram-id.png) | ![Camunda 8 Properties panel on a call activity with a red empty field, and the Engine checks list with Show links](docs/screenshots/properties.png) |

The screenshots are made with a mock model, so the chat answers in them are written by hand. A real model words things differently and can make mistakes: check a diagram before you rely on it.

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

**Assistant**
- A larger request first gets an outline to draw, skip or correct. Asked to check a diagram, it answers with one card per problem, each with **Show on diagram** and **Apply**.
- Answers appear while they are written, with headings, lists, code and tables. The panel can be widened for reading, and the model you pick is remembered.
- Sign in with ChatGPT (local version only), or bring your own key: OpenAI, Anthropic, Google Gemini, DeepSeek or any OpenAI-compatible router. Questions are answered read-only from the diagram, the forms and the decisions; replies are checked, repaired once, and every fallback is logged locally (**Copy diagnostics**).
- Cancel, elapsed time and token count while it works; plain-language provider errors; a session cost estimate for priced models; first-run privacy notice; multi-tab guard; workspace backup.

## Privacy and cost

- **Where your work is stored:** diagrams, chat and settings stay in your browser. There is no account with us, and this local version sends nothing to us.
- **What the AI provider sees:** prompts and diagram contents go to the provider you chose, under your own account. Do not paste what you may not share with it.
- **ChatGPT sign-in:** kept in a file on your computer, not in the browser. While the app runs, other programs and users on the same computer can reach it and use your ChatGPT plan, so use it only on a computer you do not share. Details: [local/README.md](local/README.md).
- **API keys:** stored in your browser and sent only to that provider. Use a key with a spending limit; **Clear stored key** in Settings removes it.
- **Optional cloud layer:** a build that sets `VITE_API_URL` adds Google sign-in, sync, share links and Studio AI, which do send data to that server. The local version is built without it. See [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md).

This project is not affiliated with, or endorsed by, OpenAI.

## Ringkasan (Bahasa Indonesia)

BPMN AI Studio mengubah penjelasan proses kerja dalam bahasa sehari-hari menjadi diagram BPMN, lengkap dengan form, tabel keputusan, dokumen kebutuhan (PRD/SRS) dan video walkthrough.

1. Pasang Node.js 22 atau lebih baru, lalu jalankan `npx bpmn-ai-studio`. Aplikasi terbuka di http://127.0.0.1:4141.
2. Buka **Pengaturan** (ikon gerigi), lalu pilih **Lanjutkan dengan ChatGPT** jika punya ChatGPT Plus atau Pro, atau tempel API key sendiri.
3. Ketik prosesnya, periksa kerangkanya, lalu minta perubahan lewat chat.
4. Simpan lewat menu **Ekspor**.

Diagram, chat dan setelan tersimpan di browser Anda. Prompt dan isi diagram dikirim ke penyedia AI yang Anda pilih. Baru diuji di macOS.

## Development

```bash
bun install
bun run dev          # http://localhost:5173
```

[CONTRIBUTING.md](CONTRIBUTING.md) is the full tutorial: working without an API key, tests, project structure and pull requests. Found a bug or have an idea? [Open an issue](https://github.com/dhaniarfebrin/bpmn-ai-studio/issues).

## Documentation

| Document | What is in it |
|---|---|
| [local/README.md](local/README.md) | The local version: sign-in, options, data folder, update and removal |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development setup, tests, project structure, pull requests |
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
