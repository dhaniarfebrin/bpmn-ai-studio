import { useCallback, useRef } from 'react';
import { useAppStore } from '@/store/useAppStore';
import {
  onCanvasDraftCleared,
  saveCanvasDraftIfManual,
} from '@/lib/canvasDraftStorage';
import { getPageDiagramId } from '@/lib/workspace';

// The slice of the bpmn-js modeler the draft writer uses.
export interface DraftModeler {
  saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
  on(event: string, handler: () => void): void;
  off(event: string, handler: () => void): void;
}

export function useCanvasDraft() {
  // Last XML written as a manual draft, with the RichGraph revision it belongs
  // to. pagehide flushes it synchronously because an in-flight saveXML promise
  // does not survive page teardown.
  const lastSavedDraftRef = useRef<{ xml: string; baseUpdatedAt: string } | null>(
    null
  );

  const forgetSavedDraft = useCallback(() => {
    lastSavedDraftRef.current = null;
  }, []);

  // Persist manual canvas edits; programmatic imports are filtered by
  // markProgrammaticCanvasXml so only user changes become drafts. Saves are
  // coalesced, not debounced: the first change serializes immediately and any
  // change during that save schedules one more pass.
  // Returns the teardown; the modeler lifecycle runs it before destroying the modeler.
  const attachDraft = useCallback((activeModeler: DraftModeler) => {
    // Same id the storage modules default to; a diagram switch reloads the page.
    const draftDiagramId = getPageDiagramId();
    let draftInFlight = false;
    let draftDirty = false;
    let draftDisposed = false;
    const saveDraft = async () => {
      if (draftInFlight || draftDisposed) {
        draftDirty = true;
        return;
      }
      draftInFlight = true;
      draftDirty = false;
      try {
        const graph = useAppStore.getState().richGraph;
        if (graph) {
          const { xml } = await activeModeler.saveXML({ format: true });
          if (xml && saveCanvasDraftIfManual(xml, graph.meta.updatedAt, draftDiagramId)) {
            lastSavedDraftRef.current = { xml, baseUpdatedAt: graph.meta.updatedAt };
          }
        }
      } catch {
        // Draft persistence is best-effort; the canvas stays usable.
      } finally {
        draftInFlight = false;
        if (draftDirty && !draftDisposed) void saveDraft();
      }
    };
    const flushDraft = () => {
      void saveDraft();
    };
    // Synchronous last-write flush: no promise, so it completes before teardown.
    // Skipped when the graph moved to a new revision (programmatic import), so a
    // pre-import canvas is never resurrected over a newer graph.
    const flushDraftOnPageHide = () => {
      const saved = lastSavedDraftRef.current;
      if (!saved) return;
      const graph = useAppStore.getState().richGraph;
      if (!graph || graph.meta.updatedAt !== saved.baseUpdatedAt) return;
      saveCanvasDraftIfManual(saved.xml, saved.baseUpdatedAt, draftDiagramId);
    };
    const onCommandStackChanged = () => {
      void saveDraft();
    };
    activeModeler.on('commandStack.changed', onCommandStackChanged);
    const unsubscribeDraftReset = onCanvasDraftCleared(() => {
      lastSavedDraftRef.current = null;
    });
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushDraftOnPageHide);

    return () => {
      activeModeler.off('commandStack.changed', onCommandStackChanged);
      unsubscribeDraftReset();
      draftDisposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushDraftOnPageHide);
    };
  }, []);

  return { attachDraft, forgetSavedDraft };
}
