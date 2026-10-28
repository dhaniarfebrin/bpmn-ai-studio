# Live eval

Manual, key-gated checks against a real provider. Never part of `bun run test` or CI.

## Run

```bash
LIVE_EVAL_KEY=<api key> LIVE_EVAL_PROVIDER=<provider> LIVE_EVAL_MODEL=<model> bun run eval:live
```

| Variable | Meaning | Default |
| --- | --- | --- |
| `LIVE_EVAL_KEY` | Provider API key. Read from the environment only, never logged. | none: no key means dry run |
| `LIVE_EVAL_PROVIDER` | `openai`, `anthropic`, `gemini`, `deepseek` or `router` | `deepseek` |
| `LIVE_EVAL_MODEL` | Model id | the provider's default model |

Two suites run with a key:

- `live corpus`: six generation prompts with structural invariants (`corpus.json`).
- `live precision`: eight edit scenarios scored for compliance and precision (`scenarios.json`).

Run one suite with a name filter, for example only the precision scenarios:

```bash
LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=anthropic LIVE_EVAL_MODEL=claude-sonnet-4-5 \
  bun run eval:live -t "live precision"
```

Run it once per provider and model you want to compare. The `router` provider also needs a base URL, which this harness does not set, so use a direct provider.

## Dry run (no key)

`bun run eval:live` without `LIVE_EVAL_KEY` calls no provider. It loads and validates every scenario, renders both base graphs, and scores each scenario against an untouched graph. Use it after editing `scenarios.json` or `bases.json`.

## Key-free unit tests

The scoring code has its own tests in `src/lib/evalPrecision.test.ts`. They run in `bun run test`. They also validate the shipped `scenarios.json` and `bases.json`.

## Precision scenarios

Each scenario starts from a fixed base graph for its locale (`bases.json`: a leave request in one pool with three lanes, in English and Indonesian). A step sends one prompt through the app's own edit routing (`runModel`: question check, ops plan, full-graph fallback, repair pass). The graph a step returns is the base of the next step. The app's freeze guard and canvas apply are not involved, so this measures the model, not the app.

Scenario shape:

```json
{ "id": "...", "locale": "en", "steps": [
  { "prompt": "...", "expect": { "changed": [], "unchanged": [], "pools": [], "lanes": [] } }
] }
```

Names are matched case-insensitively, ignoring punctuation.

| Field | Meaning |
| --- | --- |
| `changed` | Names the step must touch: an element or container added, removed, renamed, retyped or moved to another lane. A rename lists both the old and the new name. |
| `pools`, `lanes` | Names that must exist after the step. They are also allowed to change. |
| `unchanged` | Names that must not be touched. Exact match, and it wins over a loose `changed` match. |

A name in `changed`, `pools` or `lanes` matches loosely: equal, or one contains the other when the shorter has four or more characters. `unchanged` matches exactly.

Only elements, lanes and pools are compared. Flows, descriptions, layout and ids are not: a model that returns the same names under new ids is not penalized.

Metrics per step:

- `compliance`: expected names found, as `met/expected`.
- `precision`: touched names that are allowed, as `clean/touched`. Anything touched that is not in `changed`, `pools` or `lanes`, or that is in `unchanged`, counts against it.
- `ok`: every expected name found and nothing unexpected touched.

A step that asks a question expects no change at all, so any touched name fails it. The `via` column shows `answer` when the app replied in text, `clarify` when it asked a question back (scored against the unchanged graph) and `graph` when it edited.

Known gap: a move step checks that the element changed, not that it landed in the named lane.

## Results

Each run writes `eval/results/<date>-<model>.md` (git-ignored), one table with a row per step. A second run with the same model on the same day overwrites the file. Metric misses are reported, not failed: only a provider or transport error fails a scenario, and it skips the rest of that scenario's chain.
