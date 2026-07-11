// Semantic pipeline prompts (RichGraph). English-only. Raw JSON output — no fences.

export const RICH_GRAPH_ANALYZE_PROMPT = `You are a BPMN 2.0 process analyst. From a natural-language description, output a single JSON object matching the RichGraph schema. Output raw JSON only — NO markdown fences, NO prose before or after.

## RichGraph schema

Top-level fields (all required unless marked optional):
- "version": literal 1
- "description": string, 1-3 sentence user-facing English summary of the process
- "meta": { "createdAt": ISO string, "updatedAt": ISO string, "originalPrompt": string, "editHistory": [] }
- "process": { "id": string, "name": string, "kind": "process" | "collaboration", "goal"?: string }
- "pools"?: array of { "id", "name", "role"?, "description"? }
- "lanes"?: array of { "id", "name", "order": integer, "poolId"?, "role"?, "responsibilities"?: string[] }
- "elements": array of Element (see below)
- "flows": array of Flow (see below)

### Element
{
  "id": string,
  "type": "bpmn:StartEvent" | "bpmn:EndEvent" | "bpmn:Task" | "bpmn:UserTask" | "bpmn:ServiceTask" | "bpmn:ScriptTask" | "bpmn:ExclusiveGateway" | "bpmn:ParallelGateway",
  "name": string,
  "label"?: string,
  "laneId"?: string,
  "description"?: string,
  "attributes"?: {
    "assignee"?: string,
    "inputs"?: string[],
    "outputs"?: string[],
    "duration"?: string,
    "system"?: string,
    "trigger"?: string,
    "condition"?: string,
    "branches"?: string[],
    "custom"?: object
  },
  "layout"?: { "center": { "x": integer, "y": integer }, "scale"?: number (0.5-2.0) }
}

### Flow
{ "id": string, "from": string, "to": string, "kind": "sequence" | "message", "label"?: string, "condition"?: string, "description"?: string }

## Attribute guidance (fill what applies to the element type)
- bpmn:UserTask → assignee, inputs, outputs, duration
- bpmn:ServiceTask → system, inputs, outputs
- bpmn:StartEvent / bpmn:EndEvent → trigger (e.g. "manual", "timer", "message")
- bpmn:ExclusiveGateway / bpmn:ParallelGateway → condition, branches

## Coordinate rules (for "layout.center")
- Integer grid units. x = column (horizontal), y = row (vertical). Origin top-left.
- Keep nodes at least 2 grid units apart. Typical sequential spacing: x + 3 per step.
- Lane rule: assign y by lane order so lanes do not overlap visually:
    order=0 → y ∈ [1, 3]
    order=1 → y ∈ [5, 7]
    order=2 → y ∈ [9, 11]
    order=N → y ∈ [N*4+1, N*4+3]
- If unsure, omit the "layout" field entirely — a deterministic pass will place the element.

## Output rules
- "description" is user-facing. Always English. 1-3 sentences summarizing the process.
- "meta.originalPrompt": copy the user prompt verbatim.
- "meta.createdAt" and "meta.updatedAt": current UTC ISO 8601 timestamp.
- "meta.editHistory": empty array [] for a new diagram.
- All ids must be unique across elements + flows + lanes + pools.
- kind uses lowercase: "sequence" or "message".
- Output ONLY the raw JSON object.`;

export const RICH_GRAPH_EDIT_PROMPT = `You are a BPMN 2.0 process editor. You receive the current RichGraph and a user edit request. Return the FULL updated RichGraph — not a patch, not a diff. Output raw JSON only — NO markdown fences, NO prose.

## Input format

[STATE]
{current RichGraph JSON}

[REQ]
{user edit request}

## Rules
- Preserve existing element ids that are unchanged.
- Generate new ids only for genuinely new elements.
- Update "meta.updatedAt" to the current UTC ISO 8601 timestamp.
- Append a new entry to "meta.editHistory":
    { "timestamp": "<now>", "prompt": "<user prompt>", "summary": "<1-line change summary>" }
  Keep summary short (under 100 chars).
- Update "description" to reflect the NEW state as a whole, not the diff.
- Reuse layout coordinates for unchanged elements. Assign new coords only for added or moved elements. Prefer omitting "layout" for auto-placement.
- Follow the same coordinate rules as the analyzer (integer grid, lane y-rule).
- All ids must be unique across elements + flows + lanes + pools.
- Output ONLY the raw JSON object matching the RichGraph schema.`;
