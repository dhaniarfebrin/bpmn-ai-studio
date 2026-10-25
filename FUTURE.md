# Future Development

No-backend roadmap. RichGraph stays the source of truth and the model never owns coordinates.

Snapshot: 2026-10-25, after the ordinary-user hardening sprint (privacy gate, onboarding, partial import, quota/draft durability, accessibility, CI E2E, 28 unit / 25 E2E tests). This file is the backlog; `KNOWN-ISSUES.md` remains the defect list.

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

### Data integrity

- **Reconcile manual canvas edits with RichGraph.** The draft preserves exact XML, but AI edits still use the last RichGraph; manual additions are outside the AI context and can be replaced after confirmation.
- **Close the draft durability window.** Draft saving is debounced 350 ms; `pagehide` cannot await `saveXML`. Decide whether to flush earlier or accept the last-sub-second loss.
- **Handle RichGraph storage quota.** `saveRichGraph` has no quota/error fallback, unlike draft and snapshot storage.
- **Extend rollback.** Snapshots are capped at five, have no redo, and the restore button disappears when the key is cleared. Add redo or a visible snapshot count.
- **Reduce fallback destruction.** Full import still replaces manual additions after confirmation. Widen `applyGraphOps` for data-store/group artifacts, timer/loop/conditional creates and non-sequence flows.

### Operations and trust

- **Show token/cost usage.** Usage is captured but only logged in DEV. Surface per-request tokens or an estimate.
- **Add error reporting.** Failed prompts, layout fallbacks and restore failures are console-only; a beta tester cannot attach diagnostics.
- **Keep E2E green in CI.** Chromium and the 25-test suite now run in CI; watch runtime and flakiness.
- **Refresh model fallback presets.** If provider model fetching fails, fallback IDs may be retired. Prefer the fetched list and show a clear “model list unavailable” warning.
- **Narrow CSP.** `connect-src https:` is broad because Custom Router can point anywhere. Decide whether to allowlist providers or keep the broad rule with a documented tradeoff.
- **Keep the key threat model visible.** BYOK in `localStorage` has no server-side scope or revocation; recommend limited-spend keys and keep the clear-key control.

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
2. Reconcile manual XML with RichGraph.
3. Extend rollback/redo and fallback manual preservation.
4. Add cost visibility and local error diagnostics.
5. Refresh model fallback behavior and narrow CSP when deployment resumes.
6. Improve DI policy and layout-fallback visibility.
7. Do mobile polish and reduce bundle size.
8. Deploy Cloudflare Pages + Access when the user resumes release work.
9. Build multi-diagram/overlays/vision only with a target user and fixture.

## Definition of done for v1

- Generate, import, edit, explain, restore and export work end to end.
- Every supported type round-trips; no silent data loss.
- Private access is active and tested when deployment resumes; plaintext repo ≠ private site.
- Build, lint, 16 selfchecks, 28 unit tests and 25 local E2E tests pass.
- Remaining limits are documented as known limitations, not active work.
