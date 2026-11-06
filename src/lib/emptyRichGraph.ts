import type { RichGraph } from './richGraphSchema';

// The graph stored with the snapshot of an empty canvas; restoring it never reads this graph.
export function emptyRichGraph(): RichGraph {
  const now = new Date().toISOString();
  return {
    version: 1,
    description: '',
    meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
    process: { id: 'Process_1', name: '', kind: 'process' },
    elements: [],
    flows: [],
  };
}
