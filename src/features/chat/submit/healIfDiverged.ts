import { readXml, renderToModeler } from '@/features/bpmn/canvasSync';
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
  const mismatches = await checkAppliedState({ liveXml, stored, applied: applied.graph() });
  if (mismatches.length === 0) return false;
  recordDiagnostic('warn', 'State divergence', `${reason}: ${mismatches.join('; ')}`);
  if (!checkCanvas) {
    applied.commitGraph(stored);
    return true;
  }
  await renderToModeler(modeler, stored);
  applied.commitApplied(stored, await readXml(modeler));
  return true;
}
