import { RichGraph } from './richGraphSchema';

/**
 * Returns an edit-ready copy of the graph: layout, element descriptions and
 * custom attributes are dropped, and edit history is cleared. The input is
 * never mutated.
 */
export function stripForEdit(g: RichGraph): RichGraph {
  const graph = structuredClone(g);

  graph.meta = { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] };

  for (const element of graph.elements) {
    delete element.layout;
    delete element.description;
    if (element.attributes) delete element.attributes.custom;
  }

  const parsed = RichGraph.safeParse(graph);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue.path.join('.') || '(root)';
    throw new Error(`stripForEdit: invalid field "${field}": ${issue.message}`);
  }
  return parsed.data;
}
