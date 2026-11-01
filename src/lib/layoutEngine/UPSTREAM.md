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

- F6, routing fallback (`layout/SequenceFlowRouter.js`, `layout/LayoutUtil.js`): upstream took the shortest
  crossing-free route and, when none existed, a route that ignored the flows already routed. Now the
  crossing-free route is kept unless it is a forward route that leaves the rows of its two shapes by more than
  two routing margins and touches the end or a bend of another flow (`leavesSpan`, `touchesRouted`,
  `endpointOnSegment`: a touch that `segmentsProperlyCross` does not count but that draws as a crossing and,
  with the excursion, as a loop). In that case, and when no crossing-free route exists, the visibility search
  takes the shortest route over length plus 100 px per crossing or touch (`visibilityRoute` takes
  `crossingPenalty`; running on the line of a flow with a shared end counts too), so one straight crossing
  wins over a loop and the fallback no longer ignores the other flows. Corpus: excursions 6 -> 2,
  bends 1719 -> 1701, crossings 110 -> 109; seed 157 trades 1 crossing for 2 bends and a shape hug.
- F7, main branch of a split (`layout/BranchIntent.js` new, with `BranchIntent.d.ts`; `layout/SemanticPolicy.js`):
  upstream makes the BPMN default flow the straight branch of a split (else the first flow), which in the app's
  templates is the negative branch. `classifyBranches` reads which branch is the main one from the flow name,
  then its condition, then the end events the branch can reach (English and Indonesian lexicon). When it finds
  one, `selectPrimaryEdge` takes it as the straight branch and the band walk puts every other branch below it
  (`oneSided`), more positive first, as with a default flow. Without a signal, with a branch that ends in a
  merge, or with branches that meet again before an end event, nothing changes (the row of a step that several
  paths enter is set by the first of them, which left two branches on one row or two flows on one line). The layout quality metrics `mainBranchBent` and
  `negativeUp` use the same classifier. Lanes still decide up and down when a branch target sits in another
  lane.

Record every later change to the engine here (what and why), and take upstream fixes by hand,
noting the upstream tag or commit they come from.

### F2 — gateway exits and entries (2026-10-29)

- `layout/GatewayDocks.js` (new): gives each forward flow of a split or merge gateway its own dock.
  A flow to (from) the same row uses the right (left) vertex, the others the top or bottom vertex
  by where the other end lies. When several want the same top or bottom vertex, the nearest flow
  out takes the free right vertex and the nearest flow in the free left one, the farthest keeps the
  vertex, and the next one docks 18 px beside it on the slanted edge (routes nest without crossing;
  18 px so the two lines do not read as one double track, `doubleTracks` counts up to 12 px).
  Vertices upstream gives loop-backs (bottom) and other backward flows (left out, right in) stay
  theirs. Split and merge are counted from the scope's flows, because upstream's
  `element.outgoing`/`incoming` are empty when the XML has no `<bpmn:outgoing>`/`<bpmn:incoming>`
  references (the app's generated XML has none). Why: upstream sent every branch on one side out
  of the same vertex (shared lines), and a flow into a gateway could arrive on the vertex a branch
  leaves by; `polishLayout/gateways.ts` had to re-route those after the fact.
- `layout/SequenceFlowRouter.js` (`routeConnection`): first tries the simple orthogonal routes
  between those docks (clear of shapes and crossings, and not running along another flow except
  into the same task or event); falls back to the upstream search when none is clear.
- `di/LayoutEmitter.js` (`centerOrthogonalElbow`, `orientPlaneEdgeDocking`): keep a dock that lies
  beside a gateway vertex instead of moving it back to the centre of the box side.
- Not changed: the placement and policy modules still read `element.outgoing`/`incoming`
  (`ShapePlacement.js`, `SemanticPolicy.js`), so their split/join logic stays inactive for the
  app's XML, as before (until F5, below).


### F5 — upstream split/join placement active (2026-10-29)

- The app's XML now carries `<bpmn:incoming>`/`<bpmn:outgoing>` on every flow node
  (`src/lib/graphToXml.ts`), so upstream's reads of `element.incoming`/`outgoing` see the real
  flows: join ranking (`SemanticPolicy.js`), boundary bays before a join, straight-continuation
  rows (`ShapePlacement.js` `linearContinuation`), boundary handler sides and cross-band branch
  priority now run as upstream intended. No change to those files.
- `layout/SequenceFlowRouter.js` (`routeConnection`): upstream's split-branch routes are removed
  (`splitBranch`, `gatewayBranch`, `boundaryBranch`, `implicitBranch`, `gatewayCrossBand` and the
  two route blocks they guarded). They were inactive before (no refs); once active they ran as the
  fallback after F2's gateway docks and, measured on the corpus, gave 5 cases more crossings or
  bends (e.g. invoice-approval `g_final`: both branches out of the top vertex, one joining another
  flow into "Schedule payment"). Without them the router behaves exactly as before F5, and the
  placement rules above give 19 cases fewer crossings/bends and none worse.

### F6 — pools stretch, they do not move (2026-10-29)

- `layout/CollaborationLayouter.js` (`alignParticipantsHorizontally`, `horizontalAlignmentScore`,
  new `stretchShift`, `stretchParticipantLayout`, `findStretchThreshold`) and `Layouter.js`
  (applies the result): a pool that has to sit further right to straighten a message flow is
  stretched at the endpoint of that flow instead of moved. Shapes and route points from the
  endpoint's column on move right, the pool and its lanes widen, everything left of it stays. When
  the flow needs the pool to move left, the other pool is stretched at its endpoint instead. Why:
  upstream translated the whole pool, which put a process's start event in the middle of its pool
  (the shop/customer example started at x 650 in a pool whose left edge was at 98; a built-in
  purchase-order template at 996). A process starts at the left; the slack belongs between the
  steps. The candidate score is unchanged (crossings, bends, route cost, displacement), so the
  routes are as good as before; on the corpus no soft metric moved and 36 cases changed geometry.
- Falls back to the old whole-pool translation where stretching cannot work: the endpoint is the
  first column of its pool (a message start event or first receive task waits for its sender, so it
  sits below it), or a shape spans the cut (a wide expanded subprocess, a boundary event off its
  host's centre).
