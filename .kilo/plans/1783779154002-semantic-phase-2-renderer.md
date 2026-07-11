# Phase 2 — Deterministic Renderer

**Parent plan**: `1783777737000-semantic-json-pipeline.md`
**Prerequisite**: Phase 1 merged.
**Branch**: `refactor/semantic-pipeline-phase-2`

## Goal

Build the deterministic pipeline that converts a `RichGraph` into BPMN 2.0 XML. Zero LLM calls in this phase — pure code, fully testable. Reuses `graphToXml.ts` (refactored input type) and `coordSystem.ts`.

## Prerequisites

- Phase 1 merged.
- `RichGraph` schema stable.
- Existing lane tiling fix (`fix/lane-bounds-tiling`) merged.

## Steps

### 2.1 Define RenderGraph internal type

In `src/lib/graphToXml.ts`, introduce an internal type used only by the XML generator:

```ts
type RenderGraph = {
  processName: string;
  hasCollaboration: boolean;
  pools: { id: string; name: string }[];
  lanes: { id: string; name: string; order: number }[];
  nodes: { id: string; type: NodeType; name?: string; laneId?: string; center: { x: number; y: number }; scale: number; }[];
  flows: { id: string; from: string; to: string; kind: 'sequence' | 'message'; label?: string }[];
};
```

Refactor the existing `graphToXml(graph)` to accept `RenderGraph`. Reuse the current XML template scaffolding. Adapt these paths:
- `collectEdges` → replaced by `flows` array (already flat).
- `buildSimple` / `buildWithLanes` split unchanged — decision based on `graph.lanes.length > 0`.
- Lane tiling logic (`computeLaneBoundaries`) untouched.
- Node semantic XML unchanged.

### 2.2 Build the mapper

Create `src/lib/richGraphToRender.ts`:

```ts
export function richGraphToRenderGraph(rich: RichGraph): RenderGraph
```

Logic:
1. Determine `hasCollaboration = rich.process.kind === 'collaboration' || (rich.pools?.length ?? 0) > 0`.
2. Map elements → nodes:
   - If `element.layout` present, use it directly.
   - If missing, run a **layout pass** to auto-assign coordinates (see 2.3).
   - Run `normalizeCoords` at the end.
3. Map flows: 1:1 from `rich.flows`.
4. Map lanes: strip semantic fields (`role`, `responsibilities`), keep `id/name/order`.
5. Map pools: keep `id/name`, drop `role/description`.

### 2.3 Auto-layout for missing coordinates

If any element lacks `layout.center`, run this pass:
1. Group elements by `laneId` (or a single group if no lanes).
2. Sort within each group by flow topology (Kahn-style BFS from any element with no incoming flow).
3. Assign x = position index * 3 (grid spacing).
4. Assign y based on lane order via the y-rule: `y = laneOrder * 4 + 2` (middle of lane band).
5. Elements with `layout.center` set are pinned; auto-layout fills gaps around them.

Keep the algorithm simple — the LLM will usually provide coords. This is a fallback.

### 2.4 Update graphToXml selfcheck

Rewrite `src/lib/graphToXml.selfcheck.ts` to use `RenderGraph` inputs directly. Reuse the existing two lane-tiling assertions. No change to the invariants.

### 2.5 Add renderer selfcheck

Create `src/lib/richGraphToRender.selfcheck.ts` with 4 assertions:
1. **Round-trip ids**: RichGraph with 5 elements → RenderGraph has 5 nodes with matching ids.
2. **Flow preservation**: RichGraph flows all appear in RenderGraph.flows with correct `from/to`.
3. **Lane semantic fields stripped**: RichGraph lane with `role`, `responsibilities` → RenderGraph lane has only `id/name/order`.
4. **Auto-layout runs**: RichGraph without any `layout` fields → RenderGraph nodes all have integer coords, no negatives, no duplicates on same `(x, y)`.

### 2.6 End-to-end selfcheck

Create `src/lib/semanticRender.selfcheck.ts`:
- Build a 3-lane RichGraph.
- Convert to RenderGraph → XML.
- Assert XML contains all element ids, all flow ids, all lane ids.
- Assert `<bpmn:collaboration>` block present when `hasCollaboration=true`.

## Files touched

**Created:**
- `src/lib/richGraphToRender.ts`
- `src/lib/richGraphToRender.selfcheck.ts`
- `src/lib/semanticRender.selfcheck.ts`

**Modified:**
- `src/lib/graphToXml.ts` (input type changed)
- `src/lib/graphToXml.selfcheck.ts` (updated inputs)

## Acceptance criteria

- `npx tsc --noEmit` passes.
- All 3 selfchecks pass:
  - `npx tsx src/lib/graphToXml.selfcheck.ts`
  - `npx tsx src/lib/richGraphToRender.selfcheck.ts`
  - `npx tsx src/lib/semanticRender.selfcheck.ts`
- No LLM code touched.
- No UI code touched.

## Rollback

Single commit revert. Phase 1 state remains functional (i.e. app still boots with stub chat).

## Commit message

```
feat(semantic): deterministic RichGraph → BPMN XML renderer

Phase 2 of semantic pipeline refactor.
- Refactor graphToXml input to internal RenderGraph type
- Add richGraphToRender: RichGraph → RenderGraph mapper
- Auto-layout fallback for elements without coords
- Selfchecks: round-trip ids, flow preservation, lane strip,
  auto-layout invariants, end-to-end XML contains all ids

No LLM calls. Pure code, deterministic.
```
