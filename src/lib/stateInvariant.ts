import { comparableGraph, describeOp, semanticGraphMismatches } from './applyVerify';
import { decorate } from './bpmnDecorate';
import { alignContainerIds } from './containerIds';
import { extMismatches } from './extDigest';
import { diffGraphs } from './graphDiff';
import { graphToXml } from './graphToXml';
import { importBpmnXml } from './bpmnImport';
import { normalizeRichGraph } from './richGraphNormalize';
import type { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

// Containers the canvas is missing: pools by id or name (a canvas drawn before the renderer kept
// pool ids has them under other ids), lanes by id. Extra containers are not reported: the renderer adds
// its own (a default lane for an empty pool, a pool around a lone process).
function missingContainers(live: RichGraph, expected: RichGraph): string[] {
  const liveNames = (live.pools ?? []).map((pool) => pool.name);
  const livePools = new Set((live.pools ?? []).map((pool) => pool.id));
  const liveLanes = new Set((live.lanes ?? []).map((lane) => lane.id));
  return [
    ...(expected.pools ?? [])
      .filter((pool) => !livePools.has(pool.id) && !liveNames.includes(pool.name))
      .map((pool) => `canvas: pool "${pool.name}" missing`),
    ...(expected.lanes ?? [])
      .filter((lane) => !liveLanes.has(lane.id))
      .map((lane) => `canvas: lane "${lane.name}" missing`),
  ];
}

// What the stored graph renders to, re-imported. The canvas is compared with
// this, so a renderer limit (a graph that cannot round-trip) is not a
// divergence. Layout only moves shapes, so the plain render (decorated, like the canvas) is enough.
// Cached per graph object: a stored graph is never mutated in place.
const expectedRenders = new WeakMap<RichGraph, Promise<RichGraph>>();
function expectedRender(stored: RichGraph): Promise<RichGraph> {
  let expected = expectedRenders.get(stored);
  if (!expected) {
    expected = (async () => {
      const { graph: normalized } = normalizeRichGraph(stored);
      const { xml } = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
      return (await importBpmnXml(xml)).graph;
    })();
    expectedRenders.set(stored, expected);
  }
  return expected;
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
    // The ops above carry engine data only when the diff sees it; the stripped graphs do not.
    mismatches.push(...extMismatches(applied, stored).map((m) => `stored vs applied: ${m}`));
  }
  if (liveXml !== null) {
    try {
      // The live XML is parsed once for both checks.
      const [{ graph: live }, expected] = await Promise.all([
        importBpmnXml(liveXml),
        expectedRender(stored),
      ]);
      const prepared = (g: RichGraph) => normalizeRichGraph(g).graph;
      mismatches.push(...semanticGraphMismatches(live, expected).map((m) => `canvas: ${m}`));
      mismatches.push(
        ...missingContainers(prepared(alignContainerIds(live, expected)), prepared(expected)),
      );
    } catch (err) {
      mismatches.push(`canvas check failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return mismatches;
}
