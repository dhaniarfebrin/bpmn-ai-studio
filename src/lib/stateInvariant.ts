import { comparableGraph, describeOp, semanticMismatches } from './applyVerify';
import { alignContainerIds } from './containerIds';
import { diffGraphs } from './graphDiff';
import { importBpmnXml } from './bpmnImport';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';

// Containers the canvas is missing: pools by name (the renderer rewrites pool
// ids), lanes by id. Extra containers are not reported: the renderer adds
// its own (a default lane for an empty pool, a pool around a lone process).
function missingContainers(live: RichGraph, stored: RichGraph): string[] {
  const liveNames = (live.pools ?? []).map((pool) => pool.name);
  const liveLanes = new Set((live.lanes ?? []).map((lane) => lane.id));
  return [
    ...(stored.pools ?? [])
      .filter((pool) => !liveNames.includes(pool.name))
      .map((pool) => `canvas: pool "${pool.name}" missing`),
    ...(stored.lanes ?? [])
      .filter((lane) => !liveLanes.has(lane.id))
      .map((lane) => `canvas: lane "${lane.name}" missing`),
  ];
}

// Human-readable differences between the stored graph, the graph the app
// believes is applied, and the live canvas. Empty means they agree. A null
// liveXml skips the canvas check (for a canvas that may hold a manual draft).
export async function checkAppliedState({
  liveXml,
  stored,
  applied,
}: {
  liveXml: string | null;
  stored: RichGraph | null;
  applied: RichGraph | null;
}): Promise<string[]> {
  if (!stored) return [];
  const mismatches: string[] = [];
  if (applied) {
    const diff = diffGraphs(comparableGraph(applied), comparableGraph(stored));
    mismatches.push(...diff.ops.map((op) => `stored vs applied: ${describeOp(op)}`));
    if (diff.containersChanged) mismatches.push('stored vs applied: pools, lanes or process differ');
  }
  if (liveXml !== null) {
    try {
      mismatches.push(...(await semanticMismatches(liveXml, stored)).map((m) => `canvas: ${m}`));
      const { graph } = await importBpmnXml(liveXml);
      const prepared = (g: RichGraph) => normalizeRichGraph(g).graph;
      mismatches.push(
        ...missingContainers(prepared(alignContainerIds(graph, stored)), prepared(stored)),
      );
    } catch (err) {
      mismatches.push(`canvas unreadable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return mismatches;
}
