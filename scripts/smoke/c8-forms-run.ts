// Deploys each forms-export pair (BPMN + .form in ONE deployment) to Camunda 8 (localhost:18088), starts the process,
// finds its user task and checks the engine resolves the linked form: the deployment lists the form with our formId and
// `/user-tasks/{key}/form` returns the form we wrote. Completes the task. Exit code 1 when any check fails.
//
//   bun scripts/smoke/c8-forms-run.ts <formsFixturesDir> <resultsFile>     (from gen-forms-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c8-forms-run.ts <formsFixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C8_URL ?? 'http://localhost:18088/v2';

interface Item { key: string; target: string; processId: string; taskId: string; formId: string; formFile: string; bpmnFile: string }
interface Check { name: string; actual: unknown; expected: unknown; ok: boolean }
const manifest = (JSON.parse(readFileSync(path.join(dir, 'forms-manifest.json'), 'utf8')) as Item[]).filter((i) => i.target === 'c8');

async function call<T = unknown>(method: string, url: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + url, { method, body, headers });
  const text = await res.text();
  let json: unknown = text;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: json as T, text };
}
const post = <T = unknown>(url: string, payload: unknown) => call<T>('POST', url, JSON.stringify(payload), { 'content-type': 'application/json' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const results: { key: string; ok: boolean; error?: string; checks: Check[]; formResponse?: string }[] = [];
for (const item of manifest) {
  const checks: Check[] = [];
  const check = (name: string, actual: unknown, expected: unknown) => checks.push({ name, actual, expected, ok: same(actual, expected) });
  let error: string | undefined;
  let formResponse: string | undefined;
  try {
    const form = new FormData();
    form.append('resources', new Blob([readFileSync(path.join(dir, 'c8', item.bpmnFile))], { type: 'text/xml' }), item.bpmnFile);
    form.append('resources', new Blob([readFileSync(path.join(dir, 'c8', `${item.key}.${item.formFile}`))], { type: 'application/json' }), item.formFile);
    type Deployed = { processDefinition?: { processDefinitionId: string }; form?: { formId: string } };
    const dep = await call<{ deployments: Deployed[] }>('POST', '/deployments', form);
    check('deploy status', dep.status, 200);
    if (dep.status !== 200) throw new Error(`deploy: ${dep.text.slice(0, 300)}`);
    const deployments = dep.body.deployments;
    check('deployment lists the form', deployments.map((d) => d.form?.formId).find(Boolean), item.formId);
    const processDefinitionId = deployments.map((d) => d.processDefinition?.processDefinitionId).find(Boolean) as string;
    const started = await post<{ processInstanceKey: string | number }>('/process-instances', { processDefinitionId, variables: {} });
    check('start status', started.status, 200);
    const instanceKey = String(started.body.processInstanceKey);
    let task: { userTaskKey: string } | undefined;
    for (let i = 0; i < 60 && !task; i++) {
      const res = await post<{ items?: { userTaskKey: string }[] }>('/user-tasks/search', { filter: { processInstanceKey: instanceKey } });
      if (res.status === 200 && res.body.items?.length) task = res.body.items[0];
      else await sleep(500);
    }
    if (!task) throw new Error('no user task appeared');
    const linked = await call<{ schema?: string | { id?: string; components?: unknown[] } }>('GET', `/user-tasks/${task.userTaskKey}/form`);
    formResponse = linked.text.slice(0, 200);
    check('task form status', linked.status, 200);
    const raw = linked.body?.schema;
    const schemaValue = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { id?: string; components?: unknown[] } | undefined;
    check('task form id', schemaValue?.id, item.formId);
    check('task form components', Array.isArray(schemaValue?.components) && schemaValue.components.length > 10, true);
    const done = await post(`/user-tasks/${task.userTaskKey}/completion`, { variables: {} });
    check('complete status', done.status, 204);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  results.push({ key: item.key, ok: !error && checks.every((c) => c.ok), error, checks, formResponse });
}
writeFileSync(resultsFile, JSON.stringify(results, null, 1));
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} c8/${r.key}${r.error ? ` (${r.error})` : ''}`);
  for (const c of r.checks.filter((x) => !x.ok)) console.log(`   ${c.name}: got ${JSON.stringify(c.actual)}, wanted ${JSON.stringify(c.expected)}`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
