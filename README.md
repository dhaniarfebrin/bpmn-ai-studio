<div align="center">

# BPMN AI Studio

**Describe how work gets done. Get a clear process diagram back.**

Runs on your own computer, with your ChatGPT plan or your own AI key.

[![npm](https://img.shields.io/npm/v/bpmn-ai-studio.svg)](https://www.npmjs.com/package/bpmn-ai-studio)
[![CI](https://github.com/dhaniarfebrin/bpmn-ai-studio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dhaniarfebrin/bpmn-ai-studio/actions/workflows/ci.yml)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[🚀 Quick start](#-quick-start) • [📖 Tutorial](#-your-first-diagram) • [💡 Features](#-features) • [🔒 Privacy](#-privacy-and-cost) • [❓ FAQ](#-faq) • [🛠️ Development](#%EF%B8%8F-development) • [🇮🇩 Bahasa Indonesia](#-ringkasan-bahasa-indonesia)

<img src="docs/screenshots/diagram-en.png" alt="A leave-request process with three lanes generated from one description, next to the assistant's summary" width="900">

</div>

---

## 🤔 Why BPMN AI Studio?

**Drawing a process by hand is slow:**

- ❌ You have to learn BPMN symbols before you can draw anything
- ❌ Every change means moving boxes and arrows again
- ❌ The forms, decision rules and requirements end up in separate files

**BPMN AI Studio helps:**

- ✅ **Plain words in, standard BPMN out.** Write it the way you would tell a colleague
- ✅ **Change it by chatting.** Only what you asked for changes
- ✅ **Everything in one place.** Diagram, forms, decision tables, requirements document and video
- ✅ **No lock-in.** Export a `.bpmn` file for Camunda, Signavio or bpmn.io
- ✅ **Use the AI you already have.** ChatGPT Plus or Pro, or an API key

---

## 🔄 How it works

```mermaid
flowchart LR
  A["💬 You describe<br/>the process"] --> B["📝 Outline<br/>to check"]
  B --> C["🗺️ BPMN<br/>diagram"]
  C -->|"chat or drag<br/>to change"| C
  C --> D["📋 Forms and<br/>decisions"]
  D --> E["📦 BPMN, PNG, PDF,<br/>Word or video"]
```

---

## 🚀 Quick start

**1. Start the app** (needs [Node.js](https://nodejs.org) 22 or newer):

```bash
npx bpmn-ai-studio
```

It opens at http://127.0.0.1:4141. Stop it with Ctrl+C.

**2. Connect your AI:** Settings → **Continue with ChatGPT**, or paste an API key.

**3. Describe a process:**

```
The employee submits a leave request, the manager approves or rejects it,
and HR updates the records.
```

**That's it.** No AI account yet? Choose **Try a sample first**, or open one of the ten templates.

> [!NOTE]
> Tested on macOS only. Windows and Linux are untested.

<details>
<summary><b>Run from source</b></summary>

Also needs [Bun](https://bun.sh). Use macOS, Linux or WSL, because `run.sh` is a shell script.

```bash
git clone https://github.com/dhaniarfebrin/bpmn-ai-studio.git
cd bpmn-ai-studio
./run.sh
```

The first start installs packages and builds the app, so it takes longer than later starts.

</details>

<details>
<summary><b>Options, update and remove</b></summary>

| Command | What it does |
|---|---|
| `npx bpmn-ai-studio --no-open` | Does not open the browser |
| `npx bpmn-ai-studio --port 5000` | Uses another port. Keep the same one: the browser stores diagrams per address |
| `npx bpmn-ai-studio@latest` | Runs the newest version |

Data folder and removal: [local/README.md](local/README.md).

</details>

---

## 📖 Your first diagram

### 1. Connect your AI

Open **Settings** (gear icon) and choose **Continue with ChatGPT**, or paste an API key.

<img src="docs/screenshots/settings.png" alt="Connect your AI dialog with Continue with ChatGPT, an API key field and the provider" width="800">

### 2. Describe the process

Say who does what, who decides, and what happens on a no. Not sure where to start? Choose **Interview me** and answer one question at a time.

<img src="docs/screenshots/empty-state.png" alt="Start screen with Interview me, three example prompts and the process templates" width="800">

### 3. Check the outline

For a larger request you first see the plan. Choose **Draw this**, skip it, or type what is wrong.

<img src="docs/screenshots/outline.png" alt="Outline with five phases and two decisions, and the buttons Draw this and Skip, draw now" width="800">

### 4. Change it by chatting

| Select steps and say what to do | Ask for a check, then **Apply** the fixes |
|---|---|
| ![Two selected steps shown as chips above the message "Add a reminder after 2 days if nobody answered"](docs/screenshots/selection.png) | ![Two problem cards in the chat; the step of the first one is outlined on the diagram](docs/screenshots/findings.png) |

Try these:

- *"Add a document check by HR before approval"*
- *"Who approves leave of more than 5 days?"*
- *"Can you check this diagram for problems?"*

Not happy with an edit? Choose **Undo AI change**.

### 5. Add forms and decisions

| **Create forms** drafts a form per User Task | **Decisions** holds the decision tables (DMN) |
|---|---|
| ![Form workspace: field palette, a leave form with five fields and the field inspector](docs/screenshots/forms.png) | ![Decisions workspace: a decision table with four rules and its details](docs/screenshots/decisions.png) |

### 6. Export and share

| Requirements document (PDF, Word, Markdown) | Video walkthrough (MP4, needs forms) |
|---|---|
| ![Product requirements document generated from the leave-request process](docs/screenshots/requirements.png) | ![Video walkthrough dialog with the main path, what-if scenarios and quality](docs/screenshots/video.png) |

The **Export** menu also saves `.bpmn`, `.dmn`, SVG and PNG files.

> [!TIP]
> Diagrams live in your browser. To keep a copy, click the diagram name at the top left and choose **Download backup**.

<details>
<summary><b>More screenshots</b></summary>

| Export menu | Widened Assistant for long answers |
|---|---|
| ![Export menu with BPMN, SVG, PNG, requirements document and video walkthrough](docs/screenshots/export-menu.png) | ![Widened Assistant with a table of who does what in the process](docs/screenshots/reading.png) |

| Indonesian interface | Camunda 8 Properties and engine checks |
|---|---|
| ![The leave-request process with the interface in Indonesian](docs/screenshots/diagram-id.png) | ![Camunda 8 Properties panel on a call activity with a red empty field, and the Engine checks list with Show links](docs/screenshots/properties.png) |

</details>

<sub>The screenshots use a mock model, so the chat answers in them are written by hand. A real model words things differently and can make mistakes: check a diagram before you rely on it.</sub>

---

## 💡 Features

| Feature | What you get |
|---|---|
| 💬 **Chat to diagram** | Pools, lanes, subprocesses, events and gateways from plain words |
| 🎯 **Precise edits** | Your names and arrangement stay; changed shapes are outlined |
| 🔍 **Diagram check** | One card per problem, with **Show on diagram** and **Apply** |
| 🎤 **Interview mode** | One question at a time when you do not know where to start |
| 📋 **Forms** | One form per User Task, drafted by AI, edited by drag and drop |
| ⚖️ **Decision tables** | DMN tables and FEEL checks, written from chat |
| 📄 **Requirements document** | PRD or SRS as PDF, Word or Markdown |
| 🎬 **Video walkthrough** | MP4 of the process, made in your browser |
| ⚙️ **Camunda 7 and 8** | Properties panel and engine checks before you deploy |
| 🌐 **Two languages** | English and Indonesian |

**Works with:** ChatGPT Plus or Pro sign-in, or an API key from OpenAI, Anthropic, Google Gemini, DeepSeek or any OpenAI-compatible router.

### All details

<details>
<summary><b>Diagram</b></summary>

- Chat generates and edits the diagram: pools, nested lanes, subprocesses, events, gateways, data objects and annotations (26 BPMN types). Import a `.bpmn` and edit it with the assistant.
- Changes only what you asked: your hand-renamed names and your arrangement stay, changed shapes are outlined and listed in the reply, and the assistant draws what it made step by step.
- Selected shapes, flows, lanes and pools are the context for "this". An ambiguous request gets a question with buttons.
- Automatic layout, a **Tidy layout** button, ten process templates that work without a key, several diagrams per browser, undo and redo of AI changes.

</details>

<details>
<summary><b>Forms</b></summary>

- One form per User Task, in a form workspace (**Forms (n)** in the top bar) and a **Form** tab: drag fields, validation, "show only when", and a walkthrough of the process with sample data.
- **Generate with AI** drafts forms for all User Tasks; the chat creates and edits forms too (drafts you review with **Apply** or **Discard**, changes applied at once), with **Undo last AI forms**.

</details>

<details>
<summary><b>Decisions (DMN)</b></summary>

- A **Decisions** workspace (dmn-js) for decision tables, expressions and the DRD; import and export `.dmn` (1.1 and 1.2 are converted to 1.3); FEEL and per-engine checks; **Delete all decisions** (with Undo) clears them in one step.
- A Business Rule Task calls a decision from its **Decision** tab. The chat writes decision tables, rows and hit policies, including PRIORITY and OUTPUT ORDER output values, and can draw a process and its decisions in one request. Nothing is deployed.

</details>

<details>
<summary><b>Requirements document</b></summary>

- **Export → Requirements document…** builds a PRD or an SRS (English or Indonesian; the SRS walks the process step by step, one card per step with its form fields) from the diagram, its forms and its decisions, with a traceability matrix and open questions; download it as PDF (print), Word or Markdown. **Write with AI** drafts the narrative sections, which you apply or discard.

</details>

<details>
<summary><b>Video walkthrough</b></summary>

- **Export → Video walkthrough…** films the process as MP4 videos in your browser (Chrome, Edge or Firefox with WebCodecs): pick the main path, what-if alternatives, exceptions and the message exchange, with data captions, form fill-ins, optional sound effects and optional AI narration. It goes inside subprocesses, covers event subprocesses, link jumps, multi-instance tasks and compensation, checks linked decision tables with sample values, can add a requirements overview video, and plays a finished video in the form. Quality is one choice (Quick 720p, Sharp 1080p, Smooth 1080p/60 fps); two or more finished videos download as one zip. The form shows a token and cost estimate before anything is sent; without AI narration no request is made at all.
- Limits: needs WebCodecs (the menu item is hidden otherwise); Firefox renders slower than real time and writes no AAC audio; a call activity stays one step; subprocesses deeper than two levels stay one step; decision-table sample values are made up from the table. Details in the [0.13.0 release notes](CHANGELOG.md).

</details>

<details>
<summary><b>Engines (Camunda 7 and 8)</b></summary>

- Pick None, Camunda 7 or Camunda 8 per diagram. The engine's Properties panel appears, empty required settings get placeholders so the file deploys, and **Engine checks** list problems with a **Show** button that opens the field. Checks never block an export.

</details>

<details>
<summary><b>Assistant</b></summary>

- A larger request first gets an outline to draw, skip or correct. Asked to check a diagram, it answers with one card per problem, each with **Show on diagram** and **Apply**.
- Answers appear while they are written, with headings, lists, code and tables. The panel can be widened for reading, and the model you pick is remembered.
- Sign in with ChatGPT (local version only), or bring your own key: OpenAI, Anthropic, Google Gemini, DeepSeek or any OpenAI-compatible router. Questions are answered read-only from the diagram, the forms and the decisions; replies are checked, repaired once, and every fallback is logged locally (**Copy diagnostics**).
- Cancel, elapsed time and token count while it works; plain-language provider errors; a session cost estimate for priced models; first-run privacy notice; multi-tab guard; workspace backup.

</details>

---

## 🔒 Privacy and cost

| | |
|---|---|
| **Your diagrams, chat and settings** | Stay in your browser. There is no account with us, and the local version sends us nothing |
| **Prompts and diagram contents** | Go to the AI provider you chose, under your own account |
| **ChatGPT sign-in** | Kept in a file on your computer, not in the browser |
| **API key** | Stored in your browser and sent only to that provider. **Clear stored key** in Settings removes it |
| **Cost** | The app is free. AI use counts against your ChatGPT plan or your API key |

> [!WARNING]
> Use the app only on a computer you do not share. While it runs, other programs and users on that computer can reach it and use your ChatGPT plan. Details: [local/README.md](local/README.md).

A build that sets `VITE_API_URL` adds an optional cloud layer (Google sign-in, sync, share links, Studio AI) that does send data to that server. The local version is built without it: [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md).

This project is not affiliated with, or endorsed by, OpenAI.

---

## ❓ FAQ

<details>
<summary><b>Do I need to know BPMN?</b></summary>

No. Describe the work in your own words. If a word is unclear, ask the assistant about the diagram.

</details>

<details>
<summary><b>Can I try it without an AI account?</b></summary>

Yes. The sample and the ten templates work without AI, and you can edit them by hand.

</details>

<details>
<summary><b>Can I sign in with my Claude subscription?</b></summary>

No. Sign-in works with ChatGPT only. For Claude models, use an Anthropic API key.

</details>

<details>
<summary><b>My diagrams are gone. What happened?</b></summary>

The browser stores diagrams per address. Check that you use the same browser and the same port as before (4141 by default).

</details>

<details>
<summary><b>Can I open a diagram I already have?</b></summary>

Yes. Import a `.bpmn` file and keep editing it with the assistant.

</details>

---

## 🛠️ Development

```bash
git clone https://github.com/dhaniarfebrin/bpmn-ai-studio.git
cd bpmn-ai-studio
bun install
bun run dev          # http://localhost:5173
```

The full tutorial is in **[CONTRIBUTING.md](CONTRIBUTING.md)**: working without an API key, tests, project structure and pull requests.

**Built with:** React 19, TypeScript, Vite, Tailwind, bpmn-js, dmn-js and the Vercel AI SDK.

<details>
<summary><b>All documentation</b></summary>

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

</details>

Found a bug or have an idea? [Open an issue](https://github.com/dhaniarfebrin/bpmn-ai-studio/issues).

---

## 🇮🇩 Ringkasan (Bahasa Indonesia)

BPMN AI Studio mengubah penjelasan proses kerja dalam bahasa sehari-hari menjadi diagram BPMN, lengkap dengan form, tabel keputusan, dokumen kebutuhan (PRD/SRS) dan video walkthrough.

1. Pasang Node.js 22 atau lebih baru, lalu jalankan `npx bpmn-ai-studio`. Aplikasi terbuka di http://127.0.0.1:4141.
2. Buka **Pengaturan** (ikon gerigi), lalu pilih **Lanjutkan dengan ChatGPT** jika punya ChatGPT Plus atau Pro, atau tempel API key sendiri.
3. Ketik prosesnya, periksa kerangkanya, lalu minta perubahan lewat chat.
4. Simpan lewat menu **Ekspor**.

Diagram, chat dan setelan tersimpan di browser Anda. Prompt dan isi diagram dikirim ke penyedia AI yang Anda pilih. Baru diuji di macOS.

---

## 📄 License

MIT, see [LICENSE](LICENSE). © Dhaniar Febrin.
