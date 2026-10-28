# Optimization Execution Plan

Scope: fix token blow-up and non-deterministic canvas geometry. Derived from the analysis in [KNOWN-ISSUES.md](../../KNOWN-ISSUES.md) and the two design passes recorded in this session.

Two decisions drive every task below:

1. **The model never emits coordinates.** `layout` is a pure function of `elements`, `flows`, `lanes`. Prompt guidance for coordinates is deleted; the renderer owns geometry.
2. **The edit request carries only what the model needs to apply an edit.** `meta.editHistory`, per-element `layout`, per-element `description` and `attributes.custom` are stripped before sending.

## Waves and file ownership

Parallel safe because no two tasks write the same file. Interfaces are fixed here, so tasks can run concurrently.

| Wave | Task | Owns | Depends on |
|---|---|---|---|
| 1 | A — normalize/repair | `src/lib/richGraphNormalize.ts` (+selfcheck) | — |
| 1 | B — deterministic layout + routing | `src/lib/richGraphToRender.ts`, `src/lib/graphToXml.ts` (+their selfchecks) | interface of A's export |
| 1 | C — prompt cleanup | `src/lib/skill.ts` | — |
| 1 | D — edit payload strip | `src/lib/richGraphStrip.ts` (+selfcheck) | — |
| 2 | E — transport | `src/lib/llmTransport.ts`, `src/lib/llmLimits.ts`, `src/lib/providers/*.ts` | A, D interfaces |

## Fixed interfaces

```ts
// src/lib/richGraphNormalize.ts
export interface NormalizeWarning { code: string; message: string }
export function normalizeRichGraph(g: RichGraph): { graph: RichGraph; warnings: NormalizeWarning[] }

// src/lib/richGraphStrip.ts
export function stripForEdit(g: RichGraph): RichGraph

// unchanged public signatures
export function richGraphToRenderGraph(rich: RichGraph): RenderGraph
export function graphToXml(graph: RenderGraph): string
```

## Out of scope (deliberately deferred)

The ops/diff protocol for edits (`−97%` output). It changes the wire format, needs frontend `applyOps` idempotency, and cannot be verified end to end in this environment — no provider API key is available, so only selfchecks and the build could pass. Recorded as the next step after this plan ships.

## Acceptance gate

```bash
bun run build
for f in src/lib/*.selfcheck.ts; do npx tsx "$f"; done
```

Plus one runtime check: a fixture RichGraph injected into `localStorage` under `bpmn-studio.richGraph.v1`, loaded in the dev server, lane rectangles matching the lane count with equal heights.

## Status — executed 2026-10-24

| Task | Result |
|---|---|
| A normalize/repair | `src/lib/richGraphNormalize.ts` + selfcheck. 6 rules, purity proven. |
| B deterministic layout + routing | `richGraphToRender.ts` rewritten (input `layout` ignored, id tie-breaks, collision shift), `graphToXml.ts` ordered orthogonal waypoints + lane-aware exits. 3 selfchecks extended. |
| C prompt cleanup | `skill.ts`: coordinate + flow-direction sections deleted, one prohibition bullet each. Analyze prompt 1168 → **906 tok** (−22%), edit prompt 389 → **295 tok** (−24%). |
| D edit payload strip | `src/lib/richGraphStrip.ts` + selfcheck. State sent on edit **−46%**. |
| E transport | per-provider `maxOutputTokens` (openai/anthropic/router 16384, gemini 8192), bounded continuation using `MAX_CONTINUATION_ROUNDS`, DEV usage log, `stripForEdit` wiring. |

Coordinator fixes on top of the agent output (runtime evidence, not agent-reported):

- `computeLaneBoundaries` clamps boundaries monotonic, so a branch that crosses a band can never produce a negative-height lane.
- Gateway override keeps the target's lane-derived `y` and only moves `x`. Before the fix the happy branch pulled a lane-2 element into lane 1's row (measured lane heights 271/189/431, node straddling the boundary); after, all 8 fixture nodes sit inside their assigned lane (265/362/265).

Final verification: 8/8 selfchecks PASS, `bun run build` OK, browser fixture renders 8 nodes / 7 connections / 3 lanes with the dangling flow pruned.

Deferred: the ops/diff protocol (P2). Recorded as the next step; unverifiable here because no provider API key is available for a live round-trip.


## Wave 3 — multi-pool support (A: our layer, B: bpmn-js extension)

