import type { LinkableDecision } from '@/lib/dmn/decisionLink';

/**
 * The decisions of a stored DMN document as the Decision tab and the target change need them: id, name, what
 * the logic is, and what a link reads from it (hit policy, outputs). A light read of the XML (DOMParser, no
 * dmn-moddle), so the process view can offer the decisions without loading the DMN stack.
 */

export interface CatalogDecision extends LinkableDecision {
  name: string;
  logic: 'table' | 'literal' | 'other';
  rules?: number;
}

const childrenNamed = (parent: Element, name: string): Element[] =>
  [...parent.children].filter((child) => child.localName === name);

/** The decisions of `xml`, in document order. Empty when the text is not XML. */
export function listDecisions(xml: string | null | undefined): CatalogDecision[] {
  if (!xml || typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return [];
  const out: CatalogDecision[] = [];
  for (const node of doc.getElementsByTagName('*')) {
    if (node.localName !== 'decision') continue;
    const id = node.getAttribute('id');
    if (!id) continue;
    const decision: CatalogDecision = { id, name: node.getAttribute('name') ?? '', logic: 'other' };
    const table = childrenNamed(node, 'decisionTable')[0];
    const literal = childrenNamed(node, 'literalExpression')[0];
    if (table) {
      decision.logic = 'table';
      decision.rules = childrenNamed(table, 'rule').length;
      decision.table = {
        hitPolicy: table.getAttribute('hitPolicy') ?? 'UNIQUE',
        ...(table.getAttribute('aggregation') ? { aggregation: table.getAttribute('aggregation') as string } : {}),
        outputs: childrenNamed(table, 'output').map((output) => ({
          name: output.getAttribute('name') ?? undefined,
          label: output.getAttribute('label') ?? undefined,
        })),
      };
    } else if (literal) {
      decision.logic = 'literal';
      const variable = childrenNamed(node, 'variable')[0]?.getAttribute('name');
      if (variable) decision.literal = { variable };
    }
    out.push(decision);
  }
  return out;
}
