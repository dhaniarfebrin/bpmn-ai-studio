# Known Issues

Living list of defects and gaps in the current codebase. Derived from the code on 2026-10-24, not carried over from older sprint notes.

Baseline at time of writing: all 13 `src/lib/*.selfcheck.ts` pass, `bun run build` and `bun run lint` succeed, and the build emits one main JavaScript chunk of ≈2,624 kB (≈701 kB gzip by Vite's report; last measured before the auto-layout change). `bpmn-auto-layout` loads only through `layout.worker.ts`, so it should stay in a separate worker chunk — remeasure and update this line after the next build. CI runs the same build, lint and selfcheck loop on Node 22.12 (`.github/workflows/ci.yml`).

Severity: **P1** = produces a wrong or partial diagram, or loses user work. **P2** = UX or quality defect with a clear workaround. **P3** = dead weight and stale docs.

## Resolved (2026-10-24)

Each item names the code that now handles it. These are code-path and fixture claims; the artifact/link path additionally has one recorded live run (see #14).

- **Render-failure persistence** — the graph is persisted only when `synced` is true; a failed `importXML` sets `renderError` and `lastFailedInput` and leaves the stored graph untouched (`src/features/chat/hooks/useChatLogic.ts`).
- **Fit-viewport** — every import path calls `canvas.zoom('fit-viewport', 'auto')` (`renderToModeler`, `importDiagram`, reset, zoom-fit button).
- **Manual-edit discard warning** — before a full re-import the hook compares the last XML it wrote with the live `saveXML` output and asks for confirmation when they differ.
- **Boot StrictMode banner** — the boot render effect uses a `cancelled` flag, and `BpmnCanvas` cancels pending imports per effect run, so the second StrictMode pass cannot double-import.
- **Keyboard config** — the modeler is created with only the properties panel modules and `BpmnImporterModule`; no custom keyboard module remains.
- **Raw parse error** — `parseRichGraph` maps a `JSON.parse` failure to "Model returned malformed JSON. Please retry or rephrase the prompt." and keeps the cause.
- **Split storage keys** — `bpmn-studio.richGraph.v1` is the only diagram store; the canvas autosave key and its code path are gone.
- **Export** — the toolbar downloads the current diagram as `diagram.bpmn` (`saveXML`) and `diagram.svg` (`saveSVG`).
- **429/timeout/abort** — `llmLimits.ts` defines retryable statuses, a 120 s request timeout and an `AbortController`; a cancel is treated as a non-error and clears progress (`llmTransport.ts`, `useChatLogic.ts`).
- **Chat persistence** — the last 50 messages are stored under `bpmn-studio.chat.v1` (`src/features/chat/chatHistoryStorage.ts`).
- **Dead code/deps** — the legacy command pipeline, unused continuation constants, apply-guard plumbing, lane-conversion stubs and the no-op modal are gone; `xmldom` and `@ai-sdk/react` are no longer declared. `bpmn-auto-layout` is declared again, pinned at `2.0.0-alpha.2`.
- **Pool gap** — `autoLayoutXml` runs `bpmn-auto-layout@2.0.0-alpha.2`, whose output keeps pools at least 80 px apart on the fixtures; `validateLayoutXml` rejects a smaller gap (`pool-gap`). Evidence: `autoLayout.selfcheck.ts` lays out `fixtures/twoPool.bpmn` and `fixtures/rich.bpmn`; `layoutValidate.selfcheck.ts` passes `fixtures/twoPool.bpmn` and the checked-in alpha output `fixtures/rich-laid-out.bpmn`, and fails a hand-built zero-gap fixture. Code-path and fixture evidence, not a live-model run.
- **Gateway same-row branches** — the alpha's layered placement puts a gateway's outgoing targets on different rows; `validateLayoutXml` rejects a gateway whose outgoing targets all sit on one row (`gateway-same-row`). Evidence: `fixtures/rich-laid-out.bpmn` has gateway `g1` branching to `sub1` and `erej` at different y positions and passes `layoutValidate.selfcheck.ts`. The failure path has no dedicated fixture yet.
- **Diagonal message flows** — `validateLayoutXml` reports `edge-diagonal`, and the layered output is orthogonal. Evidence: `layoutValidate.selfcheck.ts` asserts a diagonal fixture fails and the laid-out fixtures pass.
- **Edges through shapes** — `validateLayoutXml` reports `edge-through-shape` using Liang–Barsky segment clipping. Evidence: `layoutValidate.selfcheck.ts` asserts an obstacle fixture fails and the laid-out fixtures pass. Layout failures fall back to the base XML with a warning, so a regression degrades rather than blocks.
- **Artifacts, groups, link events and a detached second pool** — the schema accepts `bpmn:TextAnnotation`, `bpmn:DataStoreReference` and `bpmn:Group` plus `eventDefinition: 'link'`, `text`, `linkName` and `group`. `graphToXml` emits the root `dataStore`, `category`/`categoryValue`, `textAnnotation`, `dataStoreReference`, `group`, `linkEventDefinition` and member `categoryValueRef` on the simple, lane and multi-pool paths. `normalizeRichGraph` skips artifacts in lane repair and warns `link-unpaired`; in a collaboration a lane-less artifact takes its pool from its association partner and a group from one of its members. Evidence: `richGraphSchema.selfcheck.ts`, `richGraphNormalize.selfcheck.ts` and `graphToXml.selfcheck.ts` assert the new elements and roots; `autoLayout.selfcheck.ts` lays out `fixtures/artifacts.bpmn`, `fixtures/two-pool-detached.bpmn` and `fixtures/link.bpmn`; `layoutValidate.selfcheck.ts` validates the laid-out XML of all three. Code-path and fixture evidence, not a live-model run.


## Open

### 1. Single ≈2.6 MB JavaScript chunk — P2

`react`, `bpmn-js`, the properties panel and every provider factory load on first paint. The only dynamic import is `bpmn-auto-layout` inside the layout worker, so it does not reduce this chunk. Vite warns about chunk size.

Fix direction: lazy-load the properties panel and the non-selected provider SDKs.

### 2. No test framework — P2

Coverage is the 13 hand-run `*.selfcheck.ts` scripts, including the layout pair. CI executes them, but there are no tests for `useChatLogic`, `useAppStore`, or the render/layout fallback paths, and no browser test for `applyGraphOps` or the layout worker.

Fix direction: add a runner (Vitest) around the selfchecks, then cover the chat hook and the store.

### 3. API key in localStorage — P2

BYOK is a deliberate design constraint (`github-issue-setup.md`), but the key is readable by any script on the origin via the persisted `bpmn-ai-storage` blob (`src/store/useAppStore.ts`). There is no backend, so a key cannot be scoped or revoked server-side.

### 4. Structural diff ops still fall back to a full re-import — P2

`graphDiff` emits create/remove/update ops for elements and flows, but `useChatLogic` replays only `update-element` through `applyGraphOps`. Anything structural rebuilds the XML, reruns layout, and calls `importXML`. Manual canvas edits outside the diffed graph are therefore lost after a confirmation prompt, and undo history is reset.

Fix direction: cover create/remove/connect in `applyGraphOps` with browser-level selfchecks, then widen the replay condition.

### 5. No import of an existing `.bpmn` file — P2

The canvas only renders XML produced from `RichGraph`. There is no file input or drop handler, so a diagram authored elsewhere cannot be opened or edited.

### 6. Multi-diagram support — P3

One stored graph, one `bpmn-studio.richGraph.v1` key, one canvas. Starting a new diagram means resetting the current one.

### 7. Single-pool lane tiling is content-derived — P3

Multi-pool collaborations split each pool's height equally across lanes (`buildMultiPool` in `src/lib/graphToXml.ts`). The single-pool emitter (`buildWithLanes`) still places boundaries at content midpoints (`computeLaneBoundaries`), so a lane with two rows can render taller than its neighbours. Cosmetic. With auto-layout on, `bpmn-auto-layout` rewrites lane bounds, so this only shows when layout is disabled or falls back.

### 8. Auto-layout depends on a pre-release — P2

`bpmn-auto-layout@2.0.0-alpha.2` is the only layout engine and it is an alpha (MIT, pinned). Its output is gated by `validateLayoutXml`, but an algorithm regression would degrade every diagram to the base geometry with only an amber warning. No upgrade path has been tested beyond this version, and `rich-laid-out.bpmn` is a checked-in snapshot of its current output.

Fix direction: when a stable 2.x ships, diff its output on all fixtures in `src/lib/fixtures/` before bumping the pin.

### 9. Participant left edges can be ragged — P3

The alpha lays out each pool's contents independently, so lane bands and pool margins do not always share a left edge. `layoutValidate` checks containment (`node-outside-lane`, `lane-outside-participant`) but not alignment, so this passes validation. Cosmetic.

### 10. Old renderer still present as the fallback path — P3

`richGraphToRender.ts` + `graphToXml.ts` still produce base geometry and DI, and `renderToModeler` keeps them live for `VITE_AUTO_LAYOUT=false` and every layout failure. This is intentional redundancy, not dead code; it also means the base path cannot be deleted without losing the fallback.

### 11. Expanded subprocess layout has no failure-path fixture — P3

`validateLayoutXml` skips containment for expanded subprocesses. `fixtures/artifacts.bpmn` now contains an expanded subprocess with visible children and `autoLayout.selfcheck.ts` / `layoutValidate.selfcheck.ts` assert it lays out and validates, so the happy path is covered. There is still no fixture that pins the skipped-containment branch itself, and no fixture asserts layout *inside* the subprocess beyond "no issues".

Fix direction: extend `layoutValidate.selfcheck.ts` to assert the subprocess children are non-overlapping and inside the expanded bounds, and add a failing containment fixture.

### 12. Canvas overlays are out of scope — P3

There are no sticky notes, numbered badges, `+` markers, or any other non-BPMN overlay on the canvas. Notes are expressed as `bpmn:TextAnnotation` elements in the graph instead. This is a deliberate boundary, not a pending defect; the renderer must not grow an overlay layer without an explicit request.

### 13. Participant order can flip when a message flow and link events coexist — P2

When one collaboration carries both a cross-pool message flow and a paired `link` event, the participant order in the laid-out XML can differ from the order of `graph.pools`. `validateLayoutXml` checks pool gaps and containment but never compares participant DI order with the declared order, so a flip passes validation. No fixture combines the two shapes: `two-pool-detached.bpmn` has the message flow and `link.bpmn` has the pair.

Fix direction: add a fixture with both, then assert participant DI order equals `graph.pools` order in `layoutValidate.selfcheck.ts`.

### 14. Artifact/link handling is verified only on one live happy path — P2

A DeepSeek + Chromium run on 2026-10-24 produced a two-pool graph containing a text annotation, a data store, a group frame and a paired `link` throw/catch, with no fallback warning; the exported `.bpmn` re-parsed with the expected invariants (README: Live verification). That closes the "no live-model evidence" gap for the simple case. Still untested live: a model omitting an artifact it was asked for, setting `group` to a name with no matching frame, reusing one `linkName` across more than two events, or pairing a link across pools. `link-unpaired` and the pool-inference fallback are warnings/fallbacks, not hard errors.

Fix direction: capture negative-prompt runs (missing frame name, three events sharing a link name, cross-pool link pair) and assert the resulting warnings and render outcome.

## Document inventory

Historical, not a source of truth. Kept for context.

| File | Subject | Status |
|---|---|---|
| `github-issue-setup.md` | initial scaffold, 30/70 split | layout superseded; BYOK/storage rules still binding |
| `github-issue-sprint1-fix.md` | grid layout, component exports | superseded by floating UI |
| `github-issue-sprint1.5-ui-polish.md` | navbar, slate/indigo theme | navbar removed; palette still in use |
| `github-issue-sprint6-llm-refactor.md` | adopt Vercel AI SDK `streamText` | implemented in `src/lib/llmTransport.ts` |
| `github-issue-sprint8-token-optimization.md` | token budgeting | implemented: limits + compact retry |
| `github-issue-sprint9-pool-lane-rendering.md` | pool/lane DI via `bpmn-auto-layout` | revived: 2.0 alpha now writes DI in the layout stage |
| `github-issue-sprint10-incremental-json.md` | 100% incremental JSON commands | superseded by RichGraph full-state |
| `github-issue-sprint12-layout-fixes.md` | stacked lanes, missing names, duplicate nodes | fixed in `normalizeRichGraph` |

## Verification commands

```bash
# Node 22.12+ (CI pins setup-node 22.12)
bun run build
bun run lint
for f in src/lib/*.selfcheck.ts; do npx tsx "$f" || exit 1; done
```
