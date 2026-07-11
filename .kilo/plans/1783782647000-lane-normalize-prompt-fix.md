# Fix — lane preprocessor + flow direction prompt

**Branch**: `refactor/semantic-pipeline` (append)
**Discovered during**: manual S5 test (split to 2 lanes)

## Symptom

Model emits `pools[N].lanes[M].elementRefs[]` (BPMN's natural nesting) instead of the schema's flat shape (`lanes` top-level, `element.laneId` on each element). Zod passes (unknown keys ignored) but `lanes = undefined` reaches renderer → simple process rendered, no swimlane visible.

Second issue: flow direction not constrained. Happy path may drop below, non-happy path (reject) may go right instead of down.

## Root cause

1. Schema is flat (`lanes`, `pools`, `element.laneId` all separate) but model instinctively emits BPMN's nested XML shape.
2. Prompt lists the shape but has no example, so model guesses.
3. No rules on flow direction — user expectation is left-to-right happy path, downward non-happy path.

## Fix

### 1. Preprocessor in `richGraphParse.ts`

Before Zod parse, normalize:
- `pools[N].lanes[M]` → hoist to top-level `lanes`, add `poolId` from parent pool, add `order` from array index.
- Nested lane `elementRefs[]` → write `laneId` back onto each referenced `element`.
- `pools[N].lanes` key deleted after hoist.
- If `pools.length > 0` and `process.kind !== 'collaboration'` → set `'collaboration'`.
- If any lane exists but `pools` missing → synthesize a default pool `{ id: 'pool_default', name: process.name }`.

Idempotent — running twice must produce the same result.

### 2. Prompt updates in `skill.ts`

`RICH_GRAPH_ANALYZE_PROMPT` + `RICH_GRAPH_EDIT_PROMPT` gain:

**Layout rules for lanes (rewrite):**
```
Lanes are TOP-LEVEL, not nested inside pools.
Each element that belongs to a lane sets "laneId" directly. Do NOT use "elementRefs".
If pools exist, "process.kind" MUST be "collaboration".
Each lane has an "order" integer (0 = topmost).
```

**Flow direction rules (new section):**
```
Flow direction:
- Happy path flows left-to-right: source → target with target x > source x.
- On an ExclusiveGateway with N branches, ONE happy branch continues right (target x > gateway x, same y band).
- Non-happy branches (reject, error, cancel) go DOWN (target y > gateway y, x roughly equal to gateway x).
- Loop-back / rework arrows may go left (target x < source x).
```

**Compact example** (append after schema):
Two-lane fragment showing top-level `lanes`, `laneId` on elements, gateway with right = valid + bottom = reject.

### 3. Selfcheck for preprocessor

New file `src/lib/richGraphParse.selfcheck.ts`:
1. Feed model's exact shape from browser S5 response → assert normalized output has top-level `lanes`, each element has `laneId`, `process.kind === 'collaboration'`.
2. Feed already-flat shape → assert no changes (idempotent).
3. Feed lanes-only-no-pools → assert default pool synthesized.

### 4. Skip building anew — reuse existing test scenarios

S1–S8 remain the E2E script. Test S5 specifically for this fix.

## Files touched

- `src/lib/richGraphParse.ts` — add `preprocessRichGraph` before Zod parse
- `src/lib/skill.ts` — extend both prompts
- `src/lib/richGraphParse.selfcheck.ts` — new (3 assertions)

## Acceptance

- `bun run build` clean
- All existing selfchecks still PASS
- New `richGraphParse.selfcheck.ts` PASS
- Manual re-run of S5 with a fresh diagram → 2 lanes rendered (pool + Customer + Staff), rejected end below gateway.

## Commit message

```
fix(semantic): normalize nested lane shape + tighten flow direction rules

- Preprocess model output: hoist pools[].lanes[] → top-level lanes,
  copy elementRefs onto element.laneId, force process.kind=collaboration
- Prompts: explicit lane top-level rule + flow direction (right happy,
  down for non-happy on gateways)
- Add preprocessor selfcheck with 3 assertions

Fixes S5 regression: model was emitting BPMN's natural pool→lanes
nesting instead of the flat schema; lanes silently vanished at parse.
```
