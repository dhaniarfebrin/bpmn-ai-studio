# Layout quality after edits (L1–L3)

Date: 2026-10-29. Branch: `feat/layout-quality` from `main` 355f03b. Source: the owner's live regression run on v0.2.0 (DeepSeek Flash, leave-request process).

## Findings

1. **Edits leave a messy layout.** Inserting "Cek Sisa Kuota Cuti" between two tasks retargets flow `f2`; incremental apply rejects that (`update-flow f2: unsupported patch`) and falls back to a full render. The full render lays the diagram out cleanly, then `applyResult.ts` (`preservePositions`, true whenever the pool/lane structure is unchanged) moves every old shape back to its old position. The new shape keeps a position computed for a different arrangement: it lands under an existing task, an edge runs through a shape, and two edges overlap. The same happens for added gateways and end events.
2. **A large edit fails with raw schema output.** "Add what you suggested" made the full-graph edit emit `elements[8].timer` as a non-object twice; the generic retry hint did not say what was wrong, and the user saw raw zod JSON as "API Error".
3. **Blank pools are wrong.** "Add an empty pool" creates an expanded participant with an empty process, small and left-aligned. A blank (black-box) pool drawn from the palette, a participant without `processRef`, fails canvas sync (`participant … has no processRef`), so the manual edit is silently not synced.

## Decision (owner, 2026-10-29)

Option (a): a diagram the user has arranged by hand keeps its positions through structural edits, and falls back to a fresh layout only when keeping them would create overlaps. A diagram never arranged by hand gets a fresh, clean layout on every structural edit.

## L1 — Layout policy

- Per-diagram "arranged by hand" flag, set when the user changes the canvas by hand (the same signal that saves a manual canvas draft), cleared by a new **Tidy layout** toolbar button that re-runs auto-layout on the current graph.
- Structural changes (create/remove elements or flows, reconnects, container changes) on a diagram not arranged by hand: fresh auto-layout, no position restore, no incremental placement.
- Non-structural changes (renames, types, properties): positions kept, as today.
- Arranged by hand: keep positions (incremental or restore), then check the result with `validateLayoutXml`; if it has overlap or edge-through-shape issues that the pre-edit canvas did not have, use the fresh layout instead and say so in the outcome.
- Incremental apply supports retargeting a flow's source or target (inserting a step between two others), so arranged diagrams take the in-place path more often.

## L2 — Model output robustness

- Repair common near-misses before schema validation: `timer` as an ISO string becomes `{ type: 'duration' | 'date' | 'cycle', value }`, `null` optional fields are dropped. Never invent required data.
- The schema retry tells the model the failing paths and the expected shape.
- Schema and parse failures reach the user as a plain message with a next step (for example, ask for one change at a time), with the details in diagnostics only.

## L3 — Black-box pools

- RichGraph pools can be black boxes: no process, lanes or elements; message flows may start or end at the pool.
- Import accepts a participant without `processRef`; emit writes one, sized to the collaboration's width; auto-layout, participant-order restore and validation handle it.
- Prompts and edit-plan ops: "empty pool", "blank pool" or an external party with no inner steps become a black-box pool.

## Verification

Unit tests per task; a layout regression test that replays the leave-request insertion and asserts no overlap or edge-through-shape issues; e2e for the Tidy button, the insertion, the friendly error and a drawn blank pool. Full gate before merge.
