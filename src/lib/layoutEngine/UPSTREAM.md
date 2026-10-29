# Upstream

Vendored copy of [bpmn-auto-layout](https://github.com/bpmn-io/bpmn-auto-layout) `lib/`.

- Tag: `v2.0.0-alpha.2` (tag object `73087ad7f32274a883584ae262d2302d3fc404c6`)
- Commit: `75a7f30958c7050474d48db09afd4cc7d352ccad` (2026-07-24)
- Vendored: 2026-10-29 (replaces the npm package `bpmn-auto-layout@2.0.0-alpha.2`)
- License: MIT. The tag ships no LICENSE file; `LICENSE` here is the upstream repository's own file
  from `main` (Copyright (c) 2016-present Camunda Services GmbH), which `package.json` declares as MIT.

## Changes from upstream

- None to the source: every `.js` file is byte-identical to `lib/` at the tag. Import paths needed
  no change (relative paths plus `bpmn-moddle` and `min-dash`, both direct dependencies of the app).
- Added `index.d.ts` (types for what the app imports), `LICENSE` and this file.

Record every later change to the engine here (what and why), and take upstream fixes by hand,
noting the upstream tag or commit they come from.

### F2 — gateway exits and entries (2026-10-29)

- `layout/GatewayDocks.js` (new): gives each forward flow of a split or merge gateway its own dock.
  A flow to (from) the same row uses the right (left) vertex, the others the top or bottom vertex
  by where the other end lies. When several want the same top or bottom vertex, the nearest flow
  out takes the free right vertex and the nearest flow in the free left one, the farthest keeps the
  vertex, and the rest dock 12 px beside it on the slanted edge (routes nest without crossing).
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
  app's XML, as before.

