import { BpmnModdle } from 'bpmn-moddle';
import camundaDescriptor from 'camunda-bpmn-moddle/resources/camunda.json' with { type: 'json' };
import zeebeDescriptor from 'zeebe-bpmn-moddle/resources/zeebe.json' with { type: 'json' };

/**
 * Execution platform a diagram is written for: plain BPMN, Camunda 7 (`camunda:`
 * namespace) or Camunda 8 (`zeebe:` namespace).
 */
export type ExecutionTarget = 'none' | 'c7' | 'c8';

const CAMUNDA_NS = 'http://camunda.org/schema/1.0/bpmn';
const ZEEBE_NS = 'http://camunda.org/schema/zeebe/1.0';

const DESCRIPTORS = {
  c7: { camunda: camundaDescriptor },
  c8: { zeebe: zeebeDescriptor },
} as const;

/**
 * Descriptors for bpmn-js `moddleExtensions` (and the moddle constructor).
 * Only the target's own package is ever returned: the camunda and zeebe packages
 * both define `modelerTemplate` on `bpmn:BaseElement`, so a moddle with both
 * rejects it ("property <modelerTemplate> already defined") and cannot parse
 * `<bpmn:process>`.
 */
export function moddleExtensionsFor(target: ExecutionTarget): Record<string, object> {
  return target === 'none' ? {} : { ...DESCRIPTORS[target] };
}

/** A moddle that knows the target's extension package; `none` is plain BPMN. */
export function createModdle(target: ExecutionTarget): BpmnModdle {
  return target === 'none' ? new BpmnModdle() : new BpmnModdle(moddleExtensionsFor(target));
}

// Values Camunda Modeler writes into `modeler:executionPlatform`. Not present in
// any installed package; taken from Camunda Modeler's output ("Camunda Platform"
// for 7.x, "Camunda Cloud" for 8.x). A version or product number may follow
// ("Camunda Platform 7", "Camunda Cloud 8"); "Camunda Platform 8" is the 8.x product.
function platformTarget(value: string): ExecutionTarget | undefined {
  const match = /^camunda\s+(platform|cloud)\b\s*(\d+)?/i.exec(value.trim());
  if (!match) return undefined;
  const major = match[2];
  if (match[1].toLowerCase() === 'cloud') return major === undefined || major === '8' ? 'c8' : undefined;
  return major === '8' ? 'c8' : major === undefined || major === '7' ? 'c7' : undefined;
}

const NAMESPACES: ReadonlyArray<readonly [string, ExecutionTarget]> = [
  [CAMUNDA_NS, 'c7'],
  [ZEEBE_NS, 'c8'],
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const OPENING_TAG = /<(?:([\w.-]+):)?[\w.-]+((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g;
const ATTRIBUTE_PREFIX = /\s([\w.-]+):[\w.-]+\s*=/g;

// How often each prefix names an element or an attribute. Text, comments and attribute values
// (documentation that mentions "camunda:assignee") are not uses of a namespace.
function prefixUses(xml: string): Map<string, number> {
  const uses = new Map<string, number>();
  const count = (prefix: string | undefined) => {
    if (prefix) uses.set(prefix, (uses.get(prefix) ?? 0) + 1);
  };
  const markup = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  for (const tag of markup.matchAll(OPENING_TAG)) {
    count(tag[1]);
    const attributes = tag[2].replace(/"[^"]*"|'[^']*'/g, '""');
    for (const attribute of attributes.matchAll(ATTRIBUTE_PREFIX)) count(attribute[1]);
  }
  return uses;
}

/**
 * Picks the target of a BPMN file without a full parse. Order:
 * 1. `modeler:executionPlatform` on the root element ("Camunda Platform" is c7,
 *    "Camunda Cloud" is c8, a version or product number may follow, e.g.
 *    "Camunda Platform 7"; any other value is ignored).
 * 2. Declared namespace: `http://camunda.org/schema/1.0/bpmn` is c7,
 *    `http://camunda.org/schema/zeebe/1.0` is c8.
 * 3. Otherwise `none`.
 * A file declaring both namespaces follows step 1 when present; without it the
 * namespace used by more attribute and element names wins (text and attribute
 * values do not count), a tie goes to the one declared first.
 */
export function detectTarget(xml: string): ExecutionTarget {
  const rootTag = /<(?:[\w.-]+:)?definitions\b[^>]*>/.exec(xml)?.[0] ?? '';

  const platform = /\b[\w.-]+:executionPlatform\s*=\s*(["'])(.*?)\1/.exec(rootTag)?.[2];
  const declared = platform ? platformTarget(platform) : undefined;
  if (declared) return declared;

  const uses = prefixUses(xml);
  const found: { target: ExecutionTarget; position: number; uses: number }[] = [];
  for (const [uri, target] of NAMESPACES) {
    const declaration = new RegExp(`xmlns:([\\w.-]+)\\s*=\\s*(["'])${escapeRegExp(uri)}\\2`).exec(xml);
    if (!declaration) continue;
    found.push({ target, position: declaration.index, uses: uses.get(declaration[1]) ?? 0 });
  }
  if (found.length === 0) return 'none';
  found.sort((a, b) => b.uses - a.uses || a.position - b.position);
  return found[0].target;
}
