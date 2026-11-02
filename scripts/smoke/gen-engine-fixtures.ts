// Camunda smoke fixtures for the properties panel, generated headless with no model call: graphs whose `ext` carries
// real engine values the way the panel writes them (C7: external task topic, assignee, asyncBefore, input/output
// mapping, an execution listener expression, history time to live; C8: job type, retries, io mapping, task headers,
// Zeebe user task with assignment, message correlation key), then `fillPlaceholders` (as the app does) and
// `buildDiagramXml`. Each XML must be clean under `lintDefinitions` (no issue of any level) before it is written, or
// the script exits 1 and writes nothing for that engine run to deploy.
//
//   bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-engine-fixtures.ts <outDir>
//
// Writes <outDir>/{c7,c8}/<key>.bpmn, <outDir>/engine-manifest.json (what to run and expect) and
// <outDir>/engine-lint.json (the lint result per fixture).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createModdle, type ExecutionTarget } from '../../src/lib/bpmnModdle.ts';
import { lintDefinitions } from '../../src/lib/engineLint/engineLint.ts';
import { withTarget } from '../../src/lib/engineTarget.ts';
import { fillPlaceholders } from '../../src/lib/enginePlaceholders.ts';
import type { Ext } from '../../src/lib/extFormat.ts';
import { buildDiagramXml } from '../../src/features/bpmn/canvasSync.ts';
import { RichGraph } from '../../src/lib/richGraphSchema.ts';

const outDir = process.argv[2];
if (!outDir) {
  console.error('usage: gen-engine-fixtures.ts <outDir>');
  process.exit(2);
}

// The engine versions the smoke containers run (run-c7.sh, run-c8.sh); the lint picks the config of the declared one.
const VERSION = { c7: '7.22.0', c8: '8.8.0' } as const;

interface Node {
  id: string;
  type: string;
  name: string;
  ext?: Ext;
  eventDefinition?: 'message';
  ref?: string;
}
interface Spec {
  key: string;
  target: Exclude<ExecutionTarget, 'none'>;
  /** What the run script does with the process. */
  scenario: string;
  /** Process ext (the process flags). */
  processExt?: Ext;
  nodes: Node[];
  messages?: { id: string; name: string; ext?: Ext }[];
  /** Values the run script checks; each scenario documents its own. */
  expect: Record<string, unknown>;
}

const start: Node = { id: 'Start', type: 'bpmn:StartEvent', name: 'Start' };
const end: Node = { id: 'End', type: 'bpmn:EndEvent', name: 'End' };

const SPECS: Spec[] = [
  // C7 external task: topic, asyncBefore, input and output mapping, an execution listener, history time to live.
  {
    key: 'external',
    target: 'c7',
    scenario: 'c7-external',
    processExt: { props: { isExecutable: true, 'camunda:historyTimeToLive': '30' } },
    nodes: [
      start,
      {
        id: 'Pay',
        type: 'bpmn:ServiceTask',
        name: 'Pay',
        ext: {
          props: { 'camunda:asyncBefore': true, 'camunda:type': 'external', 'camunda:topic': 'smoke-pay' },
          extensions: [
            { $type: 'camunda:ExecutionListener', event: 'start', expression: "${execution.setVariable('l',1)}" },
            {
              $type: 'camunda:InputOutput',
              inputParameters: [{ $type: 'camunda:InputParameter', name: 'doubled', value: '${amount * 2}' }],
              outputParameters: [{ $type: 'camunda:OutputParameter', name: 'out', value: '${result}' }],
            },
          ],
        },
      },
      end,
    ],
    expect: { topic: 'smoke-pay', input: { doubled: 10 }, completeWith: { result: 'paid' }, output: { out: 'paid', l: 1 }, historyTimeToLive: 30 },
  },
  // C7 user task with an assignee and a candidate group.
  {
    key: 'usertask',
    target: 'c7',
    scenario: 'c7-usertask',
    nodes: [
      start,
      {
        id: 'Review',
        type: 'bpmn:UserTask',
        name: 'Review',
        ext: { props: { 'camunda:assignee': 'demo', 'camunda:candidateGroups': 'ops' } },
      },
      end,
    ],
    expect: { assignee: 'demo' },
  },
  // C7 diagram with nothing set but the app's placeholders: it must deploy and run to the user task.
  {
    key: 'placeholders',
    target: 'c7',
    scenario: 'c7-placeholders',
    nodes: [
      start,
      { id: 'Work', type: 'bpmn:ServiceTask', name: 'Work' },
      { id: 'Review', type: 'bpmn:UserTask', name: 'Review' },
      end,
    ],
    expect: {},
  },
  // C8 job: type, retries, io mapping, task headers.
  {
    key: 'job',
    target: 'c8',
    scenario: 'c8-job',
    nodes: [
      start,
      {
        id: 'Pay',
        type: 'bpmn:ServiceTask',
        name: 'Pay',
        ext: {
          extensions: [
            { $type: 'zeebe:TaskDefinition', type: 'smoke-job', retries: '3' },
            {
              $type: 'zeebe:IoMapping',
              inputParameters: [{ $type: 'zeebe:Input', source: '= amount * 2', target: 'doubled' }],
              outputParameters: [{ $type: 'zeebe:Output', source: '= result', target: 'out' }],
            },
            { $type: 'zeebe:TaskHeaders', values: [{ $type: 'zeebe:Header', key: 'channel', value: 'smoke' }] },
          ],
        },
      },
      end,
    ],
    expect: { type: 'smoke-job', retries: 3, input: { doubled: 10 }, headers: { channel: 'smoke' }, completeWith: { result: 'paid' }, output: { out: 'paid' } },
  },
  // C8 Zeebe user task with an assignment.
  {
    key: 'usertask',
    target: 'c8',
    scenario: 'c8-usertask',
    nodes: [
      start,
      {
        id: 'Review',
        type: 'bpmn:UserTask',
        name: 'Review',
        ext: {
          extensions: [
            { $type: 'zeebe:UserTask' },
            { $type: 'zeebe:AssignmentDefinition', assignee: 'demo', candidateGroups: 'ops' },
          ],
        },
      },
      end,
    ],
    expect: { assignee: 'demo' },
  },
  // C8 user task that has only the app's placeholders (zeebe:UserTask and the externalReference form).
  {
    key: 'usertaskPlaceholder',
    target: 'c8',
    scenario: 'c8-usertask',
    nodes: [start, { id: 'Review', type: 'bpmn:UserTask', name: 'Review' }, end],
    expect: {},
  },
  // C8 message catch event with a correlation key.
  {
    key: 'message',
    target: 'c8',
    scenario: 'c8-message',
    nodes: [
      start,
      { id: 'Paid', type: 'bpmn:IntermediateCatchEvent', name: 'Payment received', eventDefinition: 'message', ref: 'Msg_Paid' },
      end,
    ],
    messages: [
      { id: 'Msg_Paid', name: 'smoke-payment', ext: { extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }] } },
    ],
    expect: { messageName: 'smoke-payment', correlationKey: 'o-1', publishWith: { paid: true }, output: { paid: true } },
  },
];

