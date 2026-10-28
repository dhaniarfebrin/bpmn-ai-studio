import type { GraphOp } from './graphDiff';
import { validateLayoutXml, type LayoutIssue } from './layoutValidate';

// Shapes or connections that come, go or reconnect need room in the arrangement.
// Renames, types and properties move nothing. Moving an element to another lane or
// parent counts too: its old position lies in the wrong container.
const REPARENT_FIELDS = ['laneId', 'subprocessId', 'attachedTo'];

export function isStructuralEdit(ops: GraphOp[], containersChanged: boolean): boolean {
  return (
    containersChanged ||
    // Every other op creates or removes an element or a flow.
    ops.some((op) =>
      op.kind === 'update-flow'
        ? 'from' in op.patch || 'to' in op.patch
        : op.kind === 'update-element'
          ? REPARENT_FIELDS.some((field) => field in op.patch)
          : true,
    )
  );
}

// A diagram the user never arranged has no positions worth keeping: lay it out again.
export function needsFreshLayout(arrangedByHand: boolean, structural: boolean): boolean {
  return structural && !arrangedByHand;
}

const WATCHED = new Set(['node-overlap', 'edge-through-shape']);

// Words sorted, so "nodes a and b overlap" equals "nodes b and a overlap". An overlap names
// both nodes in the message; an edge-through-shape message names only the node, the edge is the subject.
const issueKey = (issue: LayoutIssue) =>
  `${issue.code}|${issue.code === 'edge-through-shape' ? issue.subject : ''}|${issue.message.split(' ').sort().join(' ')}`;

// Overlap and edge-through-shape issues the edit added. A problem the canvas already had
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
