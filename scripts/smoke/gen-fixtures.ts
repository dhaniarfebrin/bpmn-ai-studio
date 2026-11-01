// Camunda smoke fixtures for DMN, generated headless with no model call: canned ops -> dmnApply -> .dmn, and a
// process with one Business Rule Task linked through linkDecision, for Camunda 7 and 8. One fixture per hit policy
// (plus a few variants), so the smoke run proves which ones each engine accepts.
//
//   bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-fixtures.ts <outDir>
//
// Writes <outDir>/{c7,c8}/<key>.dmn and <key>.bpmn, and <outDir>/manifest.json (what to evaluate and expect).
// `*Ov` fixtures are the same table with `outputValues` added by hand to the XML: the op vocabulary cannot write
// them, and PRIORITY / OUTPUT ORDER need them to rank the outputs.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ExecutionTarget } from '../../src/lib/bpmnModdle.ts';
import { linkDecision } from '../../src/lib/dmn/decisionLink.ts';
import { applyDmnOps } from '../../src/lib/dmn/dmnApply.ts';
import { emptyDefinitions, serializeDmn } from '../../src/lib/dmn/dmnModdle.ts';
import { DmnOpsSchema } from '../../src/lib/dmn/dmnOps.ts';
import { projectDmn } from '../../src/lib/dmn/dmnProject.ts';
import { applyDmnTarget } from '../../src/lib/dmn/dmnTarget.ts';
import { withTarget } from '../../src/lib/engineTarget.ts';
import { fillPlaceholders } from '../../src/lib/enginePlaceholders.ts';
import { buildDiagramXml } from '../../src/features/bpmn/canvasSync.ts';
import { RichGraph } from '../../src/lib/richGraphSchema.ts';

const outDir = process.argv[2];
if (!outDir) {
  console.error('usage: gen-fixtures.ts <outDir>');
  process.exit(2);
}

interface Spec {
  key: string;
  hitPolicy: string;
  aggregation?: string;
  outputs: { label: string; name: string; type: string }[];
  rules: { when: string[]; then: string[] }[];
  /** `outputValues` text per output, added to the XML by hand. */
  outputValues?: string;
  /** What `amount = 5000` should give, as the value of the result variable. */
  expect: unknown;
}

const tier = [{ label: 'Tier', name: 'tier', type: 'string' }];
const SPECS: Spec[] = [
  { key: 'hitUnique', hitPolicy: 'UNIQUE', outputs: tier, expect: 'mid', rules: [
    { when: ['< 1000'], then: ['"low"'] }, { when: ['[1000..10000]'], then: ['"mid"'] }, { when: ['> 10000'], then: ['"high"'] } ] },
  { key: 'hitFirst', hitPolicy: 'FIRST', outputs: tier, expect: 'first', rules: [
    { when: ['> 100'], then: ['"first"'] }, { when: ['> 1000'], then: ['"second"'] } ] },
  { key: 'hitAny', hitPolicy: 'ANY', outputs: tier, expect: 'ok', rules: [
    { when: ['> 100'], then: ['"ok"'] }, { when: ['> 1000'], then: ['"ok"'] } ] },
  { key: 'hitPriority', hitPolicy: 'PRIORITY', outputs: tier, expect: 'high', rules: [
    { when: ['> 100'], then: ['"low"'] }, { when: ['> 1000'], then: ['"high"'] } ] },
  { key: 'hitPriorityOv', hitPolicy: 'PRIORITY', outputs: tier, outputValues: '"high","mid","low"', expect: 'high', rules: [
    { when: ['> 100'], then: ['"low"'] }, { when: ['> 1000'], then: ['"high"'] } ] },
  { key: 'hitRuleOrder', hitPolicy: 'RULE ORDER', outputs: tier, expect: ['a', 'b'], rules: [
    { when: ['> 100'], then: ['"a"'] }, { when: ['> 1000'], then: ['"b"'] } ] },
  { key: 'hitOutputOrder', hitPolicy: 'OUTPUT ORDER', outputs: tier, expect: ['high', 'low'], rules: [
    { when: ['> 100'], then: ['"low"'] }, { when: ['> 1000'], then: ['"high"'] } ] },
  { key: 'hitOutputOrderOv', hitPolicy: 'OUTPUT ORDER', outputs: tier, outputValues: '"high","mid","low"', expect: ['high', 'low'], rules: [
    { when: ['> 100'], then: ['"low"'] }, { when: ['> 1000'], then: ['"high"'] } ] },
  { key: 'hitCollect', hitPolicy: 'COLLECT', outputs: tier, expect: ['a', 'b'], rules: [
    { when: ['> 100'], then: ['"a"'] }, { when: ['> 1000'], then: ['"b"'] } ] },
  { key: 'hitCollectSum', hitPolicy: 'COLLECT', aggregation: 'SUM', expect: 15,
    outputs: [{ label: 'Fee', name: 'fee', type: 'number' }], rules: [
      { when: ['> 100'], then: ['10'] }, { when: ['> 1000'], then: ['5'] } ] },
  { key: 'hitUniqueMulti', hitPolicy: 'UNIQUE', expect: { tier: 'mid', limit: 10000 },
    outputs: [...tier, { label: 'Limit', name: 'limit', type: 'number' }], rules: [
      { when: ['< 1000'], then: ['"low"', '1000'] }, { when: ['[1000..10000]'], then: ['"mid"', '10000'] }, { when: ['> 10000'], then: ['"high"', '100000'] } ] },
];

