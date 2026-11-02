// Deploys the generated engine smoke fixtures to Camunda 7 (localhost:18080), starts each process, works its task
// through REST (external task fetchAndLock + complete, or the task API) and checks the values the panel wrote reached
// the engine: the input mapping, the output variable, the execution listener variable, the assignee, the history
// time to live. Exit code 1 when any check fails.
//
//   bun scripts/smoke/c7-engine-run.ts <fixturesDir> <resultsFile>      (fixturesDir from gen-engine-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c7-engine-run.ts <fixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C7_URL ?? 'http://localhost:18080/engine-rest';

interface Expect {
  topic?: string;
  input?: Record<string, unknown>;
  completeWith?: Record<string, unknown>;
  output?: Record<string, unknown>;
  assignee?: string;
  historyTimeToLive?: number;
}
interface Item {
  key: string;
  target: string;
  scenario: string;
  processId: string;
  expect: Expect;
}
interface Check {
  name: string;
  actual: unknown;
  expected: unknown;
  ok: boolean;
}
interface Record_ {
  key: string;
  scenario: string;
  checks: Check[];
  ok?: boolean;
  error?: string;
  deployStatus?: number;
  deployError?: string;
  startStatus?: number;
  startError?: string;
  historyTimeToLive?: unknown;
}
interface ExternalTask {
  id: string;
  topicName?: string;
  variables?: Record<string, { value?: unknown }>;
}
const manifest = (JSON.parse(readFileSync(path.join(dir, 'engine-manifest.json'), 'utf8')) as Item[]).filter((item) => item.target === 'c7');

interface Body {
  message?: unknown;
  id?: string;
  state?: string;
  historyTimeToLive?: unknown;
  deployedProcessDefinitions?: Record<string, { id: string; historyTimeToLive?: unknown }>;
}

async function call<T = unknown>(method: string, url: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + url, { method, body, headers });
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON (a 204 has no body)
  }
  return { status: res.status, body: json as T };
}
const post = <T = unknown>(url: string, payload: unknown) => call<T>('POST', url, JSON.stringify(payload), { 'content-type': 'application/json' });
const errorText = (body: unknown) => String((body as Body | undefined)?.message ?? body).slice(0, 300);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (variable: { value?: unknown } | undefined) => variable?.value;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function until<T>(what: string, read: () => Promise<T | undefined>, seconds = 30): Promise<T> {
  for (let i = 0; i < seconds * 2; i++) {
    const value = await read();
    if (value !== undefined) return value;
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function deployForm(name: string, file: string) {
  const form = new FormData();
  form.append('deployment-name', name);
  form.append('deployment-source', 'bpmnstudio-smoke');
  form.append(path.basename(file), new Blob([readFileSync(file)], { type: 'text/xml' }), path.basename(file));
  return form;
}

async function runItem(item: Item, record: Record_, check: (name: string, actual: unknown, expected: unknown) => void) {
  const file = path.join(dir, 'c7', `${item.key}.bpmn`);
  const dep = await call<Body>('POST', '/deployment/create', deployForm(`engine-${item.key}`, file));
  record.deployStatus = dep.status;
  if (dep.status !== 200) {
    record.deployError = errorText(dep.body);
    return;
  }
  const definition = Object.values(dep.body.deployedProcessDefinitions ?? {})[0];
  record.historyTimeToLive = definition.historyTimeToLive;
  if (item.expect.historyTimeToLive !== undefined) check('historyTimeToLive', definition.historyTimeToLive, item.expect.historyTimeToLive);

  const started = await post<Body>(`/process-definition/${definition.id}/start`, { variables: { amount: { value: 5, type: 'Integer' } } });
  record.startStatus = started.status;
  if (started.status !== 200) {
    record.startError = errorText(started.body);
    return;
  }
  const instanceId = started.body.id as string;

  if (item.scenario === 'c7-external') {
    const topic = item.expect.topic ?? '';
    const input = item.expect.input ?? {};
    const locked = await until('the external task', async () => {
      const res = await post<ExternalTask[]>('/external-task/fetchAndLock', {
        workerId: 'smoke-worker',
        maxTasks: 1,
        topics: [{ topicName: topic, lockDuration: 30000, variables: Object.keys(input) }],
      });
      return res.status === 200 && res.body.length > 0 ? res.body[0] : undefined;
    });
    check('topic', locked.topicName, topic);
    for (const [name, value] of Object.entries(input)) check(`input ${name}`, plain(locked.variables?.[name]), value);
    const variables = Object.fromEntries(Object.entries(item.expect.completeWith ?? {}).map(([k, v]) => [k, { value: v, type: 'String' }]));
    const done = await post(`/external-task/${locked.id}/complete`, { workerId: 'smoke-worker', variables });
    check('complete status', done.status, 204);
  } else {
    const task = await until('the user task', async () => {
      const res = await call<{ id: string; assignee?: string }[]>('GET', `/task?processInstanceId=${instanceId}`);
      return res.status === 200 && res.body.length > 0 ? res.body[0] : undefined;
    });
    if (item.expect.assignee !== undefined) check('assignee', task.assignee, item.expect.assignee);
    const done = await post(`/task/${task.id}/complete`, { variables: {} });
    check('complete status', done.status, 204);
  }

  const state = await until('the instance to end', async () => {
    const res = await call<Body>('GET', `/history/process-instance/${instanceId}`);
    return res.body?.state && res.body.state !== 'ACTIVE' ? res.body.state : undefined;
  });
  check('instance state', state, 'COMPLETED');
  const incidents = await call<{ incidentMessage?: unknown }[]>('GET', `/history/incident?processInstanceId=${instanceId}`);
  check('incidents', incidents.body.map((i) => i.incidentMessage), []);
  for (const [name, value] of Object.entries(item.expect.output ?? {})) {
    const vars = await call<{ value?: unknown }[]>('GET', `/history/variable-instance?processInstanceId=${instanceId}&variableName=${name}`);
    check(`variable ${name}`, plain(vars.body[0]), value);
  }
}

const results: Record_[] = [];
for (const item of manifest) {
  const record: Record_ = { key: item.key, scenario: item.scenario, checks: [] };
  const check = (name: string, actual: unknown, expected: unknown) => record.checks.push({ name, actual, expected, ok: same(actual, expected) });
  try {
    await runItem(item, record, check);
  } catch (error) {
    record.error = error instanceof Error ? error.message : String(error);
  }
  record.ok = record.deployStatus === 200 && record.startStatus === 200 && !record.error && record.checks.every((c) => c.ok);
  results.push(record);
}
writeFileSync(resultsFile, JSON.stringify(results, null, 1));
for (const r of results) {
  const failed = r.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${JSON.stringify(c.actual)} != ${JSON.stringify(c.expected)}`);
  const detail = r.deployStatus !== 200 ? `DEPLOY ${r.deployStatus} ${r.deployError ?? ''}` : r.startStatus !== 200 ? `START ${r.startStatus} ${r.startError ?? ''}` : `${r.checks.length} checks`;
  console.log(`${String(r.key).padEnd(14)} ${r.ok ? 'PASS' : 'FAIL'} ${detail} ${r.error ?? ''} ${failed.join('; ')}`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
