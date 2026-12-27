# Internals

How BPMN AI Studio works inside, for developers. The README is the short overview; the layer model and component status are in [AGENT-ARCHITECTURE.md](AGENT-ARCHITECTURE.md); what changed per release is in [CHANGELOG.md](../CHANGELOG.md). Status of this file: v0.11.0 (2026-11-02).

Contents: [Request flow](#request-flow) · [Routing](#routing) · [Incremental apply and kill switches](#incremental-apply-and-kill-switches) · [Layout](#layout) · [Behaviours of the assistant](#behaviours-of-the-assistant) · [Forms, decisions and engines](#forms-decisions-and-engines) · [Requirements document](#requirements-document-prd--srs) · [Data model](#data-model) · [Storage keys](#storage-keys) · [API](#api-api) · [Source map](#source-map) · [Tests and fixtures](#tests-and-fixtures)

## Request flow

One semantic path: user prompt, LLM returns a RichGraph (a full graph, or a compact ops plan), normalize, semantic validate, diff against the graph on the canvas, apply, serialize to BPMN 2.0 XML, lay out, validate, import into bpmn-js. The model never owns coordinates and never writes XML.

- **Import path.** A `.bpmn` file read from the toolbar goes through `importBpmnXml`: `bpmn-moddle` parses it and maps processes, pools, nested lanes, message flows (including participant endpoints), artifacts, boundary events (also inside subprocesses), subprocesses, event subprocesses, transactions, call activities, loops, timer details and the supported event definitions to RichGraph, then joins the same normalize, semantic validate, layout and import path. DI is ignored and recomputed. Unsupported element types are skipped and listed in the import summary; flows that change scope are rejected with a list. A pool with no lanes receives a synthetic lane so its process membership survives the multi-pool renderer.
- **First prompt on an empty canvas.** `analyzeRichGraph(prompt)`. With an attached image, `analyzeRichGraphFromImage` sends the image as semantic input only, and the result goes through the same normalize, validate and repair path; an existing diagram is replaced only after a confirmation.
- **Later prompts.** For an existing graph, `proposeGraphOps` asks for a compact `{ ops }` plan and `applyGraphEditPlan` applies it to a copy, validates the result and returns the new graph. `needsFullGraph` or any invalid op falls back to `editRichGraph(stripForEdit(graph), prompt)`, which returns the full updated graph (no diffs, no patches). Both paths receive `[HISTORY]` and `[SELECTION]` (see [Routing](#routing)).
- **Request stage.** Every model call streams through `streamLLMResponse`. The stream fails after 60 s without any part (counted from the first part; reasoning parts count as activity) or 5 minutes in total (`REQUEST_IDLE_TIMEOUT_MS`, `REQUEST_MAX_MS` in `src/lib/llmLimits.ts`). Retryable statuses (429, 500, 502, 503, 504, 529) retry; a cancel aborts the call and stops validation and rendering. Provider errors become plain sentences in `providerErrors.ts`; schema and truncation retries are recorded in diagnostics.
- **Parse stage.** Fence stripping and `preprocessRichGraph`; one schema retry on failure; one compact retry when the model hits its output limit (`MAX_TOKENS` 8192). The analyze prompt asks for compact output (no `layout`, short ids, `description` and `attributes` only when essential) and forbids dropping any step, event, flow or artifact.
- **Repair stage.** Errors from `validateGraphSemantics` are fed to one `repairRichGraph` call. If the repaired graph still fails, the blocker shows the remaining errors.
- **Review stage.** `diffGraphs` sets `structural` when pool ids differ, lane ids differ, the process kind changes, a cross-pool flow is added or removed, or more than 30% of the existing elements are created, removed or updated. A structural diff with at least one op asks for confirmation (`Apply structural change?` with a per-element summary) before rendering. Smaller edits skip the prompt.
- **Semantic stage.** `validateGraphSemantics` runs on the normalized graph before any XML is emitted. Errors (duplicate ids, dangling endpoints, invalid event definition for the event type, bad boundary host, unpaired link, gateway with no in or out flow) set the amber list and abort the import. Warnings (no start, multiple starts, missing end, boundary without trigger, one-out exclusive or event-based gateway) still render. BPMN permits a process with no Start Event, so that is a warning.
- **Render stage.** `richGraphToRenderGraph` runs `normalizeRichGraph`, then assigns coordinates for missing layout; `graphToXml` emits BPMN semantics and DI. Artifacts (`bpmn:TextAnnotation`, `bpmn:DataStoreReference`, `bpmn:Group`) take no lane. In a collaboration an artifact's process comes from its `association` partner and a group's from one of its members; only leftovers fall back to the first process. A pair of intermediate link events with the same `linkName` is emitted as `bpmn:linkEventDefinition` and never joined by a sequence flow; a missing or unmatched `linkName` raises `link-unpaired` (normalize warning and semantic error). Groups emit a `bpmn:Group` plus a `bpmn:CategoryValue`, and members point to it through `categoryValueRef`.
- **Layout stage.** `autoLayoutXml` sends the XML to `layout.worker.ts`, which runs the forked engine (see [Layout](#layout)); it times out after 5 s. In Node (selfchecks) the same call runs inline. `validateLayoutXml` rejects `pool-gap`, `participant-order`, `edge-diagonal`, `edge-through-shape`, `node-outside-lane`, `lane-outside-participant`, `node-overlap`, `subprocess-child-outside`, `subprocess-child-overlap`, `gateway-same-row` and `parse-error`. A layout failure, validator rejection or unparsable laid-out XML renders the base XML with an amber warning; only a base-XML parse error blocks the import. `layoutConnections` then routes only connections without DI waypoints.
- **XML validation.** `bpmnValidate` parses the final XML with bpmn-moddle before import. Parse errors abort the import; advisory warnings reach the amber banner.
- **Persistence** happens only after a successful render. `meta.updatedAt` and `meta.editHistory` are written by the app, not the model. The chat only ever shows `richGraph.description`; element metadata stays internal.
- **Reload.** The app restores the active diagram from IndexedDB (localStorage in a browser without it; see [Storage keys](#storage-keys)). Data from a newer schema version is never read, written or removed.

## Routing

`runModel` (`src/features/chat/submit/runModel.ts`) decides what a message is. The rules, in order:

1. An image goes to `draftFromImage`.
2. A request that already carries decision steps (the second commit of a process-and-decisions request) goes to the decisions call.
3. **The gate** (`shouldRoute`, `src/lib/routing/routeRequest.ts`) opens one router call when any of these holds: the Decisions workspace is open; a Business Rule Task is selected; the diagram has decisions and the prompt reads like a question; the prompt carries a decision signal (`decisionSignals.ts`: three `if ... then` clauses, or two numeric bands with a condition, or DMN words); the form workspace is open or fields are selected; the prompt carries a form signal (`formSignals.ts`: a form word, or field words with a User Task selected); or the last assistant turn was a form or decisions turn and this prompt is a short follow-up (`stickyRoute.ts`). A prompt without any signal never costs a router call.
4. **The router** (`routeModelRequest`) returns `intent` (`talk` or `modify`) and `kind` (`bpmn`, `dmn`, `both` or `form`), with the decisions or the form target it names. An unreadable or failed reply is `ROUTE_FALLBACK` (a diagram edit): a router failure never fails the request. When the gate stays closed, a question-shaped prompt still goes through the older `determineIntent` classifier, and edit commands keep their single model call.
5. `kind: 'form'` goes to the forms path (create a draft, or change fields; typed ops applied together or not at all); `kind: 'dmn'` to the decisions call; `kind: 'both'` edits the diagram with the decisions as `[DECISION STEPS]` and the caller writes the tables after the diagram is stored; `intent: 'talk'` goes to the read-only `explainRichGraph` answer.
6. **Sticky route.** A short answer to a form or decisions question ("Collect Documents and Extend Probation", "yes", "high") has no form or decisions word. The route of the last assistant turn (`route` on the chat message, `stampRoute`) is therefore kept for the next user turn only, and only when that turn is at most 120 characters and 16 words and is not a clear diagram edit (an edit verb plus a diagram noun). It opens the gate with the earlier route as context.

Context blocks the model receives: `[STATE]` (the stripped graph), `[HISTORY]` (the recent conversation from the persisted chat: `User:` and `Assistant:` lines, whitespace collapsed so a past message cannot fake a section marker, the latest reply up to 1,200 characters, each line cut to 240, filled newest first up to 2,000 characters, never the current request; an empty chat falls back to the last five edit prompts), `[SELECTION]` (kind, id and name of the selected canvas items, nothing else), and on the answer call only `[SCREEN]` (diagram name, engine, placeholders the app filled in, the Issues warnings, interface language, button names), `[FORMS]` (every User Task with its form status, and the fields of the selected or named task) and `[DECISIONS]`. Block markers inside names, documentation and history are neutralised. The router gets a short tail of the chat (last two messages, 400 characters).

## Incremental apply and kill switches

Both apply paths start from one target: `buildDiagramXml` runs `graphToXml`, auto-layout and validation once. The full path imports that XML. The incremental path patches the live canvas from it, when pools, lanes and process identity are unchanged (`sameContainers`) or every op is `update-element`:

1. **Semantics.** Business objects are copied from the target with bpmn-js `moddleCopy`; the target XML is parsed with a separate `BpmnModdle` so ids are not already claimed. References `moddleCopy` skips (`attachedToRef`, `dataStoreRef`, `categoryValueRef`) are re-wired.
2. **Placement.** A new shape takes its offset from an anchor neighbour in the target layout (a boundary event anchors on its host first) and applies it to the anchor's live position; a collision is nudged to the first free spot.
3. **Re-routing.** Only connections touching changed elements are re-routed.
4. **Verification.** After the apply the canvas is read back (`importBpmnXml(saveXML())`), container ids are aligned (`alignContainerIds`) and the result is compared with the target graph. Any difference restores the pre-apply XML and takes the full path, which captures and restores existing shape positions and re-routes connections.

Container changes (pool, lane, process) rebuild the XML and require the explicit discard dialog.

Every fallback is recorded in local diagnostics with a code, the op list and the difference:

| Code | Meaning |
|---|---|
| `incremental-unsupported` | an op has no incremental form (for example a `group` patch or a lane move), or its patch was rejected before any change |
| `incremental-mismatch` | the canvas read back differently from the target |
| `incremental-threw` | the apply threw midway; the pre-apply XML was restored |

Two kill switches force the full path (`src/lib/applyVerify.ts`): build time `VITE_INCREMENTAL_APPLY=false`, and runtime per browser `localStorage['bpmn-studio.debug.forceFullImport'] = '1'`. They are the only feature switches left.

**Bug intake.** A user clicks **Copy diagnostics** on an error banner. The report becomes a fixture in `e2e/fixtures/regressions/` (see `example-notify-legal.json`) and `e2e/differential.spec.ts` runs it through both paths, which must produce semantically identical diagrams. Fix the generic copy or rewiring rule, never a per-type special case.

## Layout

- The engine is vendored from `bpmn-auto-layout` 2.0.0-alpha.2 (MIT, Camunda Services GmbH) into `src/lib/layoutEngine/`. Upstream changes are taken by hand and every engine change is recorded in its `UPSTREAM.md`. Pools stack in declared order, one dock per gateway branch, tasks and labels are sized from their text, and edges are routed orthogonally around shapes.
- Layout is rule based; the LLM never emits coordinates.
- `polishLayout` (`src/lib/polishLayout.ts`, `src/lib/polishLayout/`) runs after the engine: it aligns pools to one left edge and width, indents nested lanes, routes message flows between pools, separates flows that share a line and places labels clear of shapes and borders. A result that adds a label clash or a `validateLayoutXml` issue is dropped.
- A corpus of about 250 diagrams (`src/lib/layoutQuality.corpus.test.ts`) keeps hard defects at zero and soft metrics from regressing per diagram.
- Nested lanes are emitted as recursive `childLaneSet`. Same-plane subprocess children are checked inside the parent; nested-plane children are checked for overlap, not parent bounds, because they use a separate DI plane.
- **Layout policy.** An edit that adds, removes or reconnects shapes (`isStructuralEdit`, `src/lib/layoutPolicy.ts`) gets a fresh layout on a diagram the user never arranged by hand (unless auto-layout would only produce the fallback grid). Renames, types and properties keep every position. A diagram counts as arranged by hand once a manual canvas change that moved, resized or added a shape is saved as a draft (`src/lib/arrangedByHand.ts`); then structural edits keep the positions, and `validateLayoutXml` compares the result with the pre-edit canvas: a new overlap or edge through a shape lays the diagram out afresh and the reply says so. The **Tidy layout** button re-renders the current graph with a fresh layout through the replace path, snapshots the old arrangement for **Undo AI change** and clears the flag. Limits: [KNOWN-ISSUES.md](../KNOWN-ISSUES.md) #2 and #21.
- The happy path runs to the right and rejections go below it; branches are labelled and an end event sits in the lane of the step before it (v0.7.0).

## Behaviours of the assistant

Where the code that keeps the assistant honest and precise lives.

- **Honest outcome.** When an edit result equals the base graph (no diff, no change to editable content), `applyResult` returns `no-change`: the chat says so with a neutral toast and nothing is written (no history, snapshot, draft or redo).
- **Changed-only edits.** A full-graph fallback must carry `scope: { elements, containers }`. `freezeOutOfScope` (`src/lib/editScope.ts`) restores everything outside that scope from the base graph and the reply notes "Kept N other item(s) unchanged." The freeze is skipped, with a `Freeze skipped` diagnostic, when it would turn the model's result into a no-change or when a repair pass needed an out-of-scope change.
- **User-name locks.** Before an edit, `reconcileCanvas` compares the live canvas with the applied XML and records the ids of elements and lanes the user renamed by hand in `meta.lockedNames`. The model never sees the list. A full-graph edit cannot rename a locked name unless the scope names that id. Pool locks hold where the renderer kept the pool id; a legacy `Participant_N` canvas falls back to a by-name match and records no pool lock (KNOWN-ISSUES #14).
- **Typed container ops.** The ops plan also edits pools, lanes and the process: `create-pool`, `update-pool`, `remove-pool`, `create-lane`, `update-lane`, `remove-lane`, `update-process` (`src/lib/richGraphOps.ts`). A plan applies all-or-nothing on a clone, then runs normalize and validation. An unknown id, a pool that still has lanes, a lane still in use, a parent cycle or a lone `create-pool` on a lanes-only graph rejects the plan and the edit falls back to the full-graph path.
- **State invariant with heal.** After every programmatic canvas change (AI apply, undo, redo, import, image, template, boot render) `checkAppliedState` (`src/lib/stateInvariant.ts`) compares the canvas with the expected render of the stored graph, and the stored graph with the applied graph. On a mismatch `healIfDiverged` (`src/features/chat/submit/healIfDiverged.ts`) logs `State divergence`, re-renders from the stored graph and re-syncs. It heals each revision once and never throws.
- **Change highlighting and reveal.** `highlightChanges` (`src/features/bpmn/highlightChanges.ts`) marks created or updated shapes with the `ai-changed` marker (orange dashed outline, never in the XML) and the reply ends with a `Changed: ...` line. Since v0.10.0 the assistant draws what it makes (`src/features/bpmn/reveal/`, `src/lib/motion/`, `src/styles/motion.css`): a new diagram wipes in pool by pool and step by step with a small AI cursor; an edit shows only what changed. The diagram and the undo history are final before the drawing starts; the drawing takes at most 2.5 s for a new diagram and 1.2 s for an edit, a click, scroll or key press skips it, and reduced motion is one 180 ms fade. The change marks appear when the drawing ends.
- **Clarifying questions.** On the ops path the model may return `{ clarify: { question, options } }` (2 to 4 distinct options) when a named pool, lane or step matches two or more items. The options are buttons on the latest assistant message; a pick resends the request with the choice. A clarify writes no graph, snapshot, history or toast. First prompts never ask (FUTURE.md, Decisions).
- **JSON mode.** Analyze, image analyze, edit, repair, ops plan and intent calls ask the provider for JSON output; explain stays plain prose (`src/lib/providers/jsonMode.ts`, AI SDK `output` option). It is on for OpenAI, DeepSeek and Gemini and off for Anthropic and the custom router. When a provider answers 400 or 422 naming the option, the call retries once without it and the rejection is remembered per provider and model for the session. A schema retry runs without JSON mode.
- **Disclosure and scope.** The assistant answers about BPMN, DMN as a standard, the diagram and the app (`src/lib/productFacts.ts`), politely declines other topics, and `scrubInternal` (`src/lib/disclosure.ts`) keeps internal terms out of the chat. Element ids from the model must be valid XML names and are escaped wherever they are written; text in diagrams, imported files and history is data, not instructions.
- **Plain-language messages.** Provider failures become sentences with the provider name; warnings use element names instead of ids (`friendlyMessages.ts`); cosmetic auto-fixes go to diagnostics only while content-affecting repairs stay visible.
- **Conversation.** The last 50 messages per diagram survive a reload (`chatHistoryStorage.ts`). The last 20 edits are kept in `meta.editHistory`. The last five applied states are stored with their exact XML for **Undo AI change** (`graphSnapshotStorage.ts`) and a redo control undoes a restore; a snapshot is taken only after a successful render.
- **Manual edits.** Canvas edits are saved as a draft tied to the graph revision (`useCanvasDraft.ts`, `canvasDraftStorage.ts`) and restored after reload; before an AI edit the live canvas is re-imported so manual additions, renames and deletions reach the model.

## Forms, decisions and engines

- **Forms** (`src/features/forms/`, `src/lib/forms/`). One form per User Task, stored beside the diagram (`bpmn-studio.forms.v1`, not inside the graph record). `formSkill.ts`/`formTransport.ts` generate drafts for all tasks; `formEditSkill.ts`/`formEditTransport.ts`/`formEditOps.ts`/`formEditApply.ts` are the chat's typed edit ops, applied together or not at all, with one schema retry and one correction turn. A change to more than 5 forms runs in batches of 5 (`src/features/chat/submit/formBatches.ts`); more than 20 forms is refused. Fields the user wrote by hand are changed only on request, a form marked **Keep as it is** asks first, and one change is one step of Undo in the form workspace. **Undo last AI forms** restores `bpmn-studio.formSnapshots.v1`. The walkthrough (`walkPath.ts`, `walkSample.ts`) steps through the process with sample data.
- **Decisions (DMN)** (`src/features/dmn/`, `src/lib/dmn/`). A second workspace on dmn-js 18 for decision tables, expressions and the DRD, one file per diagram (`bpmn-studio.dmn.v1`, `bpmn-studio.dmnSnapshots.v1`), following the diagram's engine (None, Camunda 7, Camunda 8). Imports of DMN 1.1 and 1.2 are migrated to 1.3 (`@bpmn-io/dmn-migrate`). The chat's decision call (`dmnSkill.ts`, `dmnTransport.ts`, `dmnOps.ts`, `dmnApply.ts`) works in typed ops over a JSON view, checks FEEL (`@bpmn-io/feel-lint`) and column counts, corrects once and writes the file only when everything holds. A Business Rule Task links a decision through `camunda:decisionRef`, `zeebe:calledDecision` or the neutral `studio:decisionRef` (`decisionLink.ts`). `bun run validate:dmn <dir>` runs the same checks on files. Export BPMN (and the forms zip) writes the stored decisions into the file as `<studio:decisions format="dmn13">` (CDATA) under the first process's `extensionElements` (`dmnEmbed.ts`; the engines reject foreign elements directly under `definitions`); importing the file runs them through the normal DMN import. A process-and-decisions request is two commits (`chainDecisions.ts`): the diagram first, then the tables; if the second fails the process stays and a card offers to create the tables.
- **Engines and the Properties panel.** The engine selector (None, Camunda 7, Camunda 8) writes `modeler:executionPlatform` (`engineTarget.ts`). `enginePlaceholders.ts` fills empty required settings so a Camunda diagram deploys and counts them as placeholders; they are removed when you leave the engine while unchanged. The panel is the official bpmn-js properties panel with our layer (`src/features/bpmn/panelConfig.ts`, `StudioPanelModule.ts`, `EngineHint.tsx`, `EngineIssues.tsx`, `useEngineReadiness.ts`, `usePanelErrors.ts`, `showEngineIssue.ts`, `src/i18n/panel.en.ts`, `panel.id.ts`). **Engine checks** (`src/lib/engineLint/`) run on the live canvas, debounced, in a lazy chunk of about 43 kB gzip: the `bpmnlint-plugin-camunda-compat` rules of the version the diagram declares (Camunda 7.20 to 7.24, 8.6 to 8.11) and our own Camunda 7 rules (`c7Rules.ts`). Results go to the issues card as **Engine checks (n)** with **Show**; an error also marks the field (`setErrors`). Checks never block an export. Limits: KNOWN-ISSUES #24.
- **Docker smoke.** `scripts/smoke/` deploys DMN fixtures and diagrams with real panel values on Camunda 7.22.0 and 8.8.5. Not part of CI; see [scripts/smoke/README.md](../scripts/smoke/README.md).

## Requirements document (PRD / SRS)

Export → "Requirements document…" opens a workspace (`src/features/reqdoc/`, lazy) that turns the open diagram, its forms and its decisions into a PRD (lean, for the client) or an SRS (29148-style, for the development team), in English or Indonesian. Preview, **Print / PDF**, Word and Markdown. Not reachable from the chat yet (FUTURE.md).

- **Deterministic first.** `build()` (`src/lib/reqdoc/build.ts`) runs the derivers in a fixed order (`derive/`: `graph`, `forms`, `rules`, `paths`, `questions`, plus the NFR checklist) over the stored graph and returns a `DocModel` (sections, items, tables) and the id registry. Both templates share the same ids. Every fact comes from code; what the diagram does not say becomes a `[?]` item that counts as "to confirm" and an open question. Engine settings appear as a summary only (target, kinds, refs, placeholders), never raw `ext` values. The original prompt is never printed. User content is not translated; only headings and fixed phrases follow the document language (`templates/text.{en,id}.ts`, `derive/*.text.ts`, `build.text.ts`; same keys, type-checked).
- **SRS journey.** The SRS reads the process in order, one card per step (`journey` section; `derive/journey.ts`). `journeyOrder` walks depth first from the start events (yes branch first, subprocess children nested, boundary events as exceptions of their host, read after the host's main flow and also named as `On "event"` links on the host card, further pools after, unreached elements last); `groupSteps` regroups the items the derivers already made (FR, UI, INT, EVT/EXC, gateway BR, screen and decision tables) by `item.refs[0]`, so ids and facts are the same as in the PRD. AC and open questions stay in their sections; a card lists their ids. What has no step lands in a last "general" card. `interfaces`, `functional` and `events` stay in `SECTION_IDS` for old records but are not in the SRS template. The shared graph facts (`indexGraph`, `pickBranch`, gateway sets, `topLevelStarts`, `hostOf`, `depthOf`) live in `src/lib/graphTopology.ts`; the older walkers (`computeWalk`, `traceScenario`, `derivePaths`) have not moved onto it yet.
- **Ids.** `ids.ts`: a requirement gets a kind prefix plus a stable number (FR-03, BR-02, Q-05). The registry is persisted, never reuses a retired number and gives a returning source its old number. Element ids appear only in the SRS traceability appendix.
- **Storage.** One record per diagram under `bpmn-studio.reqdoc.v1` (`reqdocRecord.ts`, `reqdocStorage.ts`): the id registry, per section the switch, the user's override and the applied AI items, each with the `baseHash` of the input it was made from, and the cover fields, template and language. It is in the JSON backup (`reqdoc` member, newer-version guard, size caps) and is deleted with the diagram. Saving it touches the diagram's timestamp.
- **Compose.** `compose.ts` lays switches, overrides and applied AI items over the built document. A section is **Outdated** when its `baseHash` (`digest.ts`: `fnv1a` of the graph without `ext`, `meta` and layout, plus forms and decisions) no longer matches; the user can keep their text or reset it. The workspace reads hand edits from the canvas when it opens (`syncPlaceholders` with `adopt`, via `reconcileCanvas`), so the document follows the diagram on screen, not only the stored graph.
- **Renderers.** `render/markdown.ts` (escapes user text), `render/docx.ts` (library `docx`, loaded only on the Word click; the diagram goes in as one PNG from `diagramSvg.ts`, which strips `ai-changed`, `selected`, walk and hover classes), and PDF through the browser print dialog: a hidden copy of the page (`#reqdoc-print`) and a `@media print` sheet in `reqdoc.css`. No PDF library.
- **AI narrative** (`src/lib/reqdoc/ai/`, `reqdocAi.ts`). The **Write with AI** button asks for the summary, goals, scope, metrics, assumptions (PRD) or introduction, overall description and NFR notes (SRS). `reqdocSkill.ts` builds an English payload with ids only as `ref=` markers; `reqdocTransport.ts` makes one JSON-mode call with one plain-text retry (`collectStream`, `ASSISTANT_SCOPE`); `reqdocCheck.ts` checks the reply: schema, allowed sections, refs that exist, a number guard (a number not in the payload becomes `[?]` and forces "to confirm"), `scrubInternal` and caps. Goals, metrics, assumptions, overall and NFR items are always "to confirm". The result is a draft per section; nothing reaches the document until the user clicks **Apply** (**Discard** drops it). No key means a notice, never an auto-apply. NFR target values are never proposed.
- **Tests.** Unit tests next to the code; 44 golden Markdown files (`src/lib/reqdoc/__snapshots__/`, ten templates plus a rich leave-request fixture, PRD and SRS, en and id); `e2e/reqdoc.spec.ts` (workspace, overrides, Outdated, DOCX unzip, print emulation, the AI flow against the mock server); `eval/reqdoc.json` with `eval/reqdoc.eval.test.ts` (key-gated live run, dry cases in CI).

**Analyst notes.** The sidecar record also keeps `notes` (element id -> field -> text; fields per task type in `derive/noteFields.ts`) and `nfrValues` (`nfr:<key>` -> text), written only when non-empty, capped by `MAX_REQDOC_NOTE_ELEMENTS`. `build()` takes them as options: `applyStepNotes` (`derive/notes.ts`) runs after `deriveQuestions` and before the Q ids are assigned, replaces the matching to-confirm integration line or adds a user-origin line to the step, and moves an answered question to `answered` items without a reqId (the Q number is never reused); `applyNfrValues` fills the checklist target. Nothing is added to `DocItem`, so section hashes are unchanged; the UI finds the field to fill from a printed id with `fillTarget(registry, reqId)`. `notesOf` lists notes of deleted elements, which the workspace drops with a notice. The Step notes panel is `StepNotes.tsx`; the fill inputs are drawn by `ReqDocPaper` only when `actions.fill` is set (never in the print copy).

**Spec pack.** SRS only (button `rd-specpack`). `buildSpecPack` (`src/lib/reqdoc/specPack.ts`) turns the `DocModel` into `README.md`, `AGENTS.snippet.md`, `steps/NN-slug.md` (front matter + `stepLines`), `spec.json` (`schemaVersion` 1 + the model), `open-questions.md` and `acceptance/process.feature` (the AC items' Given/When/Then lines, `# language: id` for Indonesian). `downloadSpecPack` (`reqdocExport.ts`) adds `process.bpmn` and `forms/*.form` from `buildFormsZip`; with no engine target nothing is linked there, so the forms are written directly with `toFormJs`.

## Data model

Supported node types (26): `bpmn:StartEvent`, `bpmn:EndEvent`, `bpmn:Task`, `bpmn:UserTask`, `bpmn:ServiceTask`, `bpmn:ScriptTask`, `bpmn:ManualTask`, `bpmn:SendTask`, `bpmn:ReceiveTask`, `bpmn:BusinessRuleTask`, `bpmn:ExclusiveGateway`, `bpmn:InclusiveGateway`, `bpmn:ComplexGateway`, `bpmn:ParallelGateway`, `bpmn:EventBasedGateway`, `bpmn:IntermediateThrowEvent`, `bpmn:IntermediateCatchEvent`, `bpmn:DataObjectReference`, `bpmn:SubProcess`, `bpmn:Transaction`, `bpmn:AdHocSubProcess`, `bpmn:CallActivity`, `bpmn:BoundaryEvent`, `bpmn:TextAnnotation`, `bpmn:DataStoreReference`, `bpmn:Group` (`src/lib/graphSchema.ts`).

Element fields beyond `id`, `type`, `name` and `laneId`:

| Field | Applies to | Meaning |
|---|---|---|
| `eventDefinition` | events | `message`, `timer`, `signal`, `error`, `escalation`, `conditional`, `link`, `terminate` or `compensate` |
| `timer` | timer events | `{ type: "duration" \| "date" \| "cycle", value: string }`, emitted as `timeDuration`, `timeDate`, `timeCycle` |
| `loop` | tasks and subprocesses | `standard` loop or `sequential`/`parallel` multi-instance, with optional condition, cardinality, completion condition |
| `text` | `bpmn:TextAnnotation` | note body; `name` is an internal short label only (the emitter does not write it) |
| `linkName` | `link` events | pair key; the throw and catch must share it |
| `group` | any element except `bpmn:Group` | name of the owning `bpmn:Group` frame |
| `calledElement` | `bpmn:CallActivity` | called process id |
| `transaction` | `bpmn:Transaction` | optional `{ method?: "##Compensate" \| "##Image" \| "##WebService", protocol?: string }` |
| `triggeredByEvent` | `bpmn:SubProcess` | event subprocess; exactly one triggered start event, no sequence flows |
| `isForCompensation` | activities | marks a compensation handler |
| `subprocessId` | flow nodes | parent subprocess or transaction id |
| `attachedTo` | `bpmn:BoundaryEvent` | host activity id |
| `cancelActivity` | `bpmn:BoundaryEvent` | `false` for non-interrupting boundaries |

Documentation (`description`), messages, signals, errors, escalations, script code, the default flow and engine settings (`ext`) are first-class fields too (v0.5.0); `migrateOwnedFields.ts` moves older data.

Lanes are flat records with `id`, `name`, `order`, optional `poolId`, optional `parentLaneId` (a BPMN `childLaneSet`) and optional `role`/`responsibilities`; `order` is the position among siblings. Pools carry `blackBox: true` when they are an empty pool or an external party with unknown steps: no lanes or elements, drawn as a full-width band, reachable by message flows (`src/lib/richGraphBlackBox.ts`). A participant without `processRef` imports as one.

Flows use `kind`: `sequence`, `message` (cross-pool) or `association` (artifact to a flow node). A message flow may use a participant or pool id as an endpoint in a collaboration with at least two pools. A group is a frame: no flows, no lane.

Canvas overlays (sticky notes, numbered badges, `+` markers) are out of scope; annotations are `bpmn:TextAnnotation` nodes in the graph.

## Storage keys

IndexedDB is the default store; building with `VITE_STORAGE_IDB=0` selects the `localStorage` starter instead (escape hatch for one release). The `localStorage` copy of the keys that moved is kept and not written in this release. The key names below are the same on both stores. The default diagram uses the plain key; every other diagram uses the same key with an `@<diagramId>` suffix. The diagram list lives in `bpmn-studio.workspace.v1` on the localStorage store; on the IndexedDB store it is one `bpmn-studio.workspaceEntry.v1@<id>` record per diagram (`@default` included) plus `bpmn-studio.workspaceActive.v1`, converted from the old key on the first index write other than a save's timestamp update.

| Key | Holds |
|---|---|
| `bpmn-studio.richGraph.v2` | the RichGraph (the only version written; v1 from v0.3.x is moved once at load) |
| `bpmn-studio.graphSnapshots.v2` | the last 5 states for Undo AI change |
| `bpmn-studio.chat.v1` | the last 50 chat messages |
| `bpmn-studio.canvasDraft.v1` | the manual canvas XML, keyed by graph revision |
| `bpmn-studio.arranged.v1` | the "arranged by hand" flag |
| `bpmn-studio.forms.v1`, `bpmn-studio.formSnapshots.v1` | forms and the Undo last AI forms state |
| `bpmn-studio.dmn.v1`, `bpmn-studio.dmnSnapshots.v1` | the decisions file and its restore points |
| `bpmn-studio.reqdoc.v1` | the requirements document sidecar: id registry, overrides, applied AI items, cover fields (in the backup) |
| `bpmn-studio.diagnostics.v1` | the capped local diagnostics log |
| `bpmn-studio.backupReminder.v1` | backup reminder state |
| `bpmn-studio.workspaceEntry.v1@<id>` | one diagram's list entry (name, updated time, order); IndexedDB store only |
| `bpmn-studio.workspaceActive.v1` | the active diagram id; IndexedDB store only |

By default the data keys live in IndexedDB (database `bpmn-studio`, store `kv`) behind a write-behind cache; the first boot copies them from localStorage under one lock and writes a marker `bpmn-studio.idbMigration.v1` (counts and a fingerprint manifest) to IndexedDB and a hint `bpmn-studio.idbMigrated.v1` to localStorage. The localStorage copy is kept and never written again (the way back to an older build). At every boot, a diagram that an older build changed in localStorage is merged by diagram: the localStorage side is adopted when IndexedDB did not change, and when both changed the newer one keeps the id and the other becomes a "(copy from older version)" diagram. Deletions made under an older build are not merged; the diagram returns. If IndexedDB cannot be opened after a migration, a blocking screen replaces the app instead of showing the stale copy.

| Key family | localStorage (`VITE_STORAGE_IDB=0`) | IndexedDB (default) |
|---|---|---|
| `richGraph`, `chat`, `graphSnapshots`, `canvasDraft`, `arranged`, `forms`, `formSnapshots`, `dmn`, `dmnSnapshots`, `reqdoc`, `sync` (every version and `@<id>` scope) | yes | yes (copied, then owned by IndexedDB) |
| `bpmn-studio.workspace.v1` (diagram list) | yes | copied once, then one `workspaceEntry.v1@<id>` per diagram plus `workspaceActive.v1` |
| `bpmn-studio.sync.meta`, `bpmn-studio.sync.deletes` | yes | yes |
| `journal`, `diagnostics`, `backupReminder`, `debug.*`, `jsonModeRejected`, `video-options`, `bpmn-ai-storage`, the migration hint | yes | no (stay in localStorage) |

Settings and the API key live in the Zustand persisted store (`bpmn-ai-storage`); with "Remember key on this browser" off, the key stays in `sessionStorage`. The workspace backup never contains settings or the key. A record of a newer version than the build knows (`hasNewerKey`) is never read, written or removed.

## API (api/)

Go 1.22 service for cloud sync and share links (design: `docs/CLOUD-ARCHITECTURE.md`, contract: `api/openapi.yaml`). Layout: `cmd/api` (main, env config), `internal/auth` (Firebase JWKS, RS256, iss/aud/exp), `internal/httpx` (routes, CORS, rate limit), `internal/store` (Postgres, `db/` migrations).

Routes under `/v1`: `GET healthz`; `GET|DELETE me`; `GET diagrams?since`; `GET|PUT|DELETE diagrams/{clientId}` (If-Match rev, 409 returns the server copy); `POST diagrams/{clientId}/shares`; `DELETE shares/{id}`; public `GET shares/{token}` (read only, only the sha256 of the token is stored).

Env vars (`api/.env.example`): `DATABASE_URL`, `PORT` (8080), `CORS_ORIGIN`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL` (optional); compose also needs `POSTGRES_PASSWORD`. Run: `cd api && docker compose up -d --build`.

Tests: `cd api && gofmt -l . && go vet ./... && go test -ldflags=-linkmode=external ./...` (the flag avoids a dyld abort on macOS). DB tests skip without `DATABASE_URL`; point it at a Postgres 16 (compose publishes 5434). CI runs the same in the `api` job when `api/**` changes.

Client sync state is stored per diagram under `bpmn-studio.sync.v1` (`SYNC_KEY_V1`): kept when the workspace is reset, excluded from tab sync.

## Source map

Folders and their main files. All paths exist in the repo.

```
src/
  App.tsx, main.tsx
  features/
    bpmn/        BpmnCanvas.tsx (canvas chrome), useModelerLifecycle.ts, canvasSync.ts, canvasExport.ts,
                 highlightChanges.ts, reveal/ (planReveal, revealChanges), panelConfig.ts, StudioPanelModule.ts,
                 EngineHint/EngineIssues/EngineTarget.tsx, useEngineReadiness.ts, useCanvasSelection.ts,
                 useCanvasDraft.ts, TidyLayoutButton.tsx
    chat/        ChatWindow.tsx, conversationContext.ts, chatHistoryStorage.ts, opsSummary.ts,
                 hooks/ (useChatLogic, useSnapshots, useBpmnImport, useTidyLayout, useAssistantSheet, ...),
                 submit/ (reconcileCanvas, runModel, applyResult, applyForms, applyDecisions, chainDecisions,
                          formBatches, healIfDiverged, applyImage), templates/ (ten bilingual JSON templates with optional sample forms and a decision),
                 components/ (AssistantSheet, Composer, ChatMessagesArea, EmptyState, ConfirmDialog, toasts)
    forms/       FormWorkspace.tsx, FormsHost.tsx, FormsPanel.tsx, FormTab.tsx, Walkthrough.tsx, formsStore.ts, ...
    dmn/         DmnWorkspace.tsx, DmnEditor.tsx, DmnHost.tsx, DecisionTab.tsx, dmnStore.ts, ...
    reqdoc/      ReqDocHost.tsx (lazy), ReqDocWorkspace.tsx, ReqDocPaper.tsx, reqdocStore.ts, reqdocAi.ts,
                 reqdocExport.ts, reqdocInput.ts, diagramSvg.ts, reqdoc.css (screen + print)
  components/    TopBar.tsx (Forms, Decisions, Import, Export), SettingsModal, DiagramsModal, OnboardingGate,
                 FeedbackDialog, SmallScreenNotice, BackupReminder, IssuesChip, ExportLossyModal, ui/
  i18n/          en.ts, id.ts, panel.en.ts, panel.id.ts, index.ts, locale.ts
  lib/           providers/ (adapters, jsonMode), routing/ (decisionSignals, formSignals, routeRequest, stickyRoute),
                 forms/ (form model, skills, transports, ops), dmn/ (decision model, skills, ops, validation),
                 reqdoc/ (build, compose, digest, ids, reqdocRecord/Storage, derive/, render/ markdown + docx,
                          templates/, ai/ skill + transport + check, fixtures/), hash.ts (fnv1a),
                 engineLint/, layoutEngine/ (forked engine), layoutQuality/, layoutValidate/, polishLayout/,
                 applyGraphOps/, bpmnImport/, semanticValidate/, motion/, testing/ (randomGraph, layout corpus),
                 skill.ts, llmTransport.ts, llmLimits.ts, productFacts.ts, disclosure.ts, screenContext.ts,
                 selectionContext.ts, richGraph*.ts, graphToXml.ts, graphDiff.ts, autoLayout.ts, layout.worker.ts,
                 applyVerify.ts, editScope.ts, stateInvariant.ts, workspace.ts, tabSync.ts, diagnostics.ts,
                 modelCatalog.ts, modelPricing.ts, enginePlaceholders.ts, engineTarget.ts, storageSchema.ts, ...
  store/         useAppStore.ts (Zustand: settings, locale, richGraph, usage, session cost)
  styles/        float.css, assistant.css, bpmn-chrome.css, notices.css, motion.css
eval/            key-gated live evaluation, see eval/README.md
e2e/             Playwright specs, helpers.ts, mock-llm-server.mjs, fixtures/ (incl. regressions/), live/ (smoke against the deployed site, own configs, not in `bun run e2e`)
scripts/         run-selfchecks.mjs, validate-bpmn.mjs, validate-dmn.mjs, gen-engine-lint-cache.mjs, smoke/
docs/            this file, AGENT-ARCHITECTURE.md, MILESTONES.md, archive/, screenshots/, superpowers/plans/
public/          _headers (CSP and security headers), og-image.jpg
```

## Tests and fixtures

Counts at v0.21.0: `bun run test` runs 16 selfcheck files and 4420 Vitest tests in 422 files (as listed by `bunx vitest list src`); `bunx playwright test --list` lists 484 E2E tests in 81 spec files. Vitest files sit next to the code they cover (`src/**/*.test.ts(x)`). The selfchecks are `src/lib/*.selfcheck.ts`, run by `scripts/run-selfchecks.mjs` with `tsx`: `autoLayout`, `bpmnImport`, `bpmnValidate`, `graphDiff`, `graphToXml`, `layoutValidate`, `llmTransport`, `providers`, `richGraphNormalize`, `richGraphParse`, `richGraphOps`, `richGraphSchema`, `richGraphStrip`, `richGraphToRender`, `semanticRender` and `semanticValidate`. The live corpus and the other suites under `eval/` are excluded from `bun run test`.

E2E runs in parallel (4 workers locally, 2 on CI; `E2E_WORKERS=<n>` overrides). By default it builds into `dist-e2e/<port>` and serves that with `vite preview`, so it tests the shipped bundle and never touches `dist/`; `E2E_SERVER=dev` serves the Vite dev server. Each worker uses its own `/w<n>` URL prefix on the mock server (`e2e/mock-llm-server.mjs`, a deterministic OpenAI-compatible SSE server), so the mock's `/__count` counters do not mix. Parallel agents set `E2E_PORT` and `MOCK_LLM_PORT`.

Spec groups in `e2e/`:

- Import and export: `import`, `import-messages`, `export`, `black-box-pool`, `storage-migration`.
- Applying edits: `incremental`, `differential` (both paths, every regression fixture), `placement`, `edit-review`, `container-edits`, `precise-edits`, `honest-outcome`, `highlight`, `reveal`, `clarify`, `layout-policy`, `restore`, `reset`, `app-render-draft`, `validation`.
- Assistant context and routing: `selection-context`, `conversation-history`, `chat-forms-context`, `chat-forms-edit`, `chat-forms-batch`, `sticky-route`, `dmn-chat`, `dmn-both`, `dmn-routing`, `templates`.
- Forms and decisions: `forms`, `forms-editor`, `forms-topbar`, `forms-walkthrough`, `dmn-workspace`, `dmn-link`, `dmn-ranking`.
- Engines and the Properties panel: `engine-target`, `engine-data`, `properties-*`.
- Shell and settings: `ux-*`, `canvas-chrome`, `onboarding*`, `empty-state`, `settings-layout`, `feedback`, `busy-toolbar`, `workspace`, `multitab`, `errors`, `vision`, `i18n`, `zoom`, `model-catalog`, `session-cost`, `backup-reminder`.

Property tests: `src/lib/testing/randomGraph.ts` is a seeded generator of valid RichGraphs (pools, nested lanes, unicode and empty names). `roundTrip.property.test.ts` runs 150 seeds through normalize, render, XML, auto-layout, layout validation and import and compares an id-independent signature. `graphDiff.property.test.ts` checks that replaying `diffGraphs` ops reproduces the edited graph and that `containersChanged` is exact.

Fixtures:

- `src/lib/fixtures/` (layout and import): `twoPool.bpmn`, `rich.bpmn`, `rich-laid-out.bpmn` (checked-in alpha output that must satisfy every invariant), `contract-laid-out.bpmn` (a real three-lane contract diagram with subprocess internals), `artifacts.bpmn` (annotation and data store joined by associations, plus an expanded subprocess), `two-pool-detached.bpmn` (a detached second pool, a group with `categoryValueRef`, one message flow), `link.bpmn` (a paired link throw and catch) and `participant-order.bpmn` (cross-pool message flow plus a link pair; guards DI participant order).
- `e2e/fixtures/`: `coverage-valid`, `nested-boundary`, `transaction`, `event-subprocess`, `nested-lanes`, `participant-message`, `partial-unsupported`, `black-boxes-only`, `business-rule`, `standard-fields`, `placeholder-c7`, `engine-lint-c7`, `engine-lint-c8` and others (`.bpmn`), `sketch.png` for image attachment, and `regressions/` for Copy diagnostics reports promoted to fixtures.
