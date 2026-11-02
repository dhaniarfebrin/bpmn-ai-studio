# Camunda smoke deploy for DMN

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
