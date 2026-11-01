// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectDmnTarget, dmnHasEngineData, withDmnTarget } from './dmnTarget';

const read = (file: string) => readFileSync(path.resolve(__dirname, '../fixtures', file), 'utf8');

describe('withDmnTarget', () => {
  it('writes the C7 platform attributes and a history time to live of 180 on every decision', async () => {
    const xml = await withDmnTarget(read('dmn/full.dmn'), 'c7');
    expect(xml).toContain('xmlns:modeler="http://camunda.org/schema/modeler/1.0"');
    expect(xml).toContain('modeler:executionPlatform="Camunda Platform"');
    expect(xml).toContain('modeler:executionPlatformVersion="7.20.0"');
    expect(xml.match(/camunda:historyTimeToLive="180"/g)).toHaveLength(2);
  });

  it('keeps a history time to live the decision already has', async () => {
    const xml = await withDmnTarget(read('camunda/dmn/dinner-decisions.dmn'), 'c7');
    expect(xml).not.toContain('historyTimeToLive="180"');
    expect(xml.match(/camunda:historyTimeToLive="P180D"/g)).toHaveLength(2);
  });

  it('writes the C8 platform attributes and keeps zeebe:versionTag', async () => {
    const xml = await withDmnTarget(read('dmn/c8.dmn'), 'c8');
    expect(xml).toContain('modeler:executionPlatform="Camunda Cloud"');
    expect(xml).toContain('modeler:executionPlatformVersion="8.6.0"');
    expect(xml).toContain('<zeebe:versionTag value="v1" />');
    expect(xml).not.toContain('historyTimeToLive');
  });

  it('keeps camunda:versionTag on C7 and the C7 history time to live', async () => {
    const xml = await withDmnTarget(read('dmn/c7.dmn'), 'c7');
    expect(xml).toContain('camunda:versionTag="v1"');
    // c7.dmn has two decisions, one already with 180; the other gets it.
    expect(xml.match(/camunda:historyTimeToLive="180"/g)).toHaveLength(2);
  });

  it('plain DMN drops the platform attributes and the default history time to live', async () => {
    const c7 = await withDmnTarget(read('dmn/full.dmn'), 'c7');
    const xml = await withDmnTarget(c7, 'none');
    expect(xml).not.toContain('modeler');
    expect(xml).not.toContain('historyTimeToLive');
    expect(dmnHasEngineData(xml)).toBe(false);
  });

  it.each(['none', 'c7', 'c8'] as const)('is idempotent for %s', async (target) => {
    for (const file of ['dmn/full.dmn', 'dmn/nodi.dmn', 'camunda/dmn/dinner-decisions.dmn']) {
      const once = await withDmnTarget(read(file), target);
      expect(await withDmnTarget(once, target)).toBe(once);
    }
  });

  it('migrates DMN 1.1 to 1.3', async () => {
    const xml = await withDmnTarget(read('camunda/dmn/dinner-decisions.dmn'), 'c7');
    expect(xml).toContain('https://www.omg.org/spec/DMN/20191111/MODEL/');
    expect(xml).not.toContain('20151101');
  });
});

describe('detectDmnTarget', () => {
  it('follows modeler:executionPlatform first', async () => {
    expect(detectDmnTarget(await withDmnTarget(read('dmn/full.dmn'), 'c7'))).toBe('c7');
    expect(detectDmnTarget(await withDmnTarget(read('dmn/full.dmn'), 'c8'))).toBe('c8');
  });

  it('follows the used namespace without it', () => {
    expect(detectDmnTarget(read('dmn/c7.dmn'))).toBe('c7');
    expect(detectDmnTarget(read('dmn/c8.dmn'))).toBe('c8');
    expect(detectDmnTarget(read('camunda/dmn/dinner-decisions.dmn'))).toBe('c7');
  });

  it('is none when a namespace is declared and not used', () => {
    expect(detectDmnTarget(read('dmn/full.dmn'))).toBe('none');
    expect(detectDmnTarget(read('dmn/nodi.dmn'))).toBe('none');
  });
});

describe('dmnHasEngineData', () => {
  it('is false for plain DMN and for the history time to live the app writes', async () => {
    expect(dmnHasEngineData(read('dmn/full.dmn'))).toBe(false);
    expect(dmnHasEngineData(await withDmnTarget(read('dmn/full.dmn'), 'c7'))).toBe(false);
    expect(dmnHasEngineData(await withDmnTarget(read('dmn/full.dmn'), 'c8'))).toBe(false);
  });

  it('is true for a version tag, a user history time to live, or a zeebe element', () => {
    expect(dmnHasEngineData(read('dmn/c7.dmn'))).toBe(true);
    expect(dmnHasEngineData(read('dmn/c8.dmn'))).toBe(true);
    expect(dmnHasEngineData(read('camunda/dmn/dinner-decisions.dmn'))).toBe(true);
  });

  it('ignores empty camunda attributes and comments', () => {
    const xml = read('dmn/full.dmn').replace('<input id="Input_1"', '<!-- camunda:foo="x" --><input camunda:inputVariable="" id="Input_1"');
    expect(dmnHasEngineData(xml)).toBe(false);
  });
});
