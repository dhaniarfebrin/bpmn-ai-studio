import type { GraphOp } from './graphDiff';
import { validateLayoutXml, type LayoutIssue } from './layoutValidate';

// Shapes or connections that come, go or reconnect need room in the arrangement.
// Renames, types and properties move nothing. Moving an element to another lane or
// parent counts too: its old position lies in the wrong container.
const REPARENT_FIELDS = ['laneId', 'subprocessId', 'attachedTo'];

const isStructuralOp = (op: GraphOp): boolean =>
  // Every op that is not an update creates or removes an element or a flow.
  op.kind === 'update-flow'
    ? 'from' in op.patch || 'to' in op.patch
    : op.kind === 'update-element'
      ? REPARENT_FIELDS.some((field) => field in op.patch)
      : true;

export function isStructuralEdit(ops: GraphOp[], containersChanged: boolean): boolean {
  return containersChanged || ops.some(isStructuralOp);
}

// Canvas ids of the shapes and connections an edit created, reconnected or moved to another container:
// the only ones whose routes need computing again when the positions on the canvas are kept.
export function restructuredIds(ops: GraphOp[]): string[] {
  return ops.flatMap((op) => {
    if (!isStructuralOp(op) || op.kind === 'remove-element' || op.kind === 'remove-flow') return [];
    return op.kind === 'create-element' ? [op.element.id] : op.kind === 'create-flow' ? [op.flow.id] : [op.id];
  });
}

// Canvas ids of the shapes an edit created.
export const createdElementIds = (ops: GraphOp[]): string[] =>
  ops.flatMap((op) => (op.kind === 'create-element' ? [op.element.id] : []));

// A diagram the user never arranged has no positions worth keeping: lay it out again.
export function needsFreshLayout(arrangedByHand: boolean, structural: boolean): boolean {
  return structural && !arrangedByHand;
}

// Problems an edit can cause by dropping new content into a kept arrangement. An edge-through-shape issue
// names one crossed node, so each crossed node counts on its own. Two branches sharing a line
// (`edge-overlap`) is cosmetic: bpmn-js routes a new gateway branch beside the existing one, and
// tidying a hand-arranged canvas for that would throw the arrangement away.
const WATCHED = new Set([
  'node-overlap',
  'edge-through-shape',
  'node-outside-lane',
  'subprocess-child-overlap',
]);

// Words sorted, so "nodes a and b overlap" equals "nodes b and a overlap". An overlap names
// both nodes in the message; an edge-through-shape message names only the node, the edge is the subject.
const issueKey = (issue: LayoutIssue) =>
  `${issue.code}|${issue.code === 'edge-through-shape' ? issue.subject : ''}|${issue.message.split(' ').sort().join(' ')}`;

// Watched issues the edit added. A problem the canvas already had
// is not the edit's doing. Fails open: an unreadable canvas reports nothing.
export async function layoutRegressions(
  beforeXml: string | null,
  afterXml: string | null,
): Promise<LayoutIssue[]> {
  if (!beforeXml || !afterXml) return [];
  try {
    const [before, after] = await Promise.all([validateLayoutXml(beforeXml), validateLayoutXml(afterXml)]);
    const known = new Set(before.issues.map(issueKey));
    return after.issues.filter((issue) => WATCHED.has(issue.code) && !known.has(issueKey(issue)));
  } catch {
    return [];
  }
}
