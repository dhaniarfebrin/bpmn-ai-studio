import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { errorsOf, lintConfigFor, lintCounts, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { importBpmnXml } from './bpmnImport';

// The Camunda fixtures through scripts/validate-bpmn.mjs: moddle parse, bpmnlint (recommended plus
// camunda-compat for the file's target) and the OMG XSD. Upstream fixtures are not all lint-clean
// (several are moddle test files), so the issues they have today are recorded per fixture and the
// test fails only when an issue is ADDED. Second check: the fixture is imported and rendered by the
// app (importBpmnXml, buildDiagramXml) and the result must not carry lint issues the original XML
// does not have. An improvement (fewer issues) never fails; record it with
// BPMN_LINT_BASELINE=update bunx vitest run src/lib/bpmnLint.fixtures.test.ts

const BASELINE = join(process.cwd(), 'src/lib/__snapshots__/bpmnLint.baseline.json');

interface Entry {
  /** lint reports of the upstream file, per `rule [category]` */
  source: Record<string, number>;
  /** the upstream file fails the XSD */
  sourceXsd?: 'fail';
  /** the app cannot import and render the file; the reason (first error line) */
  renderSkipped?: string;
  /** lint reports the rendered XML has beyond the upstream file */
  renderExtra?: Record<string, number>;
}

const loadFixtures = (glob: Record<string, string>) =>
  Object.entries(glob).map(([path, xml]) => [path.replace('./fixtures/camunda/', ''), xml] as const);

const fixtures = [
  ...loadFixtures(import.meta.glob('./fixtures/camunda/c7/*.bpmn', { query: '?raw', import: 'default', eager: true })),
  ...loadFixtures(import.meta.glob('./fixtures/camunda/c8/*.bpmn', { query: '?raw', import: 'default', eager: true })),
];

// What the app does with a file: import it, then build the diagram XML. `xml` is what the canvas
// gets. A grid fallback has no edge waypoints (the canvas lays the edges out afterwards), so its
// XSD result says nothing about the export and is left out.
async function render(xml: string, name: string) {
  try {
    const { graph } = await importBpmnXml(xml, name);
    const built = await buildDiagramXml(graph);
    return await validateBpmn(built.xml, { xsd: built.laidOut });
  } catch (error) {
    return { skipped: (error instanceof Error ? error.message : String(error)).split('\n')[0] };
  }
}

async function measure(xml: string, name: string): Promise<Entry> {
  const source = await validateBpmn(xml);
  expect(errorsOf(source).filter((e) => e.startsWith('parse:') || e.startsWith('moddle:'))).toEqual([]);
  const counts = lintCounts(source);
  const entry: Entry = { source: counts };
  if (source.xsd.status === 'fail') entry.sourceXsd = 'fail';
  const rendered = await render(xml, name);
  if ('skipped' in rendered) {
    entry.renderSkipped = rendered.skipped;
  } else {
    const extra = excess(lintCounts(rendered), counts);
    if (Object.keys(extra).length > 0) entry.renderExtra = extra;
  }
  return entry;
}

/** Keys where `now` has more reports than `allowed`, with the surplus. */
function excess(now: Record<string, number>, allowed: Record<string, number>) {
  const out: Record<string, number> = {};
  for (const [key, count] of Object.entries(now)) {
    if (count > (allowed[key] ?? 0)) out[key] = count - (allowed[key] ?? 0);
  }
  return out;
}

const baseline = () => JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Entry>;

describe('Camunda fixtures: bpmnlint and XSD baseline', () => {
  it.runIf(process.env.BPMN_LINT_BASELINE === 'update')('writes the baseline', async () => {
    const out: Record<string, Entry> = {};
    for (const [name, xml] of fixtures) out[name] = await measure(xml, name);
    writeFileSync(BASELINE, `${JSON.stringify(out, null, 1)}\n`);
  }, 600_000);

  it('records every fixture', () => {
    expect(fixtures.length).toBeGreaterThan(20);
    expect(Object.keys(baseline()).sort()).toEqual(fixtures.map(([name]) => name).sort());
  });

  it.each(fixtures)('%s: no moddle warning and no new lint or XSD issue in the source', async (name, xml) => {
    const known = baseline()[name];
    const result = await validateBpmn(xml);
    expect(result.parseError).toBeUndefined();
    expect(result.moddleWarnings).toEqual([]);
    expect(excess(lintCounts(result), known.source)).toEqual({});
    if (result.xsd.status !== 'skipped' && !known.sourceXsd) expect(result.xsd.output).toBe('');
  }, 60_000);

  it.each(fixtures)('%s: the app render adds no lint issue over the source XML', async (name, xml) => {
    const known = baseline()[name];
    const rendered = await render(xml, name);
    if ('skipped' in rendered) {
      // Importing used to fail; it may only start to work, not the reverse.
      expect(known.renderSkipped, `${name} no longer imports: ${rendered.skipped}`).toBeDefined();
      return;
    }
    expect(rendered.parseError).toBeUndefined();
    expect(rendered.moddleWarnings).toEqual([]);
    expect(rendered.target).toBe((await validateBpmn(xml, { xsd: false })).target);
    const allowed = { ...lintCounts(await validateBpmn(xml, { xsd: false })) };
    for (const [key, extra] of Object.entries(known.renderExtra ?? {})) allowed[key] = (allowed[key] ?? 0) + extra;
    expect(excess(lintCounts(rendered), allowed)).toEqual({});
    if (rendered.xsd.status !== 'skipped') expect(rendered.xsd.output).toBe('');
  }, 120_000);
});

describe('validate-bpmn', () => {
  const defs = (attrs: string) =>
    `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="d" targetNamespace="http://bpmn.io/schema/bpmn" ${attrs}>`;

  it('picks the camunda-compat config from the target and the declared version', () => {
    const label = (target: 'none' | 'c7' | 'c8', attrs = '') => lintConfigFor(target, defs(attrs)).extends.at(-1);
    expect(label('none')).toBe('bpmnlint:recommended');
    // no version, or below the owner minimum: the minimum
    expect(label('c7')).toBe('plugin:camunda-compat/camunda-platform-7-20');
    expect(label('c7', 'modeler:executionPlatformVersion="7.15.0"')).toBe('plugin:camunda-compat/camunda-platform-7-20');
    expect(label('c8', 'modeler:executionPlatformVersion="1.1.0"')).toBe('plugin:camunda-compat/camunda-cloud-8-6');
    // at or above the minimum: the declared version
    expect(label('c7', 'modeler:executionPlatformVersion="7.22.0"')).toBe('plugin:camunda-compat/camunda-platform-7-22');
    expect(label('c8', 'modeler:executionPlatformVersion="8.8.0"')).toBe('plugin:camunda-compat/camunda-cloud-8-8');
  });

  it('reports a lint error for a task that is not connected', async () => {
    const xml = `${defs('')}<bpmn:process id="p"><bpmn:task id="t" name="Lonely" /></bpmn:process></bpmn:definitions>`;
    const result = await validateBpmn(xml, { xsd: false });
    expect(result.target).toBe('none');
    expect(errorsOf(result).join('\n')).toContain('no-disconnected');
  });

  it('reports a moddle warning for unparsable content', async () => {
    const xml = `${defs('')}<bpmn:process id="p"><bpmn:startEvent id="s" name="Go"><bpmn:bogus /></bpmn:startEvent></bpmn:process></bpmn:definitions>`;
    const result = await validateBpmn(xml, { xsd: false });
    expect(result.moddleWarnings.length).toBeGreaterThan(0);
    expect(errorsOf(result).some((e) => e.startsWith('moddle:'))).toBe(true);
  });
});
