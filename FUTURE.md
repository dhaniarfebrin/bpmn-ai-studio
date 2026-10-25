# Future Development

No-backend roadmap. RichGraph stays the source of truth and the model never owns coordinates.

Snapshot: 2026-10-25, after `18fe960` (manual canvas persistence, five-snapshot restore, settings hardening, CSP, 17 unit / 22 E2E tests). This file is the backlog; `KNOWN-ISSUES.md` remains the defect list.

## Guardrails

- No required server, account, database or API proxy.
- LLM output is semantic only; layout stays deterministic.
- Unsupported BPMN structures are rejected with a loss report, not silently dropped.
- A feature enters this list only with a target user need and a fixture.

## Already closed

- Manual canvas edits now survive reload through a revision-keyed draft.
- The last five applied states can be restored with exact XML.
- Settings starts from the stored provider, hydrates router fields and can clear the key.
- Anthropic model fetching sends the browser-access header; the prompt default follows the fetched model list.
- `public/_headers` supplies CSP and related headers on Cloudflare Pages.

## Priority scale

- **P0** — blocks a private-beta tester from starting or trusting the app.
- **P1** — can lose work, mislead the user, or make the beta hard to operate.
- **P2** — quality, compatibility or release hardening with a workaround.
- **P3** — product expansion or intentional non-goal.
- **Parked** — requires a backend or a product decision outside the current scope.

## P0 — private-beta blockers

### Release and access

- **Activate private hosting.** `DEPLOY.md`, `wrangler.toml` and `_headers` are ready, but no Cloudflare Pages deployment exists yet.
- **Enable Cloudflare Access.** Protect the production hostname and preview wildcard with email one-time PIN; repo privacy is not site privacy.
- **Smoke-test the deployed URL.** Sign in through Access in a private window, enter a key, generate, reload, restore and export.
- **Re-run a live provider check.** E2E is deterministic mock; DeepSeek was live-tested before the latest settings/persistence changes. Verify one alternate provider too.
- **Add an explicit privacy notice.** Prompts and diagram contents go to the selected provider; the key stays in browser storage. State this before the first prompt, not only in Settings.

### Onboarding

- **Guided provider setup.** Add “where to get a key” links, a short provider recommendation, and a sample prompt.
- **Test connection before saving.** `isConfigured` currently accepts any non-empty key; a failed model fetch still saves the key and falls back to presets.
- **Demo path without a key.** A read-only sample diagram or sample prompt lets a tester inspect the UI before creating a provider account.
- **In-app supported-subset help.** Tell testers which `.bpmn` types import cleanly and what rejection looks like.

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
- **Run E2E in CI or a release gate.** CI runs build/lint/selfchecks/unit only; the 22 browser tests are local.
- **Refresh model fallback presets.** If provider model fetching fails, fallback IDs may be retired. Prefer the fetched list and show a clear “model list unavailable” warning.
- **Narrow CSP.** `connect-src https:` is broad because Custom Router can point anywhere. Decide whether to allowlist providers or keep the broad rule with a documented tradeoff.
- **Keep the key threat model visible.** BYOK in `localStorage` has no server-side scope or revocation; recommend limited-spend keys and keep the clear-key control.

## P2 — quality and release hardening

### Import and BPMN coverage

- **Preserve imported DI or document recomputation.** Imported `.bpmn` positions are ignored; layout is always recalculated.
- **Support partial import with a loss report.** Current behavior rejects the whole file when an unknown type appears.
- **Add rare types only with a target.** Inline `bpmn:DataObject` and other uncommon constructs remain absent.
- **Add an in-app import diagnostic.** Show the rejected type/event and the supported-subset link, not only a raw error list.

### Layout

- **Auto-layout upgrade gate.** Wait for a stable 2.x, diff every fixture, then bump the pinned alpha.
- **Participant edge alignment.** Ragged left edges remain cosmetic.
- **Cross-plane parent containment.** Same-plane children and nested-plane overlap are checked; cross-plane parent containment is not.
- **Single-pool lane tiling.** Content-derived lane boundaries can make one lane taller than its neighbours when layout is disabled.
- **Make layout fallback more visible.** The amber warning is easy to miss when the diagram still renders.

### UX and accessibility

- **Mobile/touch pass.** The properties panel and prompt card are desktop-first.
- **Language consistency.** Some errors and hints are Indonesian while the rest of the UI is English.
- **Fix Radix dialog warning.** `Missing Description or aria-describedby` appears in E2E logs.
- **Settings cancellation state.** Switching provider and cancelling can leave the next modal open on the unsaved provider.
- **Reduce canvas chunk size.** Main is ≈782 KB; the lazy canvas chunk is ≈1.5 MB.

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

1. Deploy Cloudflare Pages; enable Access for production and preview; run the deployed smoke test.
2. Add test connection, provider links, a demo/sample prompt and the privacy notice.
3. Re-run one live DeepSeek flow and one alternate provider.
4. Reconcile manual XML with RichGraph; add the quota/durability/rollback edges.
5. Add cost visibility, error reporting and an E2E release gate.
6. Refresh model fallback behavior and narrow CSP.
7. Improve import diagnostics, DI policy and layout visibility.
8. Do mobile, language and accessibility polish; reduce bundle size.
9. Build multi-diagram/overlays/vision only with a target user and fixture.

## Definition of done for v1

- Generate, import, edit, explain, restore and export work end to end.
- Every supported type round-trips; no silent data loss.
- Private access is active and tested; plaintext repo ≠ private site.
- Build, lint, 16 selfchecks, 17 unit tests and 22 local E2E tests pass.
- Remaining limits are documented as known limitations, not active work.
