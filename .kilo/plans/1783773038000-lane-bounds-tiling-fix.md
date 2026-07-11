# Lane bounds tiling fix (new pipeline)

## Problem

User reports: each defined lane visually renders as **two lanes** in bpmn-js — an empty band on top, then the real lane with name and nodes below.

Applies to new declarative pipeline (`useNewPipeline=true`), which uses `graphToXml.ts`.

## Root cause

`buildWithLanes` in `src/lib/graphToXml.ts:132-139` sizes each lane bound to hug its own nodes ±PAD (50). When lane content is vertically separated, this leaves **gaps** between lane bounds inside the pool.

Example XML from the report:

| Element        | y   | height | range   |
|----------------|-----|--------|---------|
| Participant_1  | 80  | 610    | 80–690  |
| Lane_Pemohon   | 110 | 180    | 110–290 |
| (gap)          | —   | 220    | 290–510 |
| Lane_Admin     | 510 | 180    | 510–690 |

The pool is 610 tall, but the two lanes only cover 360 combined — leaving a 220-pixel visual gap.

bpmn-js expects lanes to fully tile the pool. When they don't, the renderer either:
- Inserts a phantom "unassigned" lane in the gap, or
- Splits each defined lane to fill available vertical space (empty top + name/nodes bottom).

Either way, the visible result is more lanes than the graph declares.

## Fix

Make lane shapes **tile the pool with no gaps** while still keeping each lane's nodes visually inside it. Use midpoint tiling: the boundary between two adjacent lanes is placed at the midpoint of their content ranges.

### Algorithm (replaces the `laneShapes` block in `buildWithLanes`)

1. Sort lanes by `order` (already done).
2. For each lane, compute `contentMinY` / `contentMaxY` from its node bounds (null if empty).
3. Compute `poolContentTop = poolBounds.y + POOL_HEADER` and `poolContentBottom = poolBounds.y + poolBounds.height`.
4. Build a boundary array of length `lanes.length + 1`:
   - `boundaries[0] = poolContentTop`
   - `boundaries[N] = poolContentBottom` (last)
   - For interior boundaries `i ∈ [1, N-1]`:
     - If both `laneContent[i-1]` and `laneContent[i]` exist: `(prev.maxY + next.minY) / 2`
     - Otherwise fall back to even distribution across remaining space.
5. Lane `i` shape bounds: `{ x: poolBounds.x + POOL_HEADER, y: boundaries[i], width: poolBounds.width - POOL_HEADER, height: boundaries[i+1] - boundaries[i] }`.

### Pool bounds adjustment

Current pool sizing (`graphToXml.ts:126-130`) already spans `min/maxY ± PAD` of all nodes then extends by `POOL_HEADER`. That stays correct — the tiling algorithm above fills exactly this vertical space, so no gaps and no overflow.

## Step-by-step implementation

1. **Edit `src/lib/graphToXml.ts`**
   - Replace the `laneShapes` mapping (lines 132-139) with the midpoint tiling described above.
   - Extract a small helper `computeLaneBoundaries(sortedLanes, laneNodeMap, bmap, poolTop, poolBottom): number[]` to keep `buildWithLanes` readable.
   - Keep signature of `buildWithLanes` unchanged.

2. **Verify with a self-check**
   - Add or update `src/lib/graphToXml.selfcheck.ts` (mirror of `patchApply.selfcheck.ts`) with 2 assertions:
     - Two-lane graph → adjacent lane y ranges touch (no gap, no overlap).
     - Three-lane graph → same invariant across all pairs; sum of lane heights == pool content height.
   - Import it once in dev to run at startup, or run via `tsx`/node ad-hoc.

3. **Manual UI test**
   - Toggle `useNewPipeline=true` in Settings.
   - Prompt: *"Buat proses persetujuan cuti dengan lane Pemohon, HRD, dan Manager."*
   - Confirm the modeler shows exactly 3 lanes with content in each, no phantom empty bands.

4. **Regression check**
   - Prompt an empty-diagram request (no lanes) → confirm `buildSimple` path still works.
   - Prompt a two-lane request → confirm the exact 2-lane rendering with content in each.

## Non-goals

- Don't touch the old commands pipeline (`useNewPipeline=false`).
- Don't change `coordSystem.ts` or `graphSchema.ts`.
- Don't change lane ordering semantics — sorted by `order` field stays.
- Don't change pool width/height computation logic beyond what the tiling requires.

## Files

- `src/lib/graphToXml.ts` — main edit
- `src/lib/graphToXml.selfcheck.ts` — new (optional but recommended)

## Rollback

Single-file change. Revert the commit if bpmn-js rendering regresses.

## Branch

Create new branch `fix/lane-bounds-tiling` off current `main`.
