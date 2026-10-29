# Layout engine fork (F0–F4)

Date: 2026-10-29. Branch: `feat/layout-quality`. Decision (owner): fork `bpmn-auto-layout` and move fixes into the engine step by step, so the post-layout polish shrinks instead of growing.

## Why

`bpmn-auto-layout@2.0.0-alpha.2` (MIT, pinned alpha, ~8.5k lines of layout code in one bundle) decides pool order, gateway exits, pool widths, message-flow routes, label sizes and task sizes. About 2.1k lines of our own code (`restoreParticipantOrder`, `messageRoute`, `polishLayout/*`) then correct those decisions after the fact. Corrections guess the engine's intent, can collide with each other, and cannot fix what needs everything else to move (task size). The layout quality corpus (`src/lib/layoutQuality*`, 247 diagrams, hard defects at zero, per-case soft baseline) makes engine changes measurable, which makes a fork safe.

## Rules for every step

- The corpus is the gate: hard defects and grid fallbacks stay at zero; soft metrics must not regress per case (a deliberate trade is listed case by case in the step's report, and the baseline updated).
- When the engine takes over a correction, the matching polish step must become a no-op on the corpus (measure it: count how often it still changes the XML), then it is deleted. The polish stays as a safety net only for what the engine does not do.
- Upstream fixes are taken by hand: record the upstream tag in `src/lib/layoutEngine/UPSTREAM.md`.

## F0 — Vendor the engine (identical behaviour)

Copy the upstream source at tag `v2.0.0-alpha.2` (https://github.com/bpmn-io/bpmn-auto-layout, commit 75a7f30) into `src/lib/layoutEngine/`, with its LICENSE and an `UPSTREAM.md`. Point `layout.worker.ts` and `autoLayout.ts` at it and drop the npm dependency. Proof: the corpus renders byte-identical XML before and after (a one-off comparison script over all 247 cases, plus the existing tests).

## F1 — Pool order from the collaboration

The engine stacks participants in declared order, so `restoreParticipantOrder` never fires on the corpus; then remove it.

## F2 — Gateway exits

The engine gives each branch of a split (and each incoming flow of a merge) its own side or vertex, so the polish gateway step stops changing the corpus; then shrink it.

## F3 — Pools and message flows

One left edge and width for all pools, and message flows routed through reserved channels in the gaps between pools, so `polishLayout/containers` (pool alignment) and the message-flow polish stop firing.

## F4 — Sizes from text

Task size and external label size follow the text as bpmn-js wraps it (no 3–4 line task text over the type icon; no word cut), so the label polish only places labels.

F1, F2 and F4 run in parallel after F0; F3 after the message-flow polish (B3) has merged.
