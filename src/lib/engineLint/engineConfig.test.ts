import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { cache } from './ruleCache';
import { configNameFor, declaredVersion, MIN_VERSION, parseVersion, PLAN_CONFIGS } from './engineConfig';

const require = createRequire(import.meta.url);
const pluginConfigs = Object.keys(require('bpmnlint-plugin-camunda-compat').configs) as string[];

const defs = (attrs: string) =>
  `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="d" ${attrs}></bpmn:definitions>`;

describe('configNameFor', () => {
  it('uses the owner minimum without a declared version, and for one below it', () => {
    expect(configNameFor('c7', undefined, pluginConfigs)).toBe('camunda-platform-7-20');
    expect(configNameFor('c8', undefined, pluginConfigs)).toBe('camunda-cloud-8-6');
    expect(configNameFor('c7', [7, 15], pluginConfigs)).toBe('camunda-platform-7-20');
    expect(configNameFor('c8', [1, 1], pluginConfigs)).toBe('camunda-cloud-8-6');
    expect(MIN_VERSION).toEqual({ c7: [7, 20], c8: [8, 6] });
  });

  it('uses the declared version when it is at least the minimum and the engine is the same', () => {
    expect(configNameFor('c7', [7, 22], pluginConfigs)).toBe('camunda-platform-7-22');
    expect(configNameFor('c8', [8, 8], pluginConfigs)).toBe('camunda-cloud-8-8');
    expect(configNameFor('c8', [7, 22], pluginConfigs)).toBe('camunda-cloud-8-6');
  });

  it('falls back to the newest config not above the declared version', () => {
    expect(configNameFor('c7', [7, 99], PLAN_CONFIGS)).toBe('camunda-platform-7-24');
    expect(configNameFor('c8', [8, 99], PLAN_CONFIGS)).toBe('camunda-cloud-8-11');
    expect(configNameFor('c8', [8, 8], ['camunda-cloud-8-6', 'camunda-cloud-8-7'])).toBe('camunda-cloud-8-7');
  });
});

describe('declaredVersion and parseVersion', () => {
  it('reads modeler:executionPlatformVersion off the root element', () => {
    expect(declaredVersion(defs('modeler:executionPlatformVersion="8.8.0"'))).toEqual([8, 8]);
    expect(declaredVersion(defs("modeler:executionPlatformVersion='7.22.1'"))).toEqual([7, 22]);
    expect(declaredVersion(defs(''))).toBeUndefined();
    expect(parseVersion('8.6')).toEqual([8, 6]);
    expect(parseVersion(' 7.20.0 ')).toEqual([7, 20]);
    expect(parseVersion('latest')).toBeUndefined();
    expect(parseVersion(undefined)).toBeUndefined();
  });
});

describe('the generated rule cache', () => {
  it('has a config for every plan config, none of them extra, and a rule for each one it names', () => {
    const configs = Object.keys(cache).filter((key) => key.startsWith('config:'));
    expect(configs.sort()).toEqual([...PLAN_CONFIGS].map((name) => `config:bpmnlint-plugin-camunda-compat/${name}`).sort());
    for (const key of configs) {
      const { rules } = cache[key] as { rules: Record<string, unknown> };
      for (const rule of Object.keys(rules)) {
        expect(cache[`rule:bpmnlint-plugin-camunda-compat/${rule}`], rule).toBeDefined();
      }
    }
  });

  it('matches the plugin: re-run scripts/gen-engine-lint-cache.mjs after an upgrade', () => {
    const plugin = require('bpmnlint-plugin-camunda-compat') as { configs: Record<string, { rules: Record<string, unknown> }> };
    for (const name of PLAN_CONFIGS) {
      const cached = (cache[`config:bpmnlint-plugin-camunda-compat/${name}`] as { rules: Record<string, unknown> }).rules;
      const { 'bpmnlint/start-event-required': _dropped, ...expected } = plugin.configs[name].rules;
      void _dropped;
      expect(cached, name).toEqual(expected);
    }
  });
});
