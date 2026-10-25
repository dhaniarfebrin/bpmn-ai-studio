# Future Development

No-backend roadmap. RichGraph stays the source of truth and the model never owns coordinates.

Snapshot: 2026-10-25, after the ordinary-user hardening sprint and the reliability pass (manual-edit reconciliation, coalesced draft saves, restore redo, token usage, local diagnostics; 39 unit / 31 E2E tests). This file is the backlog; `KNOWN-ISSUES.md` remains the defect list.

## Guardrails

- No required server, account, database or API proxy.
- LLM output is semantic only; layout stays deterministic.
- Unsupported BPMN structures are skipped or rejected with a visible report, never silently dropped.
- A feature enters this list only with a target user need and a fixture.

## Already closed

- Manual canvas edits now survive reload through a revision-keyed draft.
- The last five applied states can be restored with exact XML.
- Settings starts from the stored provider, hydrates router fields and can clear the key.
- Anthropic model fetching sends the browser-access header; the prompt default follows the fetched model list.
- `public/_headers` supplies CSP and related headers on Cloudflare Pages.
- First-run privacy gate, provider key links, Test connection, Explore sample and completion feedback are in place.
- Unsupported BPMN elements are skipped with a visible list instead of rejecting the whole file.
- `saveRichGraph` reports quota failure; the canvas flushes its last saved XML on pagehide.
- CI runs Chromium and the full local E2E suite.

## Priority scale

- **P0** — blocks a private-beta tester from starting or trusting the app.
- **P1** — can lose work, mislead the user, or make the beta hard to operate.
- **P2** — quality, compatibility or release hardening with a workaround.
- **P3** — product expansion or intentional non-goal.
- **Parked** — requires a backend or a product decision outside the current scope.

## Deferred release gates (not this sprint)

The user explicitly deferred deployment, Cloudflare Access and deployed smoke tests. Keep these as release gates, but do not block ordinary-user work on them.

- **Activate private hosting.** `DEPLOY.md`, `wrangler.toml` and `_headers` are ready, but no Cloudflare Pages deployment exists yet.
- **Enable Cloudflare Access.** Protect the production hostname and preview wildcard with email one-time PIN; repo privacy is not site privacy.
- **Smoke-test the deployed URL.** Sign in through Access in a private window, enter a key, generate, reload, restore and export.

## P0 — ordinary-user blockers

No open P0 after the privacy/onboarding pass. The remaining work is validation, not a missing first-run flow:

- **Re-run a live provider check.** E2E is deterministic mock; verify DeepSeek and one alternate provider on the current build.

## Onboarding follow-ups (P2)

The first-run flow now has privacy notice, provider key links, Test connection, Explore sample and supported-import help. Optional polish:

- **Provider recommendation.** Point a non-technical user at the tested DeepSeek path by default.
- **Guided tour.** A short step overlay explaining canvas, prompt and export; not required for the current happy path.

## P1 — beta reliability

### Closed in the reliability pass

