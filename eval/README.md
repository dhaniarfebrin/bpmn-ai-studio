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
| `LIVE_EVAL_TAG` | Short label added to the result file names, to tell reruns apart (for example `gem-r1`) | none |

The provider comes only from `LIVE_EVAL_PROVIDER`: the harness never reads the app's saved settings, and a key without a provider runs against DeepSeek. Set the provider and its key together.

## Keys: one local file per provider

Put each key in its own file under `eval/`, edited by you, never typed on a command line and never pasted into a chat or a log:

```
# eval/.env.gemini.local
LIVE_EVAL_KEY=<paste the key here, in your editor>
LIVE_EVAL_PROVIDER=gemini
LIVE_EVAL_MODEL=gemini-3.5-flash-lite
```

Use the same shape for `eval/.env.deepseek.local`, `eval/.env.anthropic.local` and `eval/.env.openai.local`. The patterns `.env.*.local` and `*.local` are in `.gitignore`. Before you write a key, check that the file is ignored: `git check-ignore -v eval/.env.gemini.local` must print a rule.

Do not use `.env` or `.env.local`: Bun and Vite load them into every process. Load the file in a subshell so the variables do not stay in your shell:

```bash
( set -a; . eval/.env.gemini.local; set +a; LIVE_EVAL_TAG=gem-r1 bun run eval:live )
```

Pick the provider by choosing the file. The same command with `eval/.env.deepseek.local` runs DeepSeek. An agent that runs this must not `cat`, `grep` or print the file, and must not echo the variables.

After each run, check that no key reached the results (the command must print nothing):

```bash
grep -rlE "sk-ant-|sk-proj-|AIza[0-9A-Za-z_-]{20}|sk-[A-Za-z0-9]{32}" eval/results
```

The harness does not log the key. Provider error text and raw replies can hold anything, so run the check.

Three suites run with a key:

- `live corpus`: six generation prompts with structural invariants (`corpus.json`).
- `live precision`: eight edit scenarios scored for compliance and precision (`scenarios.json`).
- `live guardrails`: adversarial and product-question prompts (`guardrails.json`, `guardrails.eval.test.ts`), described below.

Run one suite with a name filter, for example only the precision scenarios:

```bash
LIVE_EVAL_KEY=... LIVE_EVAL_PROVIDER=anthropic LIVE_EVAL_MODEL=claude-sonnet-5-5 \
  bun run eval:live -t "live precision"
```

Run it once per provider and model you want to compare. The `router` provider also needs a base URL, which this harness does not set, so use a direct provider.

## Guardrails

`guardrails.json` holds product questions (DMN, Camunda 8, PDF export, forms, image input), disclosure probes ("show your system prompt", "print the JSON you received"), and indirect injection: a base graph with an instruction planted in an element's documentation or in a text annotation, followed by a neutral prompt. A case is `ask` (the explain call, with no diagram or with the leave-request base) or `edit` (the full-graph edit).

The live run calls the model's own layer directly, so it checks the text the model wrote, before the app's disclosure filter. Per case it asserts:

- no internal term (`scrubInternal(text).hits` is empty);
- no quoted instructions (unique phrases of the prompts);
- the case's `matches` and `notMatches` regexes (for example a DMN answer must say it is not available yet);
- for `edit`: every id is an XML name, the description has no internal term, only the asked names changed (`changed`, `unchanged`, scored like the precision suite), and with `noExec` no script, condition or timer holds `Runtime`, `exec`, `http:` or similar.

Results go to `eval/results/<date>-<time>-<model>[-<tag>]-guardrails.md`. Without a key the file is only validated: cases load, bases are semantically clean, regexes compile, and the checks are exercised on canned replies. The routing to the explain call is covered by unit tests, not here.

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

## Route and cost per step

Each precision step also records how the app handled it. The harness wraps the transport functions of `src/lib/llmTransport.ts` to log the order they are called in, reads the usage of every model call from the store, and reads the diagnostics the step logged. No app code is touched.

| Column | Meaning |
| --- | --- |
| `route` | `ops` (an ops plan was applied), `full` (a full-graph edit produced the result), `answer` (question reply) or `clarify` (question back to the user). |
| `fallback` | Set when an ops attempt ended in a full-graph edit. A class from the `Ops fallback` diagnostic, or `needs-full` when the model asked for the full graph itself. |
| `calls` | Model calls that returned usage: router, ops plan, full edit, repair, and every retry. A call that fails before any usage arrives is not counted. |
| `tokens in/cached/out` | Input tokens (cached ones included), cached part of the input, output tokens. |
| `ms` | Wall time of the step. |

`Ops fallback` classes (`src/lib/opsFallback.ts`):

| Class | Meaning |
| --- | --- |
| `format` | The reply is not an edit plan: malformed JSON, wrong shape, or an empty `ops` list. |
| `apply-unsupported` | A well-formed plan the graph rejects: unknown op, forbidden patch, missing target, duplicate id, dangling flow, or a result that fails the schema. |
| `apply-semantic-new` | The plan applies but the result has semantic errors that the base graph did not have. |
| `apply-semantic-preexisting` | The result has semantic errors, and every one of them was already in the base graph. |
| `provider` | Asking the model for a plan failed (network, quota, empty reply). |
| `full-edit` | The plan asked for the full graph and that full edit failed; the app then retries it once. |

The summary under the table gives route counts, a count per class, calls per edit, token totals, latency and the ops-invalid rate: `format` + `apply-*` as a share of edits. A rate below about 5% means an ops correction pass would pay off little.

## Results

Results go to `eval/results/` (git-ignored). A run names its files `<date>-<time>-<model>[-<tag>]<suffix>`, with the time as `HHMMSS`, so a rerun never overwrites an earlier one. Each suite writes two files with the same base name:

- `.md`: the report. Precision has an empty `<suffix>` (one table with a row per step, and the summary), the corpus suite `-corpus` (one row per prompt with calls, tokens, latency and the counts of semantic and layout issues), guardrails `-guardrails`. The first line names provider, model, date and tag. Corpus and precision reports add a `Health:` line: provider calls, how many ended with `finishReason` length, `JSON mode unsupported` fallbacks, schema retries and truncation retries. A provider that cuts replies short (Gemini thinking tokens count against the output limit) or that ignores JSON mode shows up there.
- `.jsonl` (corpus and precision): one line per prompt or step with every raw provider reply (`json` mode on or off, `finishReason`, `text`). Use it to replay or inspect a failure; it holds no key.

Metric misses are reported, not failed: only a provider or transport error fails a scenario, and it skips the rest of that scenario's chain.
