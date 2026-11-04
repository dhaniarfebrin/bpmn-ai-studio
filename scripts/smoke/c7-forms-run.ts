// Deploys each forms-export pair (BPMN + .form in ONE deployment, as the zip is meant to be deployed) to Camunda 7
// (localhost:18080), starts the process and checks the engine resolves the task's form: `/task/{id}/form` names the
// Camunda Forms reference and `/task/{id}/deployed-form` returns the form JSON we wrote. Completes the task. Exit code 1
// when any check fails.
//
//   bun scripts/smoke/c7-forms-run.ts <formsFixturesDir> <resultsFile>     (from gen-forms-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c7-forms-run.ts <formsFixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C7_URL ?? 'http://localhost:18080/engine-rest';

interface Item { key: string; target: string; processId: string; taskId: string; formId: string; formFile: string; bpmnFile: string }
interface Check { name: string; actual: unknown; expected: unknown; ok: boolean }
const manifest = (JSON.parse(readFileSync(path.join(dir, 'forms-manifest.json'), 'utf8')) as Item[]).filter((i) => i.target === 'c7');

async function call<T = unknown>(method: string, url: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + url, { method, body, headers });
  const text = await res.text();
  let json: unknown = text;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: json as T, text };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const results: { key: string; ok: boolean; error?: string; checks: Check[]; deployed?: unknown }[] = [];
for (const item of manifest) {
  const checks: Check[] = [];
  const check = (name: string, actual: unknown, expected: unknown) => checks.push({ name, actual, expected, ok: same(actual, expected) });
  let error: string | undefined;
  try {
    const form = new FormData();
    form.append('deployment-name', `forms-${item.key}`);
    form.append('deployment-source', 'bpmnstudio-smoke');
    form.append(item.bpmnFile, new Blob([readFileSync(path.join(dir, 'c7', item.bpmnFile))], { type: 'text/xml' }), item.bpmnFile);
    form.append(item.formFile, new Blob([readFileSync(path.join(dir, 'c7', `${item.key}.${item.formFile}`))], { type: 'application/json' }), item.formFile);
    const dep = await call<{ deployedProcessDefinitions?: Record<string, { id: string }> }>('POST', '/deployment/create', form);
    check('deploy status', dep.status, 200);
    if (dep.status !== 200) throw new Error(`deploy: ${dep.text.slice(0, 300)}`);
    const definition = Object.values(dep.body.deployedProcessDefinitions ?? {})[0];
    const started = await call<{ id: string }>('POST', `/process-definition/${definition.id}/start`, JSON.stringify({ variables: {} }), { 'content-type': 'application/json' });
    check('start status', started.status, 200);
    let task: { id: string } | undefined;
    for (let i = 0; i < 40 && !task; i++) {
      const res = await call<{ id: string }[]>('GET', `/task?processInstanceId=${started.body.id}`);
      if (res.status === 200 && res.body.length > 0) task = res.body[0];
      else await sleep(500);
    }
    if (!task) throw new Error('no user task appeared');
    const info = await call<{ camundaFormRef?: { key?: string; binding?: string } }>('GET', `/task/${task.id}/form`);
    check('form reference key', info.body?.camundaFormRef?.key, item.formId);
    check('form reference binding', info.body?.camundaFormRef?.binding, 'latest');
    const deployed = await call<{ id?: string; type?: string; components?: { type: string }[] }>('GET', `/task/${task.id}/deployed-form`);
    check('deployed-form status', deployed.status, 200);
    const schema = deployed.body;
    check('deployed form id', schema?.id, item.formId);
    check('deployed form type', schema?.type, 'default');
    check('deployed form components', Array.isArray(schema?.components) && schema.components.length > 10, true);
    const done = await call('POST', `/task/${task.id}/complete`, JSON.stringify({ variables: {} }), { 'content-type': 'application/json' });
    check('complete status', done.status, 204);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  results.push({ key: item.key, ok: !error && checks.every((c) => c.ok), error, checks });
}
writeFileSync(resultsFile, JSON.stringify(results, null, 1));
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} c7/${r.key}${r.error ? ` (${r.error})` : ''}`);
  for (const c of r.checks.filter((x) => !x.ok)) console.log(`   ${c.name}: got ${JSON.stringify(c.actual)}, wanted ${JSON.stringify(c.expected)}`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
