# Contributing

How to run BPMN AI Studio from source, change it, and send the change. To only use the app, see [Install](README.md#install).

## Set up

You need:

- [Node.js](https://nodejs.org) 22.20 or newer
- [Bun](https://bun.sh) (the lockfile is `bun.lock`; npm would resolve other versions)
- Go 1.22 and Docker only if you work on the optional cloud API in `api/`

```bash
git clone https://github.com/dhaniarfebrin/bpmn-ai-studio.git
cd bpmn-ai-studio
bun install
bun run dev          # http://localhost:5173, reloads when you save
```

To send a change, fork the repository first and clone your fork.

## Work without an API key

The end-to-end tests use a small mock model that answers with fixed replies. You can use it during development too, so nothing costs money and nothing leaves your computer.

1. In a second terminal, start it:

   ```bash
   node e2e/mock-llm-server.mjs     # http://127.0.0.1:4321/v1
   ```

2. In the app, open Settings and set the provider to **Custom Router**.
3. Fill in API key `mock`, base URL `http://127.0.0.1:4321/v1` and model ID `mock`. Choose **Add model**, then **Connect**.
4. Send *"Draw a simple leave approval process"*. You get a small diagram with Start, Work and End.

The mock always gives the same kind of answer. To judge the quality of real answers, use your own key in Settings.

## Work on the local version

`bun run dev` is the app alone. **Continue with ChatGPT** needs the local server in `local/`:

```bash
./run.sh --no-open               # builds when the source changed, then serves http://127.0.0.1:4141
```

| Command | What it does |
|---|---|
| `bun run build:local` | Builds the app into `local/dist` |
| `bun run local` | Starts the server with the existing build |
| `bun run test:local` | Tests of the server |

The server has no dependencies. `local/` is also the npm package `bpmn-ai-studio`.

## Check your change

Run these before you open a pull request:

```bash
bun run lint
bun run build                            # type check and production build
bunx vitest run <path to a test file>    # the tests of the files you touched
```

More tests, when the change needs them:

| Command | What it does |
|---|---|
| `bun run test` | 16 selfcheck files, about 4,400 Vitest tests and the local server tests |
| `bunx playwright install chromium` | Once, before the first browser test |
| `bunx playwright test e2e/<file>.spec.ts` | One browser test file, against the mock model |
| `bun run e2e:quick` | Browser tests without the screen-size matrix |
| `bun run e2e` | All browser tests (about 480) against a production build |
| `bunx playwright test --last-failed` | Only the tests that failed last time |
| `bun run screenshots` | Rewrites `docs/screenshots/*.png` with the mock model |
| `bun run validate:bpmn <dir>` | Structural checks on `.bpmn` files |
| `bun run validate:dmn <dir>` | FEEL, structure and engine checks on `.dmn` files |
| `bun run eval:live` | Real provider, needs a key and costs money: [eval/README.md](eval/README.md) |

Smoke tests on real Camunda 7 and 8 engines: [scripts/smoke/README.md](scripts/smoke/README.md). How the tests and fixtures are organised: [docs/INTERNALS.md](docs/INTERNALS.md#tests-and-fixtures).

## Find your way around

```
src/features/   bpmn (canvas, Properties panel), chat (assistant, submit pipeline), forms, dmn,
                reqdoc (requirements document), video (walkthrough), workspace, storage, cloud
src/components/ shared UI: top bar, settings, dialogs
src/lib/        logic without UI: providers, prompts, graph model, validators, layout, engine checks
src/store/      Zustand store
src/i18n/       English and Indonesian texts
local/          local server and npm package
api/            optional cloud API (Go)
e2e/            Playwright specs and the mock model
eval/           evaluation against real providers
scripts/        selfchecks, validators, screenshots, Camunda smoke tests
docs/           architecture and internals
```

Built with React 19, TypeScript 6, Vite 8, Tailwind, Zustand, bpmn-js 18, dmn-js 18, Vercel AI SDK 6 and Zod 4.

Good places to start reading:

- [docs/INTERNALS.md](docs/INTERNALS.md): what happens between a chat message and a changed diagram
- [docs/AGENT-ARCHITECTURE.md](docs/AGENT-ARCHITECTURE.md): the layers of the assistant
- [docs/code-standards.md](docs/code-standards.md): which folder may import which, naming and file size
- [KNOWN-ISSUES.md](KNOWN-ISSUES.md): open limits

## Build-time variables

All optional, in `.env.local`:

| Variable | Effect |
|---|---|
| `VITE_API_URL` | Base URL of the cloud API; shows sign-in, sync, share links and Studio AI |
| `VITE_FEEDBACK_URL` | Link behind the **Send feedback** button (hidden when unset) |
| `VITE_INCREMENTAL_APPLY=false` | Imports the full diagram on every change instead of patching the canvas |

## Send a pull request

1. For anything larger than a small fix, [open an issue](https://github.com/dhaniarfebrin/bpmn-ai-studio/issues) first, so the approach is agreed before you build it.
2. Keep one topic per pull request, and add a test for changed behaviour.
3. Put every new interface text in both `src/i18n/en.ts` and `src/i18n/id.ts`.
4. Write commit messages like the existing ones: `feat(chat): ...`, `fix(local): ...`, `docs: ...`.
5. CI builds and lints every pull request.

## Release (maintainers)

1. Describe the changes under `## [Unreleased]` in `CHANGELOG.md`.
2. Run `bun run release:patch`, `release:minor` or `release:major`. It writes the new version to both `package.json` files and the changelog, and commits nothing.
3. Commit as `chore(release): vX.Y.Z` and merge it to `main` through a pull request.
4. On an up-to-date `main`, run `bun run release:publish`. It builds the app, runs the server tests and publishes the npm package; npm asks you to confirm. Add `--dry-run` to try it without publishing.

## Report a bug

When you report a bug, include the version (`bpmn-ai-studio --version` or the About dialog), your browser, and the prompt or `.bpmn` file that shows it. Remove confidential names first, and never paste an API key or the content of `chatgpt.json`.

Contributions are released under the [MIT license](LICENSE).
