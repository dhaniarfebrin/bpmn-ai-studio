// Deploys the generated engine smoke fixtures to Camunda 8 (localhost:18088), starts each process, works its job, user
// task or message through REST (/v2/jobs/activation + completion, /v2/user-tasks, /v2/messages/publication) and checks
// the values the panel wrote reached the engine: the job type, retries, task headers, the io mapping, the assignee and
// the message correlation key. Also covers a user task that has only the app's placeholders. Exit code 1 when any
// check fails.
//
//   bun scripts/smoke/c8-engine-run.ts <fixturesDir> <resultsFile>      (fixturesDir from gen-engine-fixtures.ts)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dir, resultsFile] = process.argv.slice(2);
if (!dir || !resultsFile) {
  console.error('usage: c8-engine-run.ts <fixturesDir> <resultsFile>');
  process.exit(2);
}
const BASE = process.env.C8_URL ?? 'http://localhost:18088/v2';

interface Expect {
  type?: string;
  retries?: number;
  headers?: Record<string, string>;
  input?: Record<string, unknown>;
  completeWith?: Record<string, unknown>;
  output?: Record<string, unknown>;
  assignee?: string;
  messageName?: string;
  correlationKey?: string;
  publishWith?: Record<string, unknown>;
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
  userTask?: unknown;
}
interface Job {
  jobKey: string;
  type?: string;
  retries?: number;
  customHeaders?: unknown;
  variables?: Record<string, unknown>;
}
interface UserTask {
  userTaskKey: string;
  state?: string;
  assignee?: string;
  candidateGroups?: string[];
}
interface Instance {
  processInstanceKey?: string | number;
  state?: string;
  variables?: Record<string, unknown>;
}
const manifest = (JSON.parse(readFileSync(path.join(dir, 'engine-manifest.json'), 'utf8')) as Item[]).filter((item) => item.target === 'c8');

interface Deployments {
  deployments: { processDefinition?: { processDefinitionId: string } }[];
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
const errorText = (body: unknown) => {
  const error = body as { detail?: unknown; message?: unknown } | null | undefined;
  return String(error?.detail ?? error?.message ?? body).slice(0, 300);
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function until<T>(what: string, read: () => Promise<T | undefined>, seconds = 30): Promise<T> {
  for (let i = 0; i < seconds * 2; i++) {
    const value = await read();
    if (value !== undefined) return value;
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function deployForm(file: string) {
  const form = new FormData();
  form.append('resources', new Blob([readFileSync(file)], { type: 'text/xml' }), path.basename(file));
  return form;
}

async function runItem(item: Item, record: Record_, check: (name: string, actual: unknown, expected: unknown) => void) {
  const dep = await call<Deployments>('POST', '/deployments', deployForm(path.join(dir, 'c8', `${item.key}.bpmn`)));
  record.deployStatus = dep.status;
  if (dep.status !== 200) {
    record.deployError = errorText(dep.body);
    return;
  }
  const processDefinition = dep.body.deployments.map((d) => d.processDefinition).find(Boolean) as { processDefinitionId: string };
  const variables: Record<string, unknown> = { amount: 5, orderId: 'o-1' };
  // The job and message scenarios end by themselves once worked: start and wait for the end. The user task one polls.
  const waits = item.scenario !== 'c8-usertask';
  const created = post<Instance>('/process-instances', {
    processDefinitionId: processDefinition.processDefinitionId,
    variables,
    ...(waits ? { awaitCompletion: true, requestTimeout: 40000 } : {}),
  });
  let instanceKey: string | undefined;

  if (item.scenario === 'c8-job') {
    const job = await until('the job', async () => {
      const res = await post<{ jobs?: Job[] }>('/jobs/activation', { type: item.expect.type ?? '', worker: 'smoke-worker', timeout: 30000, maxJobsToActivate: 1, requestTimeout: 1000 });
      return res.status === 200 && res.body.jobs?.length ? res.body.jobs[0] : undefined;
    });
    check('job type', job.type, item.expect.type);
    check('retries', job.retries, item.expect.retries);
    check('task headers', job.customHeaders, item.expect.headers);
    for (const [name, value] of Object.entries(item.expect.input ?? {})) check(`input ${name}`, job.variables?.[name], value);
    const done = await post(`/jobs/${job.jobKey}/completion`, { variables: item.expect.completeWith });
    check('complete status', done.status, 204);
  } else if (item.scenario === 'c8-message') {
    // timeToLive keeps the message until the instance subscribes, so the order of the two calls does not matter.
    const published = await post('/messages/publication', {
      name: item.expect.messageName,
      correlationKey: item.expect.correlationKey,
      timeToLive: 60000,
      variables: item.expect.publishWith,
    });
    check('publish status', published.status, 200);
  } else {
    const instance = await created;
    record.startStatus = instance.status;
    if (instance.status !== 200) {
      record.startError = errorText(instance.body);
      return;
    }
    instanceKey = String(instance.body.processInstanceKey);
    const task = await until('the user task', async () => {
      const res = await post<{ items?: UserTask[] }>('/user-tasks/search', { filter: { processInstanceKey: instanceKey } });
      return res.status === 200 && res.body.items?.length ? res.body.items[0] : undefined;
    });
    record.userTask = { state: task.state, assignee: task.assignee ?? null, candidateGroups: task.candidateGroups ?? [] };
    check('task state', task.state, 'CREATED');
    if (item.expect.assignee !== undefined) check('assignee', task.assignee, item.expect.assignee);
    const done = await post(`/user-tasks/${task.userTaskKey}/completion`, { variables: { approved: true } });
    check('complete status', done.status, 204);
    const ended = await until('the instance to end', async () => {
      const res = await call<Instance>('GET', `/process-instances/${instanceKey}`);
      return res.status === 200 && res.body.state && res.body.state !== 'ACTIVE' ? res.body : undefined;
    });
    check('instance state', ended.state, 'COMPLETED');
    return;
  }

  const instance = await created;
  record.startStatus = instance.status;
  if (instance.status !== 200) {
    record.startError = errorText(instance.body);
    return;
  }
  const finished = instance.body.variables ?? {};
  check('instance ended', typeof instance.body.processInstanceKey, 'string');
  for (const [name, value] of Object.entries(item.expect.output ?? {})) check(`variable ${name}`, finished[name], value);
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
  console.log(`${String(r.key).padEnd(20)} ${r.ok ? 'PASS' : 'FAIL'} ${detail} ${r.error ?? ''} ${failed.join('; ')}`);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
