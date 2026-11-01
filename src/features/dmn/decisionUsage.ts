import { readLink } from '@/lib/dmn/decisionLink';
import type { RichGraph } from '@/lib/richGraphSchema';

/**
 * Who uses a decision, and the id rules behind "change the id" and "delete the decision": both ask first when a
 * Business Rule Task links to the decision, and neither rewrites other documents (owner decision).
 */

export interface DecisionUser {
  id: string;
  name: string;
}

const BRT = 'bpmn:BusinessRuleTask';

/** The Business Rule Tasks of the diagram that link to `decisionId`, in diagram order. */
export function decisionUsers(graph: RichGraph | null | undefined, decisionId: string): DecisionUser[] {
  if (!graph) return [];
  const target = graph.target ?? 'none';
  return graph.elements
    .filter((element) => element.type === BRT && readLink(element, target)?.decisionId === decisionId)
    .map((element) => ({ id: element.id, name: element.name.trim() || element.id }));
}

/** Ids that were in `before` and are gone from `after`. */
export function removedIds(before: Iterable<string>, after: Iterable<string>): string[] {
  const kept = new Set(after);
  return [...before].filter((id) => !kept.has(id));
}

const NCNAME = /^[\p{L}_][\p{L}\p{N}_.\-·]*$/u;

export type IdCheck = 'ok' | 'empty' | 'invalid' | 'taken';

/** Every `id="..."` in a document. */
export function idsInXml(xml: string): Set<string> {
  return new Set([...xml.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2] ?? ''));
}

/** Whether `next` can replace `current` as the id of a decision in the document `xml`. */
export function checkDecisionId(xml: string, current: string, next: string): IdCheck {
  const id = next.trim();
  if (!id) return 'empty';
  if (!NCNAME.test(id)) return 'invalid';
  if (id !== current && idsInXml(xml).has(id)) return 'taken';
  return 'ok';
}

interface Node {
  [key: string]: unknown;
}

/**
 * Points every `href="#old"` of a parsed DMN tree at the new id (requirements, decision service members).
 * dmn-js renames the element, not the references to it. Returns how many it changed.
 */
export function retargetReferences(root: unknown, oldId: string, newId: string): number {
  const seen = new Set<unknown>();
  let changed = 0;
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const node = value as Node;
    if (typeof node.$type === 'string' && node.href === `#${oldId}`) {
      node.href = `#${newId}`;
      changed += 1;
    }
    for (const [key, child] of Object.entries(node)) {
      // Back references and the diagram interchange part hold no hrefs, and walking them loops.
      if (key.startsWith('$') || key === 'di' || key === 'dmnDI') continue;
      visit(child);
    }
  };
  visit(root);
  return changed;
}
