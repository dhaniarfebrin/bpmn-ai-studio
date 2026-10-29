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
