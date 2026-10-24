# Future Development

No-backend roadmap. RichGraph stays the source of truth and the model never owns coordinates.

## Guardrails

- No required server, account, database or API proxy.
- LLM output is semantic only; layout stays deterministic.
- Unsupported BPMN structures are rejected with a loss report, not silently dropped.
- A feature enters this list only with a target user need and a fixture.

## Priority when there is a target input

1. **Fallback manual-edit preservation** — same-container fallbacks preserve positions; container changes still require the discard dialog. Widen `applyGraphOps` for data-store/group artifacts and event creates when a target needs them.
2. **Auto-layout upgrade gate** — wait for a stable 2.x, diff every fixture, then bump the pin. Never bump `bpmn-auto-layout` without fixture review.
3. **Rare import types** — inline `bpmn:DataObject` and other uncommon constructs; add only with a real target and fixture.

## Optional product features

### Vision input

Upload an image (screenshot, whiteboard, sketch), extract semantic elements and flows, then run the existing RichGraph → deterministic layout pipeline. Opt-in only. Never accept coordinates from the image model. This is a draft/review path, not a replacement for exact `.bpmn` import.

### Multi-diagram workspace

Several separate diagrams in one app: diagram list, switching, per-diagram storage and optionally per-diagram chat. This is not multi-pool; multiple pools in one collaboration already work. Scope includes a storage-key migration and a diagram picker; it can remain local-only.

### Canvas overlays

Sticky notes, numbered callouts and `+` markers are a deliberate non-goal. Notes belong in `bpmn:TextAnnotation`.

## Parked without backend

- Server-scoped API keys, revocation, teams, audit log and shared projects.
- Central template/process library.

## Definition of done for v1

- Generate, import, edit, explain and export work end to end.
- Every supported type round-trips; no silent data loss.
- Build, lint, 16 selfchecks, unit tests and local E2E pass.
- Remaining limits are documented as known limitations, not active work.
