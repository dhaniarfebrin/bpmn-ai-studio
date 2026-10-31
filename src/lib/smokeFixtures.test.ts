import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { errorsOf, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { importBpmnXml } from './bpmnImport';
import { fillPlaceholders, placeholderItems } from './enginePlaceholders';
import { withTarget } from './engineTarget';
import { extMismatches } from './extDigest';
import coverageJson from './fixtures/smoke/engine-coverage.json';
import partialC7 from './fixtures/smoke/partial-c7.bpmn?raw';
import partialC8 from './fixtures/smoke/partial-c8.bpmn?raw';
import { RichGraph } from './richGraphSchema';
import { diIssues } from './testing/diShape';

// Test-only diagrams the Camunda smoke deploy drives: one with every placeholder kind left empty,
// and two handwritten ones whose engine extensions and roots exist but are empty.

// The app writes the oldest engine version it promises (8.6, 7.20); the smoke runs on 8.8.5 and 7.22, so lint against those.
const LATEST = { c7: '7.22.0', c8: '8.8.0' } as const;
const asLatest = (xml: string, target: 'c7' | 'c8') =>
  xml.replace(/(executionPlatformVersion=")[^"]*"/, `$1${LATEST[target]}"`);

const notDocument = (owners: string[]) => owners.filter((owner) => owner !== 'engine data docAttrs');

describe.each(['c7', 'c8'] as const)('engine-coverage on %s', (target) => {
  const build = async () => {
    const filled = fillPlaceholders(withTarget(RichGraph.parse(coverageJson), target)).graph;
    return { filled, built: await buildDiagramXml(filled) };
  };

  it('is valid XML with valid DI and no lint error once filled', async () => {
    const { built } = await build();
    expect(await diIssues(built.xml)).toEqual([]);
    const result = await validateBpmn(asLatest(built.xml, target));
    expect(result.config).toContain(target === 'c8' ? 'camunda-cloud-8-8' : 'camunda-platform-7-22');
    expect(errorsOf(result)).toEqual([]);
  });

  it('has a placeholder for each kind it is meant to cover', async () => {
    const { filled } = await build();
    const kinds = new Set(placeholderItems(filled).flatMap((item) => item.kinds));
    for (const kind of ['implementation', 'script', 'timer', 'message', 'signal', 'error']) expect(kinds).toContain(kind);
    expect(filled.elements.find((e) => e.id === 'W_timer')?.timer).toEqual({ type: 'duration', value: 'PT1M' });
    // The end event and the boundary share one error root, so the code matches and the error is caught.
    expect(filled.errors).toHaveLength(1);
  });

  it('survives an export and an import and fills nothing more', async () => {
    const { filled, built } = await build();
    const { graph: imported } = await importBpmnXml(built.xml);
    expect(notDocument(extMismatches(imported, filled))).toEqual([]);
    expect(placeholderItems(imported)).toEqual(placeholderItems(filled));
    expect(fillPlaceholders(imported).changed).toBe(false);
  });
});

describe.each([
  ['c7', partialC7],
  ['c8', partialC8],
] as const)('partial-%s (extensions and roots that exist but are empty)', (target, xml) => {
  it('imports as the engine it was written for, with the empty fields as they are', async () => {
    const { graph } = await importBpmnXml(xml);
    expect(graph.target).toBe(target);
    expect(graph.errors?.[0]).toMatchObject({ id: 'Error_codeless', name: '' });
    expect(graph.errors?.[0].code).toBeUndefined();
    expect(fillPlaceholders(graph).changed).toBe(true);
  });

  it('deploys-clean once filled: valid DI, no lint error, no dangling root attribute', async () => {
    const { graph } = await importBpmnXml(xml);
    const built = await buildDiagramXml(fillPlaceholders(graph).graph);
    expect(await diIssues(built.xml)).toEqual([]);
    const result = await validateBpmn(built.xml);
    expect(result.config).toContain(target === 'c8' ? 'camunda-cloud-8-8' : 'camunda-platform-7-22');
    expect(errorsOf(result)).toEqual([]);
    expect(result.lint.filter((l) => /message-reference|signal-reference|error-reference|escalation-reference|implementation/.test(l.rule))).toEqual([]);
  });

  it.runIf(target === 'c8')('c8: the business rule task sits on the default branch, so a run reaches it', async () => {
    const { graph } = await importBpmnXml(xml);
    const filled = fillPlaceholders(graph).graph;
    expect(filled.flows.find((f) => f.to === 'RuleEmpty')?.default).toBe(true);
  });

  it('round-trips: importing the filled export fills nothing more and keeps the markers', async () => {
    const { graph } = await importBpmnXml(xml);
    const filled = fillPlaceholders(graph).graph;
    const built = await buildDiagramXml(filled);
    const { graph: imported } = await importBpmnXml(built.xml);
    expect(notDocument(extMismatches(imported, filled))).toEqual([]);
    expect(placeholderItems(imported)).toEqual(placeholderItems(filled));
    expect(placeholderItems(imported).length).toBeGreaterThan(0);
    expect(fillPlaceholders(imported).changed).toBe(false);
  });
});
