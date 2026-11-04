# Camunda smoke deploy: DMN and the properties panel

Not part of CI. Needs Docker with the images `camunda/camunda-bpm-platform:run-7.22.0` and `camunda/camunda:8.8.5` already
pulled. The scripts only start, and only remove, containers named `bpmnstudio-smoke-*`.

```sh
OUT=/tmp/bpmnstudio-smoke-run
# 1. Fixtures, headless, no model call: canned ops -> dmnApply -> .dmn, and a process with a linked Business Rule Task.
bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-fixtures.ts $OUT
bun run validate:dmn $OUT && bun run validate:bpmn $OUT
# 2. Camunda 7 (:18080)
scripts/smoke/run-c7.sh && bun scripts/smoke/c7-run.ts $OUT $OUT/c7-results.json
# 3. Camunda 8 (:18088; REST reads work because secondary storage is H2)
scripts/smoke/run-c8.sh && bun scripts/smoke/c8-run.ts $OUT $OUT/c8-results.json
# 4. Clean up
scripts/smoke/stop.sh
```

One fixture per hit policy per engine. `*Ov` fixtures give the output `values` through the app's own ops (written as `outputValues`);
`*OvPartial` fixtures return a value that the list leaves out. The result variable is the app's default: the output name,
or the decision name when the table has several outputs.
Each result line says: deploy status, the decision evaluated alone, the process started with `amount = 5000`, and whether
the result variable reached the process with the expected value. Expect on Camunda 7: PRIORITY and OUTPUT ORDER refuse to
deploy (the app warns `c7-hit-policy-unsupported`). Camunda 8 deploys all of them; PRIORITY and OUTPUT ORDER without
`outputValues` evaluate in rule order (the app warns `hit-policy-no-output-values`).

## Properties panel (engine values)

Same containers and ports. The fixtures carry real engine values the way the panel writes them, go through
`fillPlaceholders` and `buildDiagramXml`, and must be lint-clean (`lintDefinitions`, no issue of any level) before they
are written. `gen-engine-fixtures.ts` exits 1 if any is not, so nothing dirty gets deployed.

```sh
OUT=/tmp/bpmnstudio-smoke-engine
bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-engine-fixtures.ts $OUT
bun run validate:bpmn $OUT
scripts/smoke/run-c7.sh && bun scripts/smoke/c7-engine-run.ts $OUT $OUT/c7-results.json
scripts/smoke/run-c8.sh && bun scripts/smoke/c8-engine-run.ts $OUT $OUT/c8-results.json
scripts/smoke/stop.sh
```

Each run script exits 1 when a check fails; the results JSON lists every check with actual and expected value.

| Engine | Fixture | What it proves |
| --- | --- | --- |
| C7 | `external` | topic, `asyncBefore`, input mapping (`doubled = 10`), output variable (`out = paid`), execution listener expression (`l = 1`), history time to live (30) |
| C7 | `usertask` | assignee `demo` reaches the task; the task completes |
| C7 | `placeholders` | a diagram with only the app's placeholders deploys, runs to the user task and completes |
| C8 | `job` | job type, retries (3), task header, input mapping on the activated job, output mapping after completion |
| C8 | `usertask` | Zeebe user task with assignee `demo` and group `ops`; completes through `/v2/user-tasks` |
| C8 | `usertaskPlaceholder` | a user task with only `zeebe:userTask` and the `externalReference` form placeholder deploys and completes |
| C8 | `message` | message correlation key `=orderId`; a published message ends the instance and its variable arrives |

C8 reads (`/v2/user-tasks/search`, `/v2/process-instances/{key}`) need the RDBMS exporter, which `run-c8.sh` names
explicitly (`ZEEBE_BROKER_EXPORTERS_RDBMS_CLASSNAME`); without it H2 stays empty and every search returns no items.

## Forms export (BPMN + forms zip)

Proves the pair the **BPMN + forms (.zip)** export makes deploys together and the engine finds the form. It takes the
user-task diagrams of the engine smoke above, builds a form for each task, runs the export's own two steps
(`linkFormsInXml`, `toFormJs`) and deploys the `.bpmn` and the `.form` in one deployment.

```sh
OUT=/tmp/bpmnstudio-smoke-engine; FORMS=/tmp/bpmnstudio-smoke-forms
bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-engine-fixtures.ts $OUT
bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-forms-fixtures.ts $OUT $FORMS
scripts/smoke/run-c7.sh && bun scripts/smoke/c7-forms-run.ts $FORMS $FORMS/c7-results.json
scripts/smoke/run-c8.sh && bun scripts/smoke/c8-forms-run.ts $FORMS $FORMS/c8-results.json
scripts/smoke/stop.sh
```

| Engine | Fixture | What it proves |
| --- | --- | --- |
| C7 | `usertask` | `camunda:formRef` + binding `latest` resolve: `/task/{id}/form` names the reference, `/task/{id}/deployed-form` returns our form JSON; the task completes |
| C8 | `usertask` | `zeebe:formDefinition formId` resolves: the deployment lists the form and `/user-tasks/{key}/form` returns it; the task completes |
| C8 | `usertaskPlaceholder` | the placeholder `externalReference` is replaced by the form link and resolves the same way |

Result of 2026-11-04: all three pass on Camunda 7.22.0 and 8.8.5 (a form with 11 fields plus a title and a submit button: text, email, number,
currency, date, checkbox, select, radio, checklist, a condition, a note). It proves deploy and lookup,
not how the Tasklist renders the form.

## Scope and limits

Seven engine diagrams and one DMN fixture per hit policy are what is proven against a real engine; a clean result is not a promise that every diagram deploys ([KNOWN-ISSUES.md](../../KNOWN-ISSUES.md) #23 and #24). Camunda 8.6 (the oldest version the app checks for) is not covered. The smoke is run by hand and is not part of CI; the main README lists it under [Testing](../../README.md#testing).
