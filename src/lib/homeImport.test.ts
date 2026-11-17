import { beforeEach, describe, expect, it } from 'vitest';
import partial from '../../e2e/fixtures/partial-unsupported.bpmn?raw';
import valid from '../../e2e/fixtures/coverage-valid.bpmn?raw';
import c7 from '../../e2e/fixtures/engine-lint-c7.bpmn?raw';
import c8 from '../../e2e/fixtures/engine-lint-c8.bpmn?raw';
import dmn from './fixtures/dmn/c7.dmn?raw';
import { embedDecisions } from './dmn/dmnEmbed';
import { importFileToDiagram } from './homeImport';
import { buildSyncPayload, exportWorkspace, listDiagrams } from './workspace';

beforeEach(() => localStorage.clear());

describe('importFileToDiagram', () => {
  it('imports a BPMN file as one diagram named after the file', async () => {
    expect(await importFileToDiagram('Order flow.bpmn', valid)).toEqual({ imported: 1, skipped: 0 });
    const added = listDiagrams().find((d) => d.name === 'Order flow')!;
    expect(added).toBeTruthy();
    expect(buildSyncPayload(added.id)?.richGraph).toBeTruthy();
  });

  it('keeps the engine a file was written for (Camunda 7, Camunda 8, none)', async () => {
    const targetOf = (name: string) => (buildSyncPayload(listDiagrams().find((d) => d.name === name)!.id)?.richGraph as { target?: string }).target;
    await importFileToDiagram('seven.bpmn', c7);
    await importFileToDiagram('eight.bpmn', c8);
    await importFileToDiagram('plain.bpmn', valid);
    expect([targetOf('seven'), targetOf('eight'), targetOf('plain')]).toEqual(['c7', 'c8', undefined]);
  });

  it('keeps the decisions embedded in the file', async () => {
    await importFileToDiagram('with-rules.bpmn', embedDecisions(valid, dmn));
    const added = listDiagrams().find((d) => d.name === 'with-rules')!;
    expect(buildSyncPayload(added.id)?.dmn).toBeTruthy();
  });

  it('counts the unsupported elements it skipped', async () => {
    const result = await importFileToDiagram('partial.bpmn', partial);
    expect(result.imported).toBe(1);
    expect(result.skipped).toBeGreaterThan(0);
  });

  it('rejects a file that is not BPMN', async () => {
    await expect(importFileToDiagram('bad.bpmn', '<nope')).rejects.toThrow('Import failed');
    expect(listDiagrams()).toHaveLength(1);
  });

  it('restores a .json backup', async () => {
    await importFileToDiagram('one.bpmn', valid);
    expect(await importFileToDiagram('backup.json', exportWorkspace())).toEqual({ imported: 1, skipped: 1 });
    await expect(importFileToDiagram('x.json', '{}')).rejects.toThrow();
  });
});
