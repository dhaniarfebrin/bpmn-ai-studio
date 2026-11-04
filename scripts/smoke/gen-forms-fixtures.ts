// Camunda smoke fixtures for the forms export: takes the user-task diagrams written by gen-engine-fixtures.ts, makes a
// form for each User Task with the app's own FormSpec, then runs the same two steps as the "BPMN + forms (.zip)" export
// (`linkFormsInXml`, `toFormJs`) and writes the pair the zip would hold. Headless, no model call.
//
//   bun --tsconfig-override=tsconfig.app.json scripts/smoke/gen-forms-fixtures.ts <engineFixturesDir> <outDir>
//
// Writes <outDir>/{c7,c8}/<key>.bpmn, <outDir>/{c7,c8}/<formId>-<key>.form and <outDir>/forms-manifest.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ExecutionTarget } from '../../src/lib/bpmnModdle.ts';
import { toFormJs } from '../../src/lib/forms/formJs.ts';
import { linkFormsInXml } from '../../src/lib/forms/formLink.ts';
import { createFormSpec, type Field } from '../../src/lib/forms/formSpec.ts';

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) {
  console.error('usage: gen-forms-fixtures.ts <engineFixturesDir> <outDir>');
  process.exit(2);
}

// Which user-task diagrams to take, per engine.
const SOURCES: { target: Exclude<ExecutionTarget, 'none'>; key: string }[] = [
  { target: 'c7', key: 'usertask' },
  { target: 'c8', key: 'usertask' },
  { target: 'c8', key: 'usertaskPlaceholder' },
];

const f = (key: string, patch: Partial<Field> = {}): Field => ({ id: `id_${key}`, origin: 'user', key, kind: 'text', label: key, ...patch });
const options = [
  { value: 'a', label: 'Option A' },
  { value: 'b', label: 'Option B' },
];
// One field per component family form-js has to accept, plus a show condition and a prefix/suffix.
const FIELDS: Field[] = [
  f('fullName', { label: 'Full name', required: true, rules: { minLength: 2, maxLength: 40 } }),
  f('email', { label: 'Email', format: 'email' }),
  f('quantity', { kind: 'number', label: 'Quantity', suffix: 'pcs', rules: { min: 1, max: 99 } }),
  f('amount', { kind: 'currency', label: 'Amount', currency: 'IDR' }),
  f('startDate', { kind: 'date', label: 'Start date', rules: { disallowPast: true } }),
  f('agree', { kind: 'boolean', label: 'I agree' }),
  f('category', { kind: 'select', label: 'Category', options }),
  f('priority', { kind: 'radio', label: 'Priority', options }),
  f('tags', { kind: 'checklist', label: 'Tags', options }),
  f('reason', { label: 'Reason', showIf: { field: 'category', op: 'eq', value: 'a' } }),
  f('note', { kind: 'info', label: '', text: 'Please check the data.' }),
];

const manifest: { key: string; target: string; processId: string; taskId: string; formId: string; formFile: string; bpmnFile: string }[] = [];
for (const { target, key } of SOURCES) {
  const xml = readFileSync(path.join(inDir, target, `${key}.bpmn`), 'utf8');
  const taskId = /<bpmn2?:userTask[^>]*\sid="([^"]+)"/.exec(xml)?.[1];
  const processId = /<bpmn2?:process[^>]*\sid="([^"]+)"/.exec(xml)?.[1];
  if (!taskId || !processId) throw new Error(`${target}/${key}: no user task or process id found`);
  const linked = await linkFormsInXml(xml, [taskId], target);
  if (linked.linked.length !== 1) throw new Error(`${target}/${key}: link failed: ${JSON.stringify(linked.skipped)}`);
  const { formId } = linked.linked[0];
  const built = toFormJs(createFormSpec(taskId, { title: 'Smoke form', fields: FIELDS }), formId, target);
  mkdirSync(path.join(outDir, target), { recursive: true });
  const bpmnFile = `${key}.bpmn`;
  const formFile = `${formId}.form`;
  writeFileSync(path.join(outDir, target, bpmnFile), linked.xml);
  writeFileSync(path.join(outDir, target, `${key}.${formFile}`), `${JSON.stringify(built.schema, null, 2)}\n`);
  manifest.push({ key, target, processId, taskId, formId, formFile, bpmnFile });
  console.log(`${target}/${key}: task ${taskId} -> ${formId} (${built.losses.length} losses)`);
}
writeFileSync(path.join(outDir, 'forms-manifest.json'), JSON.stringify(manifest, null, 1));