function graphFor(spec: Spec, processId: string): RichGraph {
  const now = '2026-01-01T00:00:00.000Z';
  const flows = spec.nodes.slice(1).map((node, i) => ({ id: `f${i + 1}`, from: spec.nodes[i].id, to: node.id, kind: 'sequence' as const }));
  return RichGraph.parse({
    version: 1,
    description: `Smoke: ${spec.scenario}`,
    meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
    process: { id: processId, name: `Smoke ${spec.target} ${spec.key}`, kind: 'process', processId, ...(spec.processExt ? { ext: spec.processExt } : {}) },
    elements: spec.nodes,
    flows,
    ...(spec.messages ? { messages: spec.messages } : {}),
  });
}

const manifest: Record<string, unknown>[] = [];
const lintReport: Record<string, unknown>[] = [];
let dirty = 0;
for (const target of ['c7', 'c8'] as const) mkdirSync(path.join(outDir, target), { recursive: true });
for (const spec of SPECS) {
  const processId = `Process_${spec.target}_${spec.key}`;
  let graph = withTarget(graphFor(spec, processId), spec.target);
  // The declared version is the one of the engine under test, so the lint uses its config.
  graph = { ...graph, docAttrs: { ...graph.docAttrs, attrs: { ...graph.docAttrs?.attrs, 'modeler:executionPlatformVersion': VERSION[spec.target] } } };
  const filled = fillPlaceholders(graph);
  const { xml } = await buildDiagramXml(filled.graph);
  const { rootElement, warnings } = await createModdle(spec.target).fromXML(xml);
  const issues = await lintDefinitions(rootElement, spec.target);
  const clean = issues.length === 0 && (warnings ?? []).length === 0;
  if (!clean) dirty++;
  lintReport.push({
    key: spec.key,
    target: spec.target,
    clean,
    moddleWarnings: (warnings ?? []).map((w) => (w as { message: string }).message.split('\n')[0]),
    issues: issues.map((i) => ({ element: i.elementId, severity: i.severity, code: i.code, message: i.message })),
  });
  writeFileSync(path.join(outDir, spec.target, `${spec.key}.bpmn`), xml);
  manifest.push({ key: spec.key, target: spec.target, scenario: spec.scenario, processId, expect: spec.expect });
  console.log(`${spec.target} ${spec.key.padEnd(20)} lint ${clean ? 'clean' : `NOT CLEAN: ${JSON.stringify(issues.map((i) => `${i.severity} ${i.code} ${i.elementId}`))}`}`);
}
writeFileSync(path.join(outDir, 'engine-manifest.json'), JSON.stringify(manifest, null, 1));
writeFileSync(path.join(outDir, 'engine-lint.json'), JSON.stringify(lintReport, null, 1));
console.log(`${manifest.length} fixtures in ${outDir}`);
if (dirty > 0) {
  console.error(`${dirty} fixture(s) are not lint-clean; do not deploy`);
  process.exit(1);
}
