// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDmnModdle, emptyDefinitions, parseDmn, serializeDmn } from './dmnModdle';

const read = (file: string) => readFileSync(path.resolve(__dirname, '../fixtures', file), 'utf8');

const FIXTURES = [
  ['dmn/full.dmn', 'none'],
  ['dmn/nodi.dmn', 'c8'],
  ['dmn/c7.dmn', 'c7'],
  ['dmn/c8.dmn', 'c8'],
  ['camunda/dmn/dinner-decisions.dmn', 'c7'],
] as const;

describe('parseDmn', () => {
  // H1: dmn-moddle 12 reads DMN 1.1 only after migrate, and keeps the Camunda attributes.
  it.each(FIXTURES)('parses %s with no warnings', async (file, target) => {
    const { definitions, warnings } = await parseDmn(read(file), target);
    expect(warnings).toEqual([]);
    expect(definitions.$type).toBe('dmn:Definitions');
  });

  it('does not read DMN 1.1 without migration (why parseDmn migrates)', async () => {
    const xml = read('camunda/dmn/dinner-decisions.dmn');
    await expect(createDmnModdle('c7').fromXML(xml, 'dmn:Definitions')).rejects.toThrow(/failed to parse/);
  });

  it('migrates DMN 1.1 to 1.3 and keeps decisions, camunda attributes and the DRD', async () => {
    const { definitions, migrated } = await parseDmn(read('camunda/dmn/dinner-decisions.dmn'), 'c7');
    expect(migrated).toBe(true);
    const decisions = (definitions.drgElement as { $type: string; id: string; get(n: string): unknown }[]).filter(
      (element) => element.$type === 'dmn:Decision',
    );
    expect(decisions.map((decision) => decision.id)).toEqual(['beverages', 'dish']);
    expect(decisions.map((decision) => decision.get('camunda:historyTimeToLive'))).toEqual(['P180D', 'P180D']);
    const xml = await serializeDmn(definitions);
    expect(xml).toContain('https://www.omg.org/spec/DMN/20191111/MODEL/');
    expect(xml).toContain('dmndi:DMNShape');
  });

  it('passes a DMN 1.3 file through unmigrated', async () => {
    expect((await parseDmn(read('dmn/c7.dmn'), 'c7')).migrated).toBe(false);
  });

  it('keeps C7 and C8 version tags through a round trip', async () => {
    const c7 = await serializeDmn((await parseDmn(read('dmn/c7.dmn'), 'c7')).definitions);
    expect(c7).toContain('camunda:versionTag="v1"');
    expect(c7).toContain('camunda:historyTimeToLive="180"');
    const c8 = await serializeDmn((await parseDmn(read('dmn/c8.dmn'), 'c8')).definitions);
    expect(c8).toContain('<zeebe:versionTag value="v1" />');
  });

  it('rejects text that is not XML', async () => {
    await expect(parseDmn('not xml', 'none')).rejects.toThrow();
  });
});

describe('createDmnModdle', () => {
  const packages = (target: 'none' | 'c7' | 'c8') =>
    createDmnModdle(target) as unknown as { getPackage(prefix: string): unknown };

  it('loads only the target package', () => {
    expect(packages('c7').getPackage('camunda')).toBeTruthy();
    expect(packages('c7').getPackage('zeebe')).toBeFalsy();
    expect(packages('c8').getPackage('zeebe')).toBeTruthy();
    expect(packages('c8').getPackage('camunda')).toBeFalsy();
    expect(packages('none').getPackage('camunda')).toBeFalsy();
  });
});

describe('emptyDefinitions', () => {
  it('serializes and parses back with the given name and no decisions', async () => {
    const xml = await serializeDmn(emptyDefinitions('c7', 'Rules'));
    const { definitions, warnings } = await parseDmn(xml, 'c7');
    expect(warnings).toEqual([]);
    expect(definitions.name).toBe('Rules');
    expect(definitions.drgElement ?? []).toEqual([]);
  });
});
