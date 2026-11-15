# Code standards

These rules apply to new code and to files a task already touches. Existing code that breaks them is cleaned up step by step (see the import guard below), never in a sweep through files the task does not need.

SOLID is applied in the idiom of each language. No extra layers, no interface with a single implementation unless a test or a second source needs it. Less clear code beats more layers.

## 1. Principles

| Principle | Meaning here |
|---|---|
| SRP | One folder = one feature or one domain; one file = one topic. A non-test source file over ~600 lines is a signal to split (generated, vendored and i18n files excepted). |
| OCP | Add variation through data or a new module, not a new `if/switch` in a core path. Existing examples: `src/lib/exportGate.ts` for export items, providers in `src/lib/providers/`, renderer scene kinds in `renderer.sub.ts`. |
| LSP | Every implementation of a contract (provider, walker, engine target) meets the contract written in its type comment; the contract is tested. |
| ISP | Pass a function the narrow slice it needs (`provider`, `onUsage`), not the whole store or graph object. |
| DIP | `src/lib` is pure: it never reads global state or UI. State, side effects and wiring live in `src/store`, `src/features` and `src/components`, which call into `src/lib`. |
| DRY | Domain rules have one home (graph topology in `src/lib/graphTopology.ts`, export enablement in `exportGate.ts`, video layout caps in `src/lib/video/layout.ts`). Three similar lines are not yet a reason to abstract. |

## 2. Dependency direction (frontend)

```
main.tsx / App.tsx  ->  features/*  ->  components/ (shared UI)  ->  lib/*
                              \-> store/  ------------------------/
```

- `src/lib/**` imports only `src/lib/**`, `src/types/**`, `src/i18n/**` (translators passed in are preferred) and packages. It never imports `@/store`, `@/features` or `@/components`.
- `src/store/**` may import `src/lib/**` and types, never features or components.
- `src/components/**` (shared UI) may import `lib`, `store`, `ui`; never a feature.
- A feature imports another feature only through that feature's public entry (`src/features/<name>/index.ts`) and never in a cycle. Code two features both need moves to `src/lib` (pure) or `src/components` (UI).
- The app root (`App.tsx`) is the only place that wires features together.

### How to make a `lib` function pure

| Smell in `src/lib` | Fix |
|---|---|
| `useAppStore.getState().x` read | Take `x` as a parameter; the caller in a feature or hook reads the store. |
| `useAppStore.getState().doSomething(...)` write | Return the value, or take a callback (`onUsage`, `onLossy`); the caller writes the store. |
| Orchestration across several stores (reset, reload guard) | Move the function to `src/store` or the owning feature; keep only the pure part in `lib`. |
| Import of a pure helper that lives under `features/` | Move the helper to `src/lib/<domain>/` with `git mv` and update imports. |

### Guard

`eslint.config.js` enforces the direction with `no-restricted-imports` for `src/lib/**` (`@/store/*`, `@/features/*`, `@/components/*` and their relative forms). Known violations are listed in an explicit allowlist in that config with a `// TODO(code-standards)` comment; the list only shrinks. A new violation fails `bun run lint`.

## 3. Structure

- `src/features/<name>/`: `components/`, `hooks/`, pure helpers specific to the feature, and an `index.ts` that exports what other code may use.
- `src/lib/<domain>/`: pure logic grouped by domain. New files go into a domain folder (`graph/`, `engine/`, `storage/`, `export/`, `forms/`, `dmn/`, `video/`, ...), not into the flat `src/lib/` root. Existing flat files move only when a task touches them.
- Tests sit next to the file: `x.ts` + `x.test.ts` (variants `x.<case>.test.ts`); self-checks keep the `*.selfcheck.ts` name.
- `src/lib/layoutEngine/` is vendored (see its `UPSTREAM.md`): do not restyle or refactor it.

## 4. TypeScript and React

- `strict` stays on. No `any`; use `unknown` and narrow.
- Components render and handle events. Data loading, model calls and side effects live in hooks (`useXxx`) or in `submit/`-style modules; pure transforms live in `lib`.
- One exported component per file. A small private helper component may share the file.
- Hooks clean up (abort, unsubscribe, `live` flag); effects never set state only to mirror props (`react-hooks/set-state-in-effect`).
- Text shown to users goes through i18n (`en.ts` and `id.ts` together); pure `lib` code takes a `tr` argument (see `src/lib/video`).
- Every `eslint-disable` carries its reason on the same line.

## 5. Formatting and lint

- Prettier config in `.prettierrc` is the source of truth (semicolons, single quotes, `printWidth` 100, trailing commas `es5`).
- `bun run lint` and `tsc -b` pass on every commit.
- New dependencies are pinned to an exact version at least two weeks old.

## 6. Backend Go (`api/`)

The current layout already fits this standard; keep it:

- `cmd/api/main.go` is the composition root: reads env, wires dependencies, no logic.
- `internal/httpx` declares the interfaces it consumes (`TokenVerifier`, `Users`, `Diagrams`) and has one file per resource; `internal/store` implements them, one file per aggregate; `pgx` errors never leave `store`.
- The server stores and forwards; product logic stays in the client (docs/CLOUD-ARCHITECTURE.md). Add a domain package only when the server gains real rules.
- `gofmt`, `go vet` and the tests (commands in `NOTES.md`) pass; DB tests run against a throwaway Postgres before a change is called done.

## 7. Process

- A refactor step changes no behaviour and ends with the same unit tests green, plus the e2e specs of the touched area. Watch model call counts (`/__count`) in e2e.
- One commit per step; never mix a refactor with a feature.
- Move files with `git mv` so history stays readable.
