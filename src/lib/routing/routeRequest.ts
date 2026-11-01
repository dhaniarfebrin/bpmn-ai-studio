import { decisionSignals } from './decisionSignals';

/**
 * Routing of one chat request between the diagram and the decisions. The gate decides whether the router model is
 * asked at all; the reply says what the request is. Failure of the router is never a failure of the request: it
 * falls back to what the app did before (a diagram edit, or a question when the prompt reads like one).
 */

export interface RouteGateInput {
  prompt: string;
  /** The Decisions workspace is open. */
  workspaceOpen: boolean;
  /** A Business Rule Task is selected on the canvas. */
  selectionHasBrt: boolean;
  /** The diagram has decisions. */
  hasDecisions: boolean;
  /** The prompt reads like a question. */
  questionShaped: boolean;
}

/** One router call when the prompt carries a signal, the user is working in the decisions, or asks about them. */
export function shouldRoute({ prompt, workspaceOpen, selectionHasBrt, hasDecisions, questionShaped }: RouteGateInput): boolean {
  return workspaceOpen || selectionHasBrt || (hasDecisions && questionShaped) || decisionSignals(prompt).hit;
}

export type RouteIntent = 'talk' | 'modify';
export type RouteKind = 'bpmn' | 'dmn' | 'both';

export interface RouteDecision {
  /** A decision the request needs; `brtId` is the Business Rule Task that gets it, when the request names one. */
  name: string;
  brtId?: string;
}

export interface RouteResult {
  intent: RouteIntent;
  kind: RouteKind;
  decisions: RouteDecision[];
}

/** What a failed or unreadable router reply means: edit the diagram. */
export const ROUTE_FALLBACK: RouteResult = { intent: 'modify', kind: 'bpmn', decisions: [] };

const MAX_ROUTED_DECISIONS = 3;
const NAME_CHARS = 120;

/** Reads the router's JSON. Anything unusable is the fallback; a stray field is ignored. */
export function parseRoute(value: unknown): RouteResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ROUTE_FALLBACK;
  const raw = value as { intent?: unknown; kind?: unknown; decisions?: unknown };
  const intent: RouteIntent = raw.intent === 'talk' ? 'talk' : 'modify';
  const kind: RouteKind = raw.kind === 'dmn' || raw.kind === 'both' ? raw.kind : 'bpmn';
  const decisions: RouteDecision[] = [];
  if (Array.isArray(raw.decisions)) {
    for (const item of raw.decisions) {
      if (typeof item !== 'object' || item === null) continue;
      const { name, brtId } = item as { name?: unknown; brtId?: unknown };
      if (typeof name !== 'string' || !name.trim()) continue;
      decisions.push({
        name: name.trim().slice(0, NAME_CHARS),
        ...(typeof brtId === 'string' && brtId.trim() ? { brtId: brtId.trim() } : {}),
      });
      if (decisions.length >= MAX_ROUTED_DECISIONS) break;
    }
  }
  return { intent, kind, decisions };
}
