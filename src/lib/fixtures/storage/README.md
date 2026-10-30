# Storage fixtures

Graphs as older releases stored them, to test the load-time migrations.

- `v0.3.1.json`: the localStorage of a v0.3.1 browser (storage v1).
- `v0.4.0-graphs.json`: 30 `RichGraph`s as v0.4.0 (`bbf9404`) stored them, keyed by source file. In them the
  message, signal, error and escalation roots sit in `definitions.roots`, and references, documentation,
  script, the default flow of an activity, `isInterrupting` and the event-based gateway flags sit in `ext`.
  Used by `src/lib/migrateOwnedFields.test.ts` and `src/lib/storageOwnedFields.test.ts`.
- `v0.4.0-standard-fields-{c7,c8}.bpmn`: hand-written source of two of those graphs. No Camunda fixture holds
  documentation, an activity default, a send/receive task or message flow reference, or event-based gateway
  flags, so this file has all of them (plus a documentation that cannot be a plain description and a second
  process's documentation).

## How `v0.4.0-graphs.json` was made

The graphs are the output of the v0.4.0 importer, not edited by hand:

1. `git worktree add --detach /tmp/v040 bbf9404`, and link this repo's `node_modules` into it.
2. A script next to the worktree imports every file of `src/lib/fixtures/camunda/{c7,c8}/*.bpmn` and the two
   `v0.4.0-standard-fields-*.bpmn` files with `importBpmnXml` from `/tmp/v040/src/lib/bpmnImport`
   (`tsx script.mts`) and writes `{ "<c7|c8>/<file>": graph }` with `JSON.stringify(..., null, 1)`.
   The camunda files are the ones in this repo at the time (unchanged since v0.4.0); the importer is v0.4.0's.
3. `git worktree remove /tmp/v040`.

Regenerate only if a fixture file changes; the graphs must keep coming from the v0.4.0 importer.
