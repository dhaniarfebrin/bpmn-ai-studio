import { BpmnModdle } from 'bpmn-moddle';
import camundaDescriptor from 'camunda-bpmn-moddle/resources/camunda.json';
import zeebeDescriptor from 'zeebe-bpmn-moddle/resources/zeebe.json';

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
// for 7.x, "Camunda Cloud" for 8.x).
const PLATFORMS: Record<string, ExecutionTarget> = {
  'camunda platform': 'c7',
  'camunda cloud': 'c8',
};

const NAMESPACES: ReadonlyArray<readonly [string, ExecutionTarget]> = [
  [CAMUNDA_NS, 'c7'],
  [ZEEBE_NS, 'c8'],
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Picks the target of a BPMN file without a full parse. Order:
 * 1. `modeler:executionPlatform` on the root element ("Camunda Platform" is c7,
 *    "Camunda Cloud" is c8; any other value is ignored).
 * 2. Declared namespace: `http://camunda.org/schema/1.0/bpmn` is c7,
 *    `http://camunda.org/schema/zeebe/1.0` is c8.
 * 3. Otherwise `none`.
 * A file declaring both namespaces follows step 1 when present; without it the
 * namespace used by more attributes and elements wins, a tie goes to the one
 * declared first.
 */
export function detectTarget(xml: string): ExecutionTarget {
  const rootTag = /<(?:[\w.-]+:)?definitions\b[^>]*>/.exec(xml)?.[0] ?? '';

  const platform = /\b[\w.-]+:executionPlatform\s*=\s*(["'])(.*?)\1/.exec(rootTag)?.[2];
  const declared = platform ? PLATFORMS[platform.trim().toLowerCase()] : undefined;
  if (declared) return declared;

  const found: { target: ExecutionTarget; position: number; uses: number }[] = [];
  for (const [uri, target] of NAMESPACES) {
    const declaration = new RegExp(`xmlns:([\\w.-]+)\\s*=\\s*(["'])${escapeRegExp(uri)}\\2`).exec(xml);
    if (!declaration) continue;
    const prefix = escapeRegExp(declaration[1]);
    const uses = xml.match(new RegExp(`[<\\s]${prefix}:[\\w.-]+`, 'g'))?.length ?? 0;
    found.push({ target, position: declaration.index, uses });
  }
  if (found.length === 0) return 'none';
  found.sort((a, b) => b.uses - a.uses || a.position - b.position);
  return found[0].target;
}
