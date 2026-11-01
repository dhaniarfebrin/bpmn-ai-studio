// Deploys the generated DMN smoke fixtures to Camunda 8 (localhost:18088), evaluates each decision, runs the process that
// calls it to the end (awaitCompletion) and checks that the result variable reaches the process. A fixture the
// engine rejects is reported, then the .dmn is deployed alone to show which file the engine refused.
//
//   bun scripts/smoke/c8-run.ts <fixturesDir> <resultsFile>      (fixturesDir from gen-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c8-run.ts <fixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C8_URL ?? 'http://localhost:18088/v2';

interface Item {
  key: string;
  target: string;
  decisionId: string;
  hitPolicy: string;
  aggregation?: string;
  resultVariable: string;
  amount: number;
  expect: unknown;
}
const manifest = (JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Item[]).filter((item) => item.target === 'c8');

interface Deployments {
  deployments: { processDefinition?: { processDefinitionId: string } }[];
}
interface Evaluation {
  output?: unknown;
}
interface Instance {
  variables?: Record<string, unknown>;
}

async function call<T = unknown>(method: string, url: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + url, { method, body, headers });
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: json as T };
}
const post = <T = unknown>(url: string, payload: unknown) => call<T>('POST', url, JSON.stringify(payload), { 'content-type': 'application/json' });
const errorText = (body: unknown) => {
  const error = body as { detail?: unknown; message?: unknown } | null | undefined;
  return String(error?.detail ?? error?.message ?? body).slice(0, 300);
};

function deployForm(files: string[]) {
  const form = new FormData();
  for (const file of files) form.append('resources', new Blob([readFileSync(file)], { type: 'text/xml' }), path.basename(file));
  return form;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const results: Record<string, unknown>[] = [];
for (const item of manifest) {
  const dmn = path.join(dir, 'c8', `${item.key}.dmn`);
  const bpmn = path.join(dir, 'c8', `${item.key}.bpmn`);
  const record: Record<string, unknown> = { key: item.key, hitPolicy: item.hitPolicy, aggregation: item.aggregation };
  const dep = await call<Deployments>('POST', '/deployments', deployForm([dmn, bpmn]));
  record.deployStatus = dep.status;
  if (dep.status !== 200) {
    record.deployError = errorText(dep.body);
    const alone = await call('POST', '/deployments', deployForm([dmn]));
    record.dmnOnlyStatus = alone.status;
    if (alone.status !== 200) record.dmnOnlyError = errorText(alone.body);
    results.push(record);
    continue;
  }
  const processDefinition = dep.body.deployments.map((d) => d.processDefinition).find(Boolean) as { processDefinitionId: string };
  const evaluated = await post<Evaluation>('/decision-definitions/evaluation', { decisionDefinitionId: item.decisionId, variables: { amount: item.amount } });
  record.evalStatus = evaluated.status;
  record.evalOutput = evaluated.status === 200 ? evaluated.body.output : errorText(evaluated.body);
  const created = await post<Instance>('/process-instances', {
    processDefinitionId: processDefinition.processDefinitionId,
    variables: { amount: item.amount },
    awaitCompletion: true,
    requestTimeout: 20000,
  });
  record.startStatus = created.status;
  if (created.status !== 200) {
    record.startError = errorText(created.body);
    results.push(record);
    continue;
  }
  record.resultVariable = item.resultVariable;
  record.resultValue = created.body.variables?.[item.resultVariable];
  record.expected = item.expect;
  record.resultOk = same(record.resultValue, item.expect);
  results.push(record);
}
writeFileSync(resultsFile, JSON.stringify(results, null, 1));
for (const r of results) {
  const line = r.deployStatus !== 200
    ? `DEPLOY ${r.deployStatus} (dmn alone: ${r.dmnOnlyStatus}) ${r.deployError ?? ''}`
    : `deploy 200 eval=${r.evalStatus} ${JSON.stringify(r.evalOutput)} start=${r.startStatus} ${r.startError ?? ''} ${r.resultVariable}=${JSON.stringify(r.resultValue)} expected=${JSON.stringify(r.expected)} ${r.resultOk ? 'OK' : 'MISMATCH'}`;
  console.log(`${String(r.key).padEnd(18)} ${String(r.hitPolicy).padEnd(13)} ${line}`);
}
