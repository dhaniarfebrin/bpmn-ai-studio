import {
  captureCanvasPositions,
  readXml,
  renderToModeler,
  restoreCanvasPositions,
  type ShapePosition,
} from '@/features/bpmn/canvasSync';
import { sameContainerStructure } from '@/lib/graphDiff';
import { recordDiagnostic } from '@/lib/diagnostics';
import type { RichGraph } from '@/lib/richGraphSchema';
import { checkAppliedState } from '@/lib/stateInvariant';
import type { AppliedCanvas } from './types';

// Call only right after a programmatic canvas change: the stored graph is the
// truth, so a divergent canvas is re-rendered from it. Pass checkCanvas false
// when the canvas may hold a manual draft: that draft is never discarded, so
// only the applied graph is re-synced. Returns true when it healed.
export async function healIfDiverged(
  modeler: unknown,
  stored: RichGraph,
  applied: AppliedCanvas,
  reason: string,
  { checkCanvas = true }: { checkCanvas?: boolean } = {},
): Promise<boolean> {
  const liveXml = checkCanvas ? await readXml(modeler) : null;
  const appliedGraph = applied.graph();
  const mismatches = await checkAppliedState({ liveXml, stored, applied: appliedGraph });
  if (mismatches.length === 0) return false;
  recordDiagnostic('warn', 'State divergence', `${reason}: ${mismatches.join('; ')}`);
  if (!checkCanvas) {
    applied.commitGraph(stored);
    return true;
  }
  // Same containers: shapes keep their (possibly manual) positions, as in applyResult.
  const positions =
    appliedGraph && sameContainerStructure(appliedGraph, stored)
      ? captureCanvasPositions(modeler)
      : new Map<string, ShapePosition>();
  await renderToModeler(modeler, stored);
  restoreCanvasPositions(modeler, positions);
  applied.commitApplied(stored, await readXml(modeler));
  return true;
}