- **Manual canvas edits are reconciled.** Before an AI edit, the live canvas XML is re-imported (`importBpmnXml`) and becomes the edit base, so manual additions, renames and deletions reach the model and are persisted with the next applied graph. Elements outside the supported subset stay out of the AI context with a visible warning and are never silently dropped. Evidence: E2E keeps a manual canvas deletion through an assistant edit.
- **Draft saving has no debounce window.** The canvas serializes on the first `commandStack.changed` and coalesces any change during that save into one follow-up pass. `visibilitychange` and the synchronous `pagehide` flush remain. Evidence: E2E restores a manual move after reload.
- **RichGraph quota is reported.** `saveRichGraph` returns a write result and the store appends a visible storage warning; the canvas keeps editing. Evidence: `richGraphStorage.test.ts`.
- **Rollback has redo and a visible count.** Restoring pushes the replaced state onto a redo slot; the restore button shows the snapshot count and renders without an API key. Evidence: E2E restore then redo.
- **Token usage is visible.** Every finished request records normalized input/output/total tokens in the store; the prompt row shows the last request's total.
- **Local diagnostics exist.** Failed prompts, imports, renders, restores, rejected incremental ops and layout fallbacks append to a capped `bpmn-studio.diagnostics.v1` log; error banners expose **Copy diagnostics**.
- **Fallback widening is done for the planned cases.** `applyGraphOps` now creates data-store references, groups, timer/loop/conditional/link event definitions and message flows, including participant endpoints (resolved by name because the renderer names participant shapes `Participant_N`). Attribute-heavy creates, pool/lane/process changes and `update-flow` still take the confirmed full-import path. Evidence: E2E timer boundary, artifact/loop/conditional and cross-pool message-flow runs.
- **Model fallback presets are current and labelled.** The fetched list always wins; built-in presets are a last resort and the prompt row says when they are in use. Adapter defaults were refreshed alongside them.
- **CSP decision recorded.** `connect-src 'self' https:` stays because Custom Router can target any OpenAI-compatible host and a static header cannot follow that setting. The rest of the policy remains narrow; rationale lives in `DEPLOY.md`.
- **Key threat model is explicit.** Settings recommends a limited-spend key and states that clearing the key locally does not revoke it at the provider.
- **Container ids stay stable across manual edits.** `alignContainerIds` maps re-imported `Participant_N` pools back to the reference pool ids by unique name and restores the reference process id, so a manual edit no longer forces a full re-import or churns stored pool ids. Evidence: `containerIds.test.ts` and E2E keeps `pool_customer`/`pool_supplier` after a manual deletion plus an assistant edit.

### Operations and trust

- **Keep E2E green in CI.** Chromium and the 31-test suite now run in CI; watch runtime and flakiness.

## P2 — quality and release hardening

### Import and BPMN coverage

- **Preserve imported DI or document recomputation.** Imported `.bpmn` positions are ignored; layout is always recalculated.
- **Add rare types only with a target.** Inline `bpmn:DataObject` and other uncommon constructs remain absent.
- **Import diagnostics are now visible.** Unsupported elements and touching flows are listed; only rare types/DI policy remain.

### Layout

- **Auto-layout upgrade gate.** Wait for a stable 2.x, diff every fixture, then bump the pinned alpha.
- **Participant edge alignment.** Ragged left edges remain cosmetic.
- **Cross-plane parent containment.** Same-plane children and nested-plane overlap are checked; cross-plane parent containment is not.
- **Single-pool lane tiling.** Content-derived lane boundaries can make one lane taller than its neighbours when layout is disabled.
- **Make layout fallback more visible.** The amber warning is easy to miss when the diagram still renders.

### UX and accessibility

- **Mobile/touch pass.** The properties panel and prompt card are desktop-first.
- **Reduce canvas chunk size.** Main is ≈796 KB; the lazy canvas chunk is ≈1.5 MB.

## P3 — product expansion

- **Multi-diagram workspace.** Diagram list, per-diagram storage and optional per-diagram chat; local-only is possible.
- **Canvas overlays.** Sticky notes, numbered callouts and `+` markers; deliberately out of scope. Notes belong in `bpmn:TextAnnotation`.
- **Vision input.** Image → semantic graph only; never accept coordinates.
- **Reference corpus.** Store prompt + expected RichGraph and assert semantic/layout invariants.
- **Collaboration/share.** Comments, shared links and multi-user editing need identity, storage and permissions.

## Parked without backend

- Server-scoped API keys, revocation, teams, audit log and shared projects.
- Central template/process library.
- Server-side AI proxy or analytics.

## Recommended sequence

1. Re-run one live DeepSeek flow and one alternate provider on the current build.
2. Align participant ids between the renderer and RichGraph.
3. Improve DI policy and layout-fallback visibility.
4. Do mobile polish and reduce bundle size.
5. Deploy Cloudflare Pages + Access when the user resumes release work.
6. Build multi-diagram/overlays/vision only with a target user and fixture.

## Definition of done for v1

- Generate, import, edit, explain, restore and export work end to end.
- Every supported type round-trips; no silent data loss.
- Private access is active and tested when deployment resumes; plaintext repo ≠ private site.
- Build, lint, 16 selfchecks, 39 unit tests and 31 local E2E tests pass.
- Remaining limits are documented as known limitations, not active work.
