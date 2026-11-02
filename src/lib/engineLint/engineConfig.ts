import type { ExecutionTarget } from '../bpmnModdle';

/**
 * Which `bpmnlint-plugin-camunda-compat` config a diagram is checked against. Shared by the
 * in-app check (`engineLint.ts`) and `scripts/validate-bpmn.mjs`, so both pick the same rules.
 */

type Engine = Exclude<ExecutionTarget, 'none'>;

/** `[major, minor]` of an engine version. */
export type EngineVersion = readonly [number, number];

/** Owner minimums. A declared version is used when it is at least this and a config exists for it. */
export const MIN_VERSION: Record<Engine, EngineVersion> = { c7: [7, 20], c8: [8, 6] };

export const CONFIG_PREFIX: Record<Engine, string> = { c7: 'camunda-platform', c8: 'camunda-cloud' };

/** The configs the browser bundle carries (c7 7.20-7.24, c8 8.6-8.11); `ruleCache.ts` is generated for them. */
export const PLAN_CONFIGS = [
  ...[20, 21, 22, 23, 24].map((minor) => `camunda-platform-7-${minor}`),
  ...[6, 7, 8, 9, 10, 11].map((minor) => `camunda-cloud-8-${minor}`),
] as const;

/** `[major, minor]` of `modeler:executionPlatformVersion` on the root element of `xml`, if any. */
export function declaredVersion(xml: string): EngineVersion | undefined {
  const root = /<(?:[\w.-]+:)?definitions\b[^>]*>/.exec(xml)?.[0] ?? '';
  const raw = /\b[\w.-]+:executionPlatformVersion\s*=\s*(["'])(.*?)\1/.exec(root)?.[2];
  return parseVersion(raw);
}

/** `[major, minor]` of a version text such as `7.22.0` or `8.6`; undefined when it is not one. */
export function parseVersion(raw: string | undefined): EngineVersion | undefined {
  const match = raw && /^(\d+)\.(\d+)/.exec(raw.trim());
  return match ? [Number(match[1]), Number(match[2])] : undefined;
}

/**
 * Name of the config for `target`: the newest one in `available` that is not above the declared
 * version, and at least the owner minimum.
 */
export function configNameFor(target: Engine, declared: EngineVersion | undefined, available: readonly string[]): string {
  const [major, minMinor] = MIN_VERSION[target];
  const name = (minor: number) => `${CONFIG_PREFIX[target]}-${major}-${minor}`;
  let minor = minMinor;
  if (declared && declared[0] === major && declared[1] > minMinor) {
    const candidates = available
      .filter((config) => config.startsWith(`${CONFIG_PREFIX[target]}-${major}-`))
      .map((config) => Number(config.split('-').pop()))
      .filter((candidate) => candidate <= declared[1]);
    if (candidates.length > 0) minor = Math.max(...candidates);
  }
  return name(minor);
}
