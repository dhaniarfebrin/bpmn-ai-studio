import { decisionSignals } from './decisionSignals';
import { stickyApplies, type StickyRoute } from './stickyRoute';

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
  /** The form workspace is open. */
  formWorkspaceOpen?: boolean;
  /** Fields are selected in the form workspace. */
  formFieldsSelected?: boolean;
  /** The prompt carries a form signal (`formSignals(...).hit`). */
  formSignal?: boolean;
  /** The last assistant turn was a form or decisions turn: a short follow-up continues it. */
  sticky?: StickyRoute;
}

/**
 * One router call when the prompt carries a signal, the user is working in the decisions or in a form, or asks
 * about the decisions, or the last assistant turn was about forms or decisions and this prompt is a short follow-up.
 */
export function shouldRoute({
  prompt,
  workspaceOpen,
  selectionHasBrt,
  hasDecisions,
  questionShaped,
  formWorkspaceOpen = false,
  formFieldsSelected = false,
  formSignal = false,
  sticky,
}: RouteGateInput): boolean {
  return (
    workspaceOpen ||
    selectionHasBrt ||
    (hasDecisions && questionShaped) ||
    decisionSignals(prompt).hit ||
    formWorkspaceOpen ||
    formFieldsSelected ||
    formSignal ||
    (sticky !== undefined && stickyApplies(prompt))
  );
}

export type RouteIntent = 'talk' | 'modify';
export type RouteKind = 'bpmn' | 'dmn' | 'both' | 'form';

export interface RouteDecision {
  /** A decision the request needs; `brtId` is the Business Rule Task that gets it, when the request names one. */
  name: string;
  brtId?: string;
}

export interface RouteForm {
  /** "create" makes or rewrites whole forms; "change" edits some fields. */
  action: 'create' | 'change';
  /** The User Task names the request names; empty means the selected task or the open form. */
  tasks: string[];
  /** The request means every User Task. */
  all: boolean;
}

export interface RouteResult {
  intent: RouteIntent;
  kind: RouteKind;
  decisions: RouteDecision[];
  /** Only when `kind` is "form". */
  form?: RouteForm;
}

/** What a failed or unreadable router reply means: edit the diagram. */
export const ROUTE_FALLBACK: RouteResult = { intent: 'modify', kind: 'bpmn', decisions: [] };

const MAX_ROUTED_DECISIONS = 3;
const MAX_ROUTED_TASKS = 5;
const NAME_CHARS = 120;

/** Reads the router's JSON. Anything unusable is the fallback; a stray field is ignored. */
export function parseRoute(value: unknown): RouteResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ROUTE_FALLBACK;
  const raw = value as { intent?: unknown; kind?: unknown; decisions?: unknown; form?: unknown };
  const intent: RouteIntent = raw.intent === 'talk' ? 'talk' : 'modify';
  const kind: RouteKind = raw.kind === 'dmn' || raw.kind === 'both' || raw.kind === 'form' ? raw.kind : 'bpmn';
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
  return kind === 'form' ? { intent, kind, decisions, form: parseRouteForm(raw.form) } : { intent, kind, decisions };
}

function parseRouteForm(value: unknown): RouteForm {
  const raw = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const tasks: string[] = [];
  if (Array.isArray(raw.tasks)) {
    for (const item of raw.tasks) {
      if (typeof item !== 'string' || !item.trim()) continue;
      tasks.push(item.trim().slice(0, NAME_CHARS));
      if (tasks.length >= MAX_ROUTED_TASKS) break;
    }
  }
  return { action: raw.action === 'create' ? 'create' : 'change', tasks, all: raw.all === true };
}
