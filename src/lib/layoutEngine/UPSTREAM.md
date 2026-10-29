# Upstream

Vendored copy of [bpmn-auto-layout](https://github.com/bpmn-io/bpmn-auto-layout) `lib/`.

- Tag: `v2.0.0-alpha.2` (tag object `73087ad7f32274a883584ae262d2302d3fc404c6`)
- Commit: `75a7f30958c7050474d48db09afd4cc7d352ccad` (2026-07-24)
- Vendored: 2026-10-29 (replaces the npm package `bpmn-auto-layout@2.0.0-alpha.2`)
- License: MIT. The tag ships no LICENSE file; `LICENSE` here is the upstream repository's own file
  from `main` (Copyright (c) 2016-present Camunda Services GmbH), which `package.json` declares as MIT.

## Changes from upstream

- F0 (vendoring): none to the source; every `.js` file was byte-identical to `lib/` at the tag.
  Import paths needed no change (relative paths plus `bpmn-moddle` and `min-dash`, both direct
  dependencies of the app).
- F1, `layout/CollaborationLayouter.js`: `orderParticipantsByMessageFlow` returns the participants
  in the order the collaboration declares them (black boxes included) instead of searching for the
  order with the best message-flow score. The app needs the declared order (validation rejects any
  other), and the engine then routes message flows and aligns pools for the final order, so the
  app's post-layout restack (`restoreParticipantOrder`) was removed. The score search helpers it
  used (`createMessageFlowOrderScorer`, `createMessageFlowOrderContext`, `messageFlowOrderScore`,
  `getOrderedEndpointCenterY`, `getOrderedEndpointDockY`, `orderedMessageFlowNeedsBend`,
  `findEndpointParticipantCached`) were deleted as dead code.
- Added `index.d.ts` (types for what the app imports), `LICENSE` and this file.

Record every later change to the engine here (what and why), and take upstream fixes by hand,
noting the upstream tag or commit they come from.
