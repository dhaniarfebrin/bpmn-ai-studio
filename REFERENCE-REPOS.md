# Reference Repo Analysis — Future Development

Research note, 2026-10-24. No runtime change is implied by this file.

Sources were cloned and read at:

- [`jtlicardo/bpmn-assistant`](https://github.com/jtlicardo/bpmn-assistant) — commit `9516adb`, MIT. Python 3.12 / FastAPI + Vue + bpmn-js + Express layout service.
- [`besley/Slickflow`](https://github.com/besley/Slickflow) — commit `646392d`, MIT. .NET 8 workflow engine + HTML5 designer + SQL-backed runtime.

Analysis method: source audit of the checked-out trees, plus one isolated DeepSeek Pro synthesis pass. The Pro recommendation to replace full-graph editing with edit ops was narrowed to a hybrid after checking the code: `bpmn-assistant` itself falls back to `replace_process` for pools, subprocesses and boundary handlers.

**Scope rule:** backend work is explicitly deferred. Items that need a backend are parked under [Corporate proposals](#corporate-proposals-parked) and must not be started without a separate decision.

## Verdict

`bpmn-assistant` is the closest donor. Its value is not the chat UI; it is the **validation grammar**, the **intent → plan → deterministic edit → validate** loop, the **lossless `.bpmn` import**, and its broad task/event coverage.

`Slickflow` is a runtime engine, not a design assistant. Do not integrate its codebase. Borrow only data-model concepts: versioned definitions, audit logs, org/role/tenant shape, and rules attached to gateway transitions. Its advertised MCP server is **not in HEAD** — only an MCP client tool exists.

Both repos are MIT. Copying code still requires preserving the copyright and license notice; prefer porting patterns into our stack over wholesale code reuse.

## Reusable without a backend

These fit the current client-side architecture: RichGraph stays authoritative, BPMN XML stays derived, layout stays in the worker, no new service.

| # | Feature / approach | Source | Priority | Existing gap |
|---|---|---|---|---|
| 1 | Strict BPMN semantic validation | `bpmn_assistant/services/validate_bpmn.py` | **Now** | #12, general correctness |
| 2 | Broader task and event coverage | `core/enums/bpmn_element_type.py`, prompts | **Now / next** | #12 |
| 3 | `.bpmn` import with losslessness checks | `services/bpmn_json_generator.py` | **Next** | #3 |
| 4 | Intent router (`modify` vs `talk`) + Q&A mode | `services/determine_intent.py`, `conversational_service.py` | **Next** | UX, agent behavior |
| 5 | Hybrid plan → edit ops → validate → retry | `services/process_editing/bpmn_editing_service.py`, `functions.py` | **Next** | #3, token cost, auditability |
| 6 | Test corpus and round-trip fixtures | `tests/` — 64 test functions across 10 test files | **Now** | #13 |
| 7 | Local staged change + diff preview | concept from A's edit proposals; no backend needed | **Next** | approval UX |
| 8 | Vision input for reference diagrams | `ChatInterface.vue`, `llm_facade.py` | **Later / opt-in** | #11 |

### 1. Strict semantic validation

`bpmn-assistant` validates far more than XML well-formedness:

- one start event per process / non-empty pool;
- per-event allowed definitions (timer/message/signal/error/escalation/conditional/link/terminate/compensate);
- boundary events: timer requires an expression, error must interrupt, handler must rejoin at one node;
- link events need a name and exactly one throw/catch pair per process;
- duplicate IDs across elements, flows, definitions and references;
- subprocess scope trees and lossless import checks;
- association/artifact endpoints;
- gateway and branch structure.

Our current validation is schema + geometry + a few link warnings. Porting this grammar into `richGraphSchema.ts` / `richGraphNormalize.ts` / `bpmnValidate.ts` gives the strongest no-backend improvement. It is deterministic, testable, and directly supports corporate trust claims.

**Smallest step:** add a semantic validator pass with a table of allowed definitions per node type, plus a `semantic` warning/error category. Add one failing and one passing fixture for each rule.

### 2. Broader task and event coverage

Their enum covers 8 task types (including manual, send, receive, business rule) and every common event definition; ours has 4 task types and only message/timer/link. They also support inclusive gateways, boundary timer/error, standard loops and multi-instance markers.

Port them in this order:

1. `bpmn:ManualTask`, `bpmn:SendTask`, `bpmn:ReceiveTask`, `bpmn:BusinessRuleTask` — schema, emitter, prompt, fixtures.
2. `bpmn:InclusiveGateway` — same.
3. Boundary timer/error — schema, emitter, semantic rules.
4. Loop/multi-instance markers — schema, emitter, prompt.
5. Additional event definitions — only when a prompt demands them.

Do not add a type without a fixture that round-trips it through XML and layout.

### 3. `.bpmn` import

Their `BpmnJsonGenerator` is a useful contract: XML → internal JSON, then **reject** anything that cannot be represented losslessly (unsupported nodes, disconnected content, nested lanes, multiple starts per pool, event subprocess). This is better than silently dropping unsupported elements.

For us: use `bpmn-moddle` (already a dependency) to parse, map to RichGraph, then run normalize + semantic validation. Show a loss report. This closes gap #5 and enables editing diagrams authored elsewhere without a backend.

**Caveat:** their importer is stricter than BPMN itself (one start per non-empty pool, flat lanes). We should support more than they do, but keep the "reject rather than silently mutate" rule.

### 4. Intent router + Q&A

Their flow:

1. `determine_intent` → `modify` or `talk`.
2. `talk` → answer about the current process, optional final comment.
3. `modify` → define change request → edit loop.

For us, add a lightweight router only when a prompt is ambiguous. It must see the graph (or a summary) and must not mutate. Keep an explicit user override ("edit" / "explain") to avoid latency surprises. Q&A answers should cite element IDs so the user can verify.

### 5. Hybrid edit loop

Their edit service is the most transferable agentic pattern:

- model proposes a change request;
- model proposes one deterministic operation (`add_element`, `delete_element`, `move_element`, `update_element`, `redirect_branch`, or `replace_process`);
- code applies it; validator runs; on failure the error is fed back;
- loop continues until `stop`, with bounded retries and iterations.

Adopt a **hybrid**, not a full replacement of our current full-state editing:

- local changes (rename, add task on a flow, change condition, attach artifact) → ops;
- pool/lane/subprocess restructures or changes touching many scopes → `replace_process` / full-state;
- always compute a graph diff for preview and review;
- always validate after apply; fall back to full-state if ops fail.

This reduces tokens for large diagrams, makes diffs meaningful, and prepares the audit story without needing a backend today. The current `graphDiff` can already produce the human-readable change list.

### 6. Test corpus

Their tests cover creation, editing, pools, lanes, message flows, inclusive/nested gateways, import/export round-trips, boundary events and validation failures. That is the shape our CI needs.

Adopt:

- Vitest around the existing selfchecks;
- fixtures as `.bpmn` + expected RichGraph;
- property/round-trip tests: graph → XML → graph, graph → layout → validate;
- negative tests for every semantic rule;
- one Playwright smoke test for prompt → graph → render → export.

### 7. Local staged change + diff preview

Even without a backend, the agent can stage a proposed graph in memory, show a before/after diff and a change summary, and require an explicit Apply/Reject. This is a UX and safety improvement, not an audit system — local staging is not tamper-proof.

### 8. Vision input

They accept up to 3 images per message; only OpenAI models are allowed; images are base64 data URLs sent through the backend. Useful for "recreate this reference", but weak on accuracy and risky on data egress.

Defer until the semantic pipeline is stronger. If added, keep it opt-in, use a model allowlist, redact/avoid sensitive images, and still require the model to output only semantic elements — never coordinates.

## Corporate proposals (parked)

These are recorded for a later proposal. They are **not** scheduled and require a backend or a runtime product decision.

| Capability | Why corporate needs it | Note |
|---|---|---|
| OIDC/SSO + RBAC | Access control, least privilege | Cannot be enforced in a browser-only app |
| Server-side secret vault | BYOK keys must not live in `localStorage` | Current BYOK is a prosumer compromise |
| Versioning + append-only audit | "Who changed what, when, why" | A local log is not trusted; server must own it |
| Approval workflow | Agent output must be reviewed before commit | Local staging helps UX, not compliance |
| Multi-tenant workspaces | Teams, departments, data isolation | One graph per browser is not tenancy |
| Model allowlist + PII redaction | Data governance | Needs a gateway in front of providers |
| Cost/usage observability | Budget control per workspace | Token/cost telemetry per user/team |
| Retention/export policy | Legal and procurement | Server-side lifecycle |
| MCP design tools | Integrate with enterprise AI platforms | Slickflow advertises one but does not ship it; build our own only with auth |
| Execution/runtime (instances, tasks, forms, rules) | If the product expands from design to operations | Use Slickflow/Camunda/Temporal as an adapter, not a rewrite |

Corporate positioning without a backend: **local-first analyst edition** with strong semantic validation, import/export, explain mode and diff preview. Do not claim RBAC, audit, tenancy or multi-user until the backend exists.

## Rejected from both repos

- **A's layout service** — Express with `CORS *`, no auth, no timeout. Our worker is safer and faster; same `bpmn-auto-layout@2.0.0-alpha.2` pin.
- **A's hierarchical JSON as the source of truth** — BPMN-tree-shaped and restrictive (one start per pool, no nested lanes). Extend RichGraph; do not replace it.
- **Slickflow codebase integration** — .NET + SQL + its own designer; integration cost is a rewrite, and most runtime surface is irrelevant to design.
- **"AI nodes as BPMN activities"** — conflates diagram content with runtime orchestration.
- **Slickflow MCP server** — not present in HEAD; only `McpClientTool.cs`. Do not plan around it.
- **Slickflow `BpmnGenService`** — a basic 5-node NL→JSON prompt with no callers, validation or layout; not a design pipeline.
- **Full-graph re-emission as the only edit model** — token-heavy, invites silent element loss, and makes review diffs weak. Keep full-state as fallback, not as the only path.

## Execution status (2026-10-24)

Pro was run in an isolated `omp -p` session to pick one milestone. It chose semantic validation as the highest-leverage, lowest-risk no-backend change. Scope was deliberately narrow: no schema, emitter, prompt or UI changes; no new dependency.

Included: duplicate ids, dangling refs, start/end coverage per process and pool, event-definition matrix, boundary host/trigger, link pairing, gateway degree. Deferred: default-flow validation, task/event coverage, `.bpmn` import, multiline prompt, intent router, hybrid ops, test runner.

Milestone 1 is implemented:

- `src/lib/semanticValidate.ts` plus `semanticValidate.selfcheck.ts`;
- integrated in `renderToModeler` after normalize; errors block import, warnings render;
- duplicate ids, dangling refs, start/end coverage per process/pool, event-definition matrix, boundary host/trigger, link pairing, gateway degree.

Milestone 2 is implemented:

- `src/lib/bpmnImport.ts` plus `bpmnImport.selfcheck.ts`: `.bpmn` → RichGraph with loss-report rejection, conditions/defaults, subprocesses, artifacts, groups, links, data objects, lanes/pools and a synthetic lane for a lane-less pool;
- toolbar import button and file input; imported graphs join the normal semantic/layout path and become the base for later edits;
- multiline prompt composer (`Textarea`, Enter submits, Shift+Enter adds a line).

Milestone 1B is implemented:

- 25 node types, including 8 task types, transaction, call activity, event subprocess and inclusive/complex gateways; participant message-flow endpoints supported;
- all common event definitions, timer duration/date/cycle, standard and multi-instance loops;
- emitter, importer, prompt, semantic matrix and round-trip selfchecks updated together.

Milestone 3 is partially implemented and live-verified:

- intent router (`talk` vs `modify`) and read-only explain mode;
- one bounded semantic repair pass on validation errors;
- structural diff confirmation before applying a change.

Live DeepSeek run: question → 2 posts (classify + explain), answer with element ids, graph unchanged; seeded invalid link StartEvent + rename → 2 posts (edit + repair), error cleared, 24 shapes rendered; lane-change prompt opened the custom review modal, Apply added the `Legal` lane and moved the task, Cancel left the graph unchanged. `bun run test` is now the single selfcheck command.

Hybrid apply is implemented for local edits: the model returns a compact op plan, `applyGraphEditPlan` validates it deterministically, and structural requests or invalid plans fall back to full-graph editing. Supported element/flow ops are replayed in place when pools, lanes and process identity are unchanged. A committed Playwright suite with a deterministic mock provider covers import, explain, dialog apply/cancel, semantic repair, incremental add-task apply, manual shape-move preservation and the fallback discard prompt locally; it is not part of CI. Remaining: further import types (complex gateways, nested lanes), optional canvas-chunk split, token budget, vision input (opt-in), and all corporate/backend items. Participant order, lane-less nodes and prompt auto-grow are now guarded/tested; the canvas is lazy-loaded.

## Suggested no-backend sequence

1. **Semantic trust** — validation grammar done; task/event coverage and a real test runner still open.
2. **Input paths** — `.bpmn` import with loss report and prompt `<textarea>` done; round-trip tests live in `bpmnImport.selfcheck.ts`.
3. **Agent loop** — intent router, explain mode, semantic repair and diff confirmation done; model-emitted ops/hybrid apply still open.
4. **Explain mode** — Q&A over the current graph with element citations.
5. **Later** — vision input behind an opt-in flag; local history as a convenience, not audit.

## References

- bpmn-assistant paper: <https://doi.org/10.3390/app16052213>
- Slickflow docs: <http://doc.slickflow.net>
- Current gap list: [KNOWN-ISSUES.md](KNOWN-ISSUES.md)
- Current architecture and live verification: [README.md](README.md)