const TARGETS: ExecutionTarget[] = ['c7', 'c8'];

async function dmnFor(spec: Spec, target: ExecutionTarget) {
  const definitions = emptyDefinitions(target, `Smoke ${spec.key}`);
  const ops = DmnOpsSchema.parse([
    {
      op: 'addDecision',
      key: spec.key,
      name: `Smoke ${spec.key}`,
      table: {
        hitPolicy: spec.hitPolicy,
        ...(spec.aggregation ? { aggregation: spec.aggregation } : {}),
        inputs: [{ label: 'Amount', expr: 'amount', type: 'number' }],
        outputs: spec.outputs,
        rules: spec.rules,
      },
    },
  ]);
  const result = applyDmnOps(definitions, ops);
  if (!result.ok) throw new Error(`${spec.key}: ${result.error.text}`);
  const projection = projectDmn(definitions, target);
  let xml = await serializeDmn(applyDmnTarget(definitions, target));
  if (spec.outputValues) {
    // `<dmn:output ... />` -> with an `outputValues` child, as dmn-js writes it.
    const open = xml.match(/<dmn:output ([^>]*?)\s*\/>/);
    if (!open) throw new Error(`${spec.key}: no output to give values`);
    xml = xml.replace(
      open[0],
      `<dmn:output ${open[1]}>\n          <dmn:outputValues>\n            <dmn:text>${spec.outputValues.replace(/"/g, '&quot;')}</dmn:text>\n          </dmn:outputValues>\n        </dmn:output>`,
    );
  }
  return { xml, decision: projection.decisions[0] };
}

async function bpmnFor(spec: Spec, target: ExecutionTarget, decision: ReturnType<typeof projectDmn>['decisions'][number]) {
  const processId = `Process_${spec.key}`;
  const graph = RichGraph.parse({
    version: 1,
    description: `Smoke: a Business Rule Task that calls ${spec.key}`,
    meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
    process: { id: processId, name: `Smoke ${spec.key}`, kind: 'process' },
    elements: [
      { id: 'Start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'Decide', type: 'bpmn:BusinessRuleTask', name: 'Decide' },
      { id: 'End', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'Start', to: 'Decide', kind: 'sequence' },
      { id: 'f2', from: 'Decide', to: 'End', kind: 'sequence' },
    ],
  });
  const linked = linkDecision(withTarget(graph, target), 'Decide', { decisionId: decision.id, decision });
  if (!linked.ok) throw new Error(`${spec.key}: link refused (${linked.reason})`);
  const filled = fillPlaceholders(linked.graph);
  const built = await buildDiagramXml(filled.graph);
  return { xml: built.xml, processId };
}

const manifest: Record<string, unknown>[] = [];
for (const target of TARGETS) {
  mkdirSync(path.join(outDir, target), { recursive: true });
  for (const spec of SPECS) {
    const { xml: dmn, decision } = await dmnFor(spec, target);
    const { xml: bpmn, processId } = await bpmnFor(spec, target, decision);
    writeFileSync(path.join(outDir, target, `${spec.key}.dmn`), dmn);
    writeFileSync(path.join(outDir, target, `${spec.key}.bpmn`), bpmn);
    manifest.push({
      key: spec.key,
      target,
      decisionId: decision.id,
      processId,
      hitPolicy: spec.hitPolicy,
      aggregation: spec.aggregation,
      outputs: spec.outputs.map((o) => o.name),
      resultVariable: spec.outputs[0].name,
      amount: 5000,
      expect: spec.expect,
    });
  }
}
writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`${manifest.length} fixtures (${SPECS.length} per engine) in ${outDir}`);
