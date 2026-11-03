import { useEffect } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { fitCanvas, readXml, renderToModeler } from '@/features/bpmn/canvasSync';
import type { RichGraph } from '@/lib/richGraphSchema';
import { arrangedFlagKnown, clearArrangedByHand, markArrangedByHand, shapeBoundsDiffer } from '@/lib/arrangedByHand';
import { clearCanvasDraft, loadCanvasDraft, markProgrammaticCanvasXml } from '@/lib/canvasDraftStorage';
import { healIfDiverged } from '../submit/healIfDiverged';
import type { AppliedCanvas } from '../submit/types';
import { recordDiagnostic } from '@/lib/diagnostics';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n';

const MODELER_POLL_MS = 50;
// The modeler lives in a lazy chunk; a cold cache or dev server can take many seconds.
const MODELER_WAIT_MS = 30_000;

function reportBootFailure(reason: string) {
  recordDiagnostic('error', 'Boot render failed', reason);
  useAppStore.getState().setBpmnImportWarnings([t('canvas.renderFailed', { message: reason })]);
}

// Boot-time: render persisted richGraph into modeler once available.
export function useBootRender(
  richGraph: RichGraph | null,
  getModeler: () => BpmnModeler | null,
  applied: AppliedCanvas,
) {
  useEffect(() => {
    if (!richGraph) return;
    let cancelled = false;
    const waitForModeler = async () => {
      // Modeler may not be ready on first tick.
      const deadline = Date.now() + MODELER_WAIT_MS;
      while (!cancelled && Date.now() < deadline) {
        const modeler = getModeler();
        if (modeler) return modeler;
        await new Promise((r) => setTimeout(r, MODELER_POLL_MS));
      }
      return null;
    };
    const tryRender = async () => {
      // A StrictMode remount destroys the first modeler mid-import; retry on
      // whatever modeler is current instead of leaving an empty canvas.
      let lastError = '';
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        const modeler = await waitForModeler();
        if (cancelled) return;
        if (!modeler) {
          reportBootFailure('The canvas did not load in time.');
          return;
        }
        try {
          const draftXml = loadCanvasDraft(richGraph.meta.updatedAt);
          const flagKnown = arrangedFlagKnown();
          await renderToModeler(modeler, richGraph);
          let baselineXml = await readXml(modeler);
          let draftRestored = false;

          // The canonical render is the app-written baseline. Restoring the
          // draft on top keeps manual geometry while dirty detection still
          // compares against this baseline.
          if (draftXml && draftXml !== baselineXml) {
            try {
              await modeler.importXML(draftXml);
              fitCanvas(modeler);
              // What the user left is the baseline for "did they arrange something", not the canonical render.
              markProgrammaticCanvasXml(draftXml);
              draftRestored = true;
            } catch {
              clearCanvasDraft();
              await renderToModeler(modeler, richGraph);
              baselineXml = await readXml(modeler);
            }
          }

          // Hand-made positions live only in the draft. Without one the canvas is the app's layout.
          // A draft saved before the flag existed has none, so its positions decide.
          if (!draftRestored) clearArrangedByHand();
          else if (!flagKnown && draftXml && shapeBoundsDiffer(baselineXml, draftXml)) markArrangedByHand();

          applied.commitApplied(richGraph, baselineXml);
          // A restored manual draft legitimately differs from the stored graph.
          await healIfDiverged(modeler, richGraph, applied, 'boot', { checkCanvas: !draftRestored });
          return;
        } catch (err) {
          console.warn('Failed to render persisted RichGraph:', err);
          lastError = err instanceof Error ? err.message : String(err);
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      if (!cancelled && lastError) reportBootFailure(lastError);
    };
    void tryRender();
    return () => {
      cancelled = true;
    };
    // Only run on mount — persisted state loaded once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
