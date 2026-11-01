// Deploys the generated DMN smoke fixtures to Camunda 7 (localhost:18080), evaluates each decision, starts the process
// that calls it and checks that the result variable reaches the process. A fixture the engine rejects is reported,
// then the .dmn is deployed alone to show which file the engine refused.
//
//   bun scripts/smoke/c7-run.ts <fixturesDir> <resultsFile>      (fixturesDir from gen-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c7-run.ts <fixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C7_URL ?? 'http://localhost:18080/engine-rest';
const manifest = (JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Item[]).filter((item) => item.target === 'c7');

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

interface ErrorBody {
  message?: unknown;
}
interface Definition {
  id?: string;
  key?: string;
  historyTimeToLive?: unknown;
}
interface Deployment extends ErrorBody {
  deployedDecisionDefinitions?: Record<string, Definition>;
  deployedProcessDefinitions?: Record<string, Definition>;
}
interface Variable {
  type?: string;
  valueInfo?: { objectTypeName?: string };
}

async function call<T = ErrorBody>(method: string, url: string, body?: BodyInit, headers: Record<string, string> = {}) {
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
const post = <T = ErrorBody>(url: string, payload: unknown) => call<T>('POST', url, JSON.stringify(payload), { 'content-type': 'application/json' });

function deployForm(name: string, files: string[]) {
  const form = new FormData();
  form.append('deployment-name', name);
  form.append('deployment-source', 'bpmnstudio-smoke');
  // One form part per file, each with its own part name: parts that share a name replace each other.
  for (const file of files) form.append(path.basename(file), new Blob([readFileSync(file)], { type: 'text/xml' }), path.basename(file));
  return form;
}

// A result variable as the test compares it: a typed value unwrapped, a JSON string parsed.
function plain(value: unknown): unknown {
  let v = value && typeof value === 'object' && 'value' in value ? value.value : value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      // a plain string
    }
  }
  return v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const results: Record<string, unknown>[] = [];
for (const item of manifest) {
  const dmn = path.join(dir, 'c7', `${item.key}.dmn`);
  const bpmn = path.join(dir, 'c7', `${item.key}.bpmn`);
  const record: Record<string, unknown> = { key: item.key, hitPolicy: item.hitPolicy, aggregation: item.aggregation };
  const dep = await call<Deployment>('POST', '/deployment/create', deployForm(item.key, [dmn, bpmn]));
  record.deployStatus = dep.status;
  if (dep.status !== 200) {
    record.deployError = String(dep.body?.message ?? dep.body).slice(0, 300);
    const alone = await call('POST', '/deployment/create', deployForm(`${item.key}-dmn-only`, [dmn]));
    record.dmnOnlyStatus = alone.status;
    if (alone.status !== 200) record.dmnOnlyError = String(alone.body?.message ?? alone.body).slice(0, 300);
    results.push(record);
    continue;
  }
  const decisionDefinition = Object.values(dep.body.deployedDecisionDefinitions ?? {})[0];
  const processDefinition = Object.values(dep.body.deployedProcessDefinitions ?? {})[0];
  record.decisionKey = decisionDefinition?.key;
  record.historyTimeToLive = decisionDefinition?.historyTimeToLive;
  const evaluated = await post<Record<string, unknown>[]>(`/decision-definition/key/${item.decisionId}/evaluate`, {
    variables: { amount: { value: item.amount, type: 'Integer' } },
  });
  record.evalStatus = evaluated.status;
  record.evalResult = evaluated.status === 200 ? evaluated.body.map((row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)]))) : String((evaluated.body as ErrorBody)?.message ?? evaluated.body).slice(0, 300);
  const started = await post<ErrorBody & { id?: string }>(`/process-definition/${processDefinition.id}/start`, {
    variables: { amount: { value: item.amount, type: 'Integer' } },
    withVariablesInReturn: true,
  });
  record.startStatus = started.status;
  if (started.status !== 200) {
    record.startError = String(started.body?.message ?? started.body).slice(0, 300);
    results.push(record);
    continue;
  }
  const instanceId = started.body.id as string;
  const history = await call<ErrorBody & { state?: string }>('GET', `/history/process-instance/${instanceId}`);
  record.instanceState = history.body?.state;
  const incidents = await call<{ incidentMessage?: unknown }[]>('GET', `/history/incident?processInstanceId=${instanceId}`);
  record.incidents = incidents.body.map((i) => i.incidentMessage);
  // The result variable as the process holds it. The history (deserialised) gives a list or a map as JSON, where the
  // start response would give the Java-serialised bytes.
  const vars = await call<Variable[]>('GET', `/history/variable-instance?processInstanceId=${instanceId}&variableName=${item.resultVariable}`);
  const variable = vars.body[0];
  record.resultType = variable?.type;
  record.resultJavaType = variable?.valueInfo?.objectTypeName;
  record.resultVariable = item.resultVariable;
  record.resultValue = plain(variable);
  record.expected = item.expect;
  record.resultOk = same(record.resultValue, item.expect);
  results.push(record);
}
writeFileSync(resultsFile, JSON.stringify(results, null, 1));
for (const r of results) {
  const line = r.deployStatus !== 200
    ? `DEPLOY ${r.deployStatus} (dmn alone: ${r.dmnOnlyStatus}) ${r.deployError ?? ''}`
    : `deploy 200 httl=${r.historyTimeToLive} eval=${r.evalStatus} ${JSON.stringify(r.evalResult)} start=${r.startStatus} state=${r.instanceState} ${r.resultVariable}(${r.resultJavaType ?? r.resultType})=${JSON.stringify(r.resultValue)} expected=${JSON.stringify(r.expected)} ${r.resultOk ? 'OK' : 'MISMATCH'} incidents=${JSON.stringify(r.incidents)}`;
  console.log(`${String(r.key).padEnd(18)} ${String(r.hitPolicy).padEnd(13)} ${line}`);
}
