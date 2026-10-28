import {
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
  type ShapePosition,
} from '@/features/bpmn/canvasSync';
import { markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { sameContainerStructure } from '@/lib/graphDiff';
import type { RichGraph } from '@/lib/richGraphSchema';
import { checkAppliedState } from '@/lib/stateInvariant';
import type { AppliedCanvas } from './types';

// Circuit breaker: each stored revision is healed at most once. A mismatch
// that survives a heal is logged as persistent and never re-rendered again.
// ponytail: grows by one key per healed revision; only divergent ones count.
const healedRevisions = new Set<string>();

// Call only right after a programmatic canvas change: the stored graph is the
// truth, so a divergent canvas is re-rendered from it. Pass checkCanvas false
// when the canvas may hold a manual draft: that draft is never discarded, so
// only the applied graph is re-synced. Never throws: a failed heal is logged
// and the committed state stays. Returns true when it healed.
async function healOnce(
  modeler: unknown,
  stored: RichGraph,
  applied: AppliedCanvas,
  reason: string,
  { checkCanvas = true }: { checkCanvas?: boolean } = {},
): Promise<boolean> {
  const check = async () =>
    checkAppliedState({
      liveXml: checkCanvas ? await readXml(modeler) : null,
      stored,
      applied: applied.graph(),
    });
  const appliedGraph = applied.graph();
  const mismatches = await check();
  if (mismatches.length === 0) return false;
  const revision = stored.meta.updatedAt;
  if (healedRevisions.has(revision)) {
    recordDiagnostic('info', 'State heal skipped', `${reason}: revision already healed once`);
    return false;
  }
  healedRevisions.add(revision);
  recordDiagnostic('warn', 'State divergence', `${reason}: ${mismatches.join('; ')}`);
  if (!checkCanvas) {
    applied.commitGraph(stored);
    return true;
  }
  try {
    // Same containers: shapes keep their (possibly manual) positions, as in applyResult.
    const positions =
      appliedGraph && sameContainerStructure(appliedGraph, stored)
        ? captureCanvasPositions(modeler)
        : new Map<string, ShapePosition>();
    // The position restore moves shapes; it must not become a manual draft.
    await runProgrammaticRender(async () => {
      await renderToModeler(modeler, stored);
      restoreCanvasPositions(modeler, positions);
      markProgrammaticCanvasXml(await readXml(modeler));
    });
    applied.commitApplied(stored, await readXml(modeler));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    recordDiagnostic('error', 'State heal failed', `${reason}: ${message}`);
    return false;
  }
  const remaining = await check();
  if (remaining.length > 0) {
    recordDiagnostic('warn', 'State divergence persists', `${reason}: ${remaining.join('; ')}`);
  }
  return true;
}

/** Never throws: a failed check or heal is logged and reported as "not healed". */
export async function healIfDiverged(
  ...args: Parameters<typeof healOnce>
): Promise<boolean> {
  try {
    return await healOnce(...args);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    recordDiagnostic('error', 'State heal failed', `${args[3]}: ${message}`);
    return false;
  }
}