Planned by `deepseek-v4-pro`, executed by four flash subagents in wave 1 (schema, normalize, prompt, canvas module) and two in wave 2 (renderer, emitter), with the coordinator owning the final geometry fix.

| Slice | Files | Result |
|---|---|---|
| Schema | `richGraphSchema.ts` (+selfcheck) | `flows[].default?: boolean` |
| Normalize | `richGraphNormalize.ts` (+selfcheck) | pool assignment, per-pool lane order, cross-pool `sequence`→`message`, same-pool `message`→`sequence` |
| Renderer | `richGraphToRender.ts` (+selfcheck) | pool-offset lane bands, `poolId` and flow metadata carried through |
| Emitter | `graphToXml.ts` (+selfcheck) | one participant/process/laneSet per pool, `<bpmn:messageFlow>` with DI for cross-pool flows, gateway `default`, `<bpmn:conditionExpression>` |
| Canvas | `BpmnImporterModule.ts` (new), `BpmnCanvas.tsx`, `useAppStore.ts` | import warnings via event bus → store → amber banner |
| Prompt | `skill.ts` | `poolId` required on lanes, per-pool `order`, cross-pool flows must be `kind:"message"`, one `default` flow per gateway |

Coordinator fix on top of the agent output: participant bounds are now derived from lane bands rather than node content, and lanes split equally inside a pool. Before the fix the E2E fixture showed pool 1 at height 169 and pool 2 starting at y=615; after, the two participants are contiguous (0–564 / 557–1400 at fit zoom).

Verification: 9/9 selfchecks, `bun run build` clean, lint unchanged from baseline (7 pre-existing errors, 1 warning), and three live DeepSeek runs with 2-pool prompts:

| Run | Pools | Participants in DOM | Message flows | Sequence flows |
|---|---|---|---|---|
| Purchase requisition | Customer, Company | 2 | 1 | 6 |
| Employee onboarding | HR, IT | 2 | 4 | 2 |
| Bank loan | Applicant, Bank | 2 | 2 | 7 |

Screenshots: `/tmp/bpmn-review/multipool-1.webp` … `multipool-3.webp`.

## Waves R1–R5 (2026-10-24, third)

Planned by `deepseek-v4-pro`; executed by eight flash slices, then hardened against live E2E failures.

| Stage | What landed |
|---|---|
| R1 routing | emitter stops writing `<di:waypoint>`; the app re-routes connections after import with bpmn-js's own `modeling.layoutConnection`, then clears the command stack |
| R2 validation | `bpmnValidate.ts` parses generated XML with moddle and checks dangling refs, duplicate ids and multiple gateway defaults; parse failures block the import, softer warnings go to the banner |
| R3 incremental apply | `graphDiff.ts` + `applyGraphOps.ts`; a response whose diff is pure property updates is applied through `modeling` so the canvas is not rebuilt; everything else keeps the import path |
| R4 node types | event-based gateway, intermediate throw/catch events with message/timer definitions, data object reference + `association` flows |
| R5 containers | subprocess containment (`subprocessId`) and boundary events (`attachedTo`, `cancelActivity`), including nesting in the XML, DI `isExpanded`, and scope-aware emission |

Coordinator fixes after the first live run (all found by E2E, none by selfchecks):

1. Boundary events were emitted inside the subprocess that hosts their host, which makes their outgoing flow cross a scope boundary and fail to import. They now live in the parent scope.
2. `isExpanded` was written on the semantic `<bpmn:subProcess>` (moddle rejects it) and `attachedTo` on a `BPMNShape` (not a moddle attribute). Both corrected: `isExpanded` on the DI shape, `attachedTo` removed.
3. Normalisation now drops flows that cross a subprocess boundary, with a `flow-cross-subprocess` warning — BPMN cannot express them.
4. Boot imported the persisted XML and the RichGraph concurrently, which left diagram-js without a root (`root-0`) and blanked the page. The canvas now imports nothing when a graph exists; `useChatLogic` owns the first render. A failed import also resets to an empty canvas instead of leaving a half-built model.
5. Incremental apply is limited to `update-element` ops. Shape creation/removal through `modeling` corrupted the modeler in the live run, so those still take the import path.

Verified: 11/11 selfchecks, clean build, lint unchanged (7 pre-existing errors, 1 warning), and live DeepSeek E2E showing 2 participants, a subprocess with nested children, a timer boundary event, an event-based gateway and a data object, with no import warning banner. A rename edit updated the stored graph without re-importing the diagram.

Screenshots: `/tmp/bpmn-review/multipool-*.webp` (multi-pool) and the R5 run above.
