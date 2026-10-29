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
- F4, sizes from text (measured with the app's bpmn-js text model, `src/lib/polishLayout/labelText.ts`):
  - `layout/TextSize.js` (new): `activityTextSize` gives an activity whose name bpmn-js would draw
    over the type icon, out of the shape or with a word cut in two a bigger size (taller first, up
    to 100 x 120, so the column keeps its width; then wider; then both). `externalLabelTextSize`
    gives the label box bpmn-js keeps for a text (`labelSizes(text)[0]`, no word cut), cached per text.
  - `Layouter.js` `createRecord`: an activity's size is `activityTextSize(...)` when it has one,
    instead of the fixed 100 x 80, so ranks, rows and lanes make room for it.
  - `layout/LabelLayouter.js`: `externalLabelSize` returns `externalLabelTextSize` (the upstream
    7/9/11 px character estimate at 90 px, which cut long words, is removed); a shape's label
    candidates sit `EXTERNAL_LABEL_GAP` (7) from the shape instead of `EXTERNAL_LABEL_CLEARANCE`
    (5), and right is tried before left. Both match the app's label polish, which then has nothing
    to change wherever the engine's first spot is free.
  - `layout/Constants.js`: `EXTERNAL_LABEL_GAP` added; `EXTERNAL_LABEL_WIDTH`,
    `EXTERNAL_LABEL_LINE_HEIGHT` and `EXTERNAL_LABEL_HORIZONTAL_PADDING` removed (no use left).
- F3, pools and message flows:
  - `layout/ParticipantAlignment.js` (new): `alignParticipantBounds` gives every participant (black
    boxes included) one left edge and one width, the span of all participants; lanes keep their
    header offset and stretch to the new right edge. `Layouter.js` calls it before
    `compactParticipantRows`, so black boxes no longer share a row. Upstream sized each pool to its
    own content; the app's container polish then widened them, which put pools across message flows.
  - `layout/MessageFlowRouter.js` (new): `routeMessageFlowsInChannels` takes upstream's routes and
    checks each with the app's message-flow router (`src/lib/polishLayout/messageFlows.ts`
    `messageFlowRoute`); a route through a pool in between, along a pool or lane border or within
    13 px of another flow is replaced by the cheapest orthogonal route through the gaps between
    pools (or round their side), 20 px from every other flow. Annotations and data objects are not
    obstacles (as upstream; the app moves them off flows). `Layouter.js` routes message flows once
    with it; the upstream loop that widened black boxes to every dock is gone (the aligned pools
    already span every dock), and `includeResizableParticipantMessageDocks` was deleted from
    `CollaborationLayouter.js` as dead code. The app's post-layout message-flow polish step was
    removed (it no longer changed any corpus case).
  - `layout/LabelLayouter.js`: `inPoolGaps` orders a message flow's name candidates so spots in a
    gap between pools come first, and drops spots within `EXTERNAL_LABEL_CLEARANCE` of a pool or
    lane border (all candidates when none qualifies).

Record every later change to the engine here (what and why), and take upstream fixes by hand,
noting the upstream tag or commit they come from.
