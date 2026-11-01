import type { ExecutionTarget } from '../bpmnModdle';
import { type DmnElement, parseDmn, serializeDmn } from './dmnModdle';

/**
 * Choosing the engine a DMN file is written for: the `modeler:executionPlatform` pair on the root
 * element (same values and namespace as `engineTarget.ts`, which is not imported here because it
 * pulls in the app store), and the engine attributes a decision needs on that engine.
 */

const MODELER_NAMESPACE = 'http://camunda.org/schema/modeler/1.0';
const PLATFORM_ATTRIBUTE = 'modeler:executionPlatform';
const VERSION_ATTRIBUTE = 'modeler:executionPlatformVersion';
const PLATFORM = { c7: 'Camunda Platform', c8: 'Camunda Cloud' } as const;
const MIN_ENGINE_VERSION = { c7: '7.20.0', c8: '8.6.0' } as const;

const CAMUNDA_NAMESPACE = 'http://camunda.org/schema/1.0/dmn';
const ZEEBE_NAMESPACE = 'http://camunda.org/schema/zeebe/1.0';

/** `camunda:historyTimeToLive` the app writes on a C7 decision that has none (days). */
export const DEFAULT_HISTORY_TIME_TO_LIVE = '180';
const HTTL_ATTRIBUTE = 'camunda:historyTimeToLive';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const OPENING_TAG = /<([\w.-]+(?::[\w.-]+)?)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g;
const ATTRIBUTE = /\s([\w.-]+):([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const withoutComments = (xml: string) => xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '');

function prefixOf(xml: string, uri: string): string | undefined {
  return new RegExp(`xmlns:([\\w.-]+)\\s*=\\s*(["'])${escapeRegExp(uri)}\\2`).exec(xml)?.[1];
}

interface EngineUse {
  /** Element or attribute name with its prefix, e.g. `zeebe:versionTag`. */
  name: string;
  kind: 'element' | 'attribute';
  value: string;
}

// Elements and attributes written with the prefix of the camunda or zeebe namespace.
function engineUses(xml: string, uri: string): EngineUse[] {
  const prefix = prefixOf(xml, uri);
  if (!prefix) return [];
  const uses: EngineUse[] = [];
  for (const tag of withoutComments(xml).matchAll(OPENING_TAG)) {
    if (tag[1].startsWith(`${prefix}:`)) uses.push({ name: tag[1], kind: 'element', value: '' });
    for (const attribute of tag[2].matchAll(ATTRIBUTE)) {
      if (attribute[1] === prefix) uses.push({ name: `${prefix}:${attribute[2]}`, kind: 'attribute', value: attribute[3] ?? attribute[4] ?? '' });
    }
  }
  return uses;
}

function platformTarget(value: string): ExecutionTarget | undefined {
  const match = /^camunda\s+(platform|cloud)\b\s*(\d+)?/i.exec(value.trim());
  if (!match) return undefined;
  const major = match[2];
  if (match[1].toLowerCase() === 'cloud') return major === undefined || major === '8' ? 'c8' : undefined;
  return major === '8' ? 'c8' : major === undefined || major === '7' ? 'c7' : undefined;
}

/**
 * Picks the target of a DMN file without a full parse. `modeler:executionPlatform` on the root
 * element wins ("Camunda Platform" is c7, "Camunda Cloud" is c8). Otherwise the namespace whose
 * prefix names more elements and attributes wins; a file that declares a namespace without using it
 * (Camunda Modeler declares both) is `none`.
 */
export function detectDmnTarget(xml: string): ExecutionTarget {
  const rootTag = /<(?:[\w.-]+:)?definitions\b[^>]*>/.exec(xml)?.[0] ?? '';
  const platform = /\b[\w.-]+:executionPlatform\s*=\s*(["'])(.*?)\1/.exec(rootTag)?.[2];
  const declared = platform ? platformTarget(platform) : undefined;
  if (declared) return declared;
  const c7 = engineUses(xml, CAMUNDA_NAMESPACE).length;
  const c8 = engineUses(xml, ZEEBE_NAMESPACE).length;
  if (c7 === 0 && c8 === 0) return 'none';
  return c8 > c7 ? 'c8' : 'c7';
}

/**
 * Whether the file carries engine data a target switch would lose: any `camunda:` or `zeebe:`
 * element, or attribute with a value, except the history time to live this app writes itself.
 * Empty attributes (`camunda:inputVariable=""`) and `modeler:` attributes are not engine data.
 */
export function dmnHasEngineData(xml: string): boolean {
  return [CAMUNDA_NAMESPACE, ZEEBE_NAMESPACE].some((uri) =>
    engineUses(xml, uri).some((use) => {
      if (use.kind === 'element') return true;
      if (use.value === '') return false;
      return !(use.name.endsWith(':historyTimeToLive') && use.value === DEFAULT_HISTORY_TIME_TO_LIVE);
    }),
  );
}

const decisionsOf = (definitions: DmnElement) =>
  ((definitions.drgElement as DmnElement[] | undefined) ?? []).filter((element) => element.$type === 'dmn:Decision');

/**
 * `definitions` written for `target`: the `modeler:executionPlatform` pair on the root (plain DMN
 * drops both and the app's own default history time to live), and on c7 a
 * `camunda:historyTimeToLive` on every decision without one. The tree must come from
 * `createDmnModdle(target)`. Mutates and returns `definitions`.
 */
export function applyDmnTarget(definitions: DmnElement, target: ExecutionTarget): DmnElement {
  const attrs = definitions.$attrs;
  delete attrs[PLATFORM_ATTRIBUTE];
  delete attrs[VERSION_ATTRIBUTE];
  if (target === 'none') {
    // The namespace was only declared for these two attributes.
    delete attrs['xmlns:modeler'];
    for (const decision of decisionsOf(definitions)) {
      if (decision.$attrs[HTTL_ATTRIBUTE] === DEFAULT_HISTORY_TIME_TO_LIVE) delete decision.$attrs[HTTL_ATTRIBUTE];
    }
    return definitions;
  }
  attrs['xmlns:modeler'] = MODELER_NAMESPACE;
  attrs[PLATFORM_ATTRIBUTE] = PLATFORM[target];
  attrs[VERSION_ATTRIBUTE] = MIN_ENGINE_VERSION[target];
  if (target === 'c7') {
    for (const decision of decisionsOf(definitions)) {
      if (!decision.get(HTTL_ATTRIBUTE)) decision.set(HTTL_ATTRIBUTE, DEFAULT_HISTORY_TIME_TO_LIVE);
    }
  }
  return definitions;
}

/**
 * `xml` written for `target` (see `applyDmnTarget`). DMN 1.1 and 1.2 are migrated to 1.3 on the way.
 * Idempotent: a second call returns the same text. Rejects when the XML cannot be parsed.
 */
export async function withDmnTarget(xml: string, target: ExecutionTarget): Promise<string> {
  const { definitions } = await parseDmn(xml, target);
  return serializeDmn(applyDmnTarget(definitions, target));
}
