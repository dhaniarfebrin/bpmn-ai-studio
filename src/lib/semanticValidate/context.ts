import { isSubprocessType } from '../graphSchema';
import type { SemanticGraph, SemanticIssue, SemanticSeverity } from '../semanticValidate';

export type Element = SemanticGraph['elements'][number];

export interface RuleContext {
  graph: SemanticGraph;
  issues: SemanticIssue[];
  elements: SemanticGraph['elements'];
  flows: SemanticGraph['flows'];
  pools: NonNullable<SemanticGraph['pools']>;
  lanes: NonNullable<SemanticGraph['lanes']>;
  elementIds: Set<string>;
  poolIds: Set<string>;
  elementById: Map<string, Element>;
}

// A rule appends to ctx.issues; RULES in semanticValidate.ts fixes their order.
export type SemanticRule = (ctx: RuleContext) => void;

export function createContext(graph: SemanticGraph): RuleContext {
  const elements = graph.elements;
  const pools = graph.pools ?? [];
  return {
    graph,
    issues: [],
    elements,
    flows: graph.flows,
    pools,
    lanes: graph.lanes ?? [],
    elementIds: new Set(elements.map((element) => element.id)),
    poolIds: new Set(pools.map((pool) => pool.id)),
    elementById: new Map(elements.map((element) => [element.id, element])),
  };
}

export function isActivity(type: string): boolean {
  return isSubprocessType(type) || type === 'bpmn:CallActivity' || type.endsWith('Task');
}

export function issue(
  code: string,
  severity: SemanticSeverity,
  message: string,
  ids: { elementId?: string; flowId?: string } = {},
): SemanticIssue {
  return { code, severity, message, ...ids };
}
