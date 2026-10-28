import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { readXml } from '@/features/bpmn/canvasSync';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { FALLBACK, describeOp, semanticMismatches } from '@/lib/applyVerify';
import { markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import type { GraphOp } from '@/lib/graphDiff';
import type { RichGraph } from '@/lib/richGraphSchema';

// Replays ops in place on the live canvas and checks the result against the target graph.
// Returns null on success. On failure it restores the canvas as it was before and says why.
export async function replayOps(
  modeler: BpmnModeler,
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
  targetXml: string,
  preApplyXml: string | null,
): Promise<{ code: string; detail: string } | null> {
  const opList = ops.map(describeOp).join(', ');
  // The ops fire change events: saves that finish meanwhile must not mistake them for manual edits.
  return runProgrammaticRender(async () => {
    let failure: { code: string; detail: string } | null = null;
    try {
      if (!(await applyGraphOps(modeler, prev, next, ops, targetXml))) {
        failure = { code: FALLBACK.unsupported, detail: `ops: ${opList}` };
      } else {
        const liveXml = await readXml(modeler);
        // An unreadable canvas cannot be verified, so it counts as a mismatch.
        const mismatches =
          liveXml === null ? ['live canvas unreadable'] : await semanticMismatches(liveXml, next);
        if (mismatches.length > 0) {
          failure = {
            code: FALLBACK.mismatch,
            detail: `ops: ${opList}; differences: ${mismatches.join(', ')}`,
          };
        }
      }
    } catch (err) {
      failure = {
        code: FALLBACK.threw,
        detail: `ops: ${opList}; ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    if (failure) {
      // applyGraphOps may have mutated the canvas before failing.
      // Skip the re-import when nothing changed, so the command stack and
      // viewport survive.
      if (preApplyXml !== null && (await readXml(modeler)) !== preApplyXml) {
        try {
          await modeler.importXML(preApplyXml);
        } catch {
          // The full path rebuilds the canvas anyway.
        }
      }
    } else {
      markProgrammaticCanvasXml(await readXml(modeler));
    }
    return failure;
  });
}
