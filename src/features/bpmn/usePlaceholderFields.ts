import { useEffect } from 'react';
import type { RefObject } from 'react';
import { markPlaceholderFields, type PanelElement } from './placeholderFields';

type ModelerLike = {
  get: (name: string) => unknown;
};

// The step the panel shows: the selected one, else the diagram's root (the process).
function shownElement(modeler: ModelerLike | null): PanelElement | undefined {
  if (!modeler) return undefined;
  try {
    const selected = (modeler.get('selection') as { get: () => PanelElement[] }).get();
    return selected[0] ?? (modeler.get('canvas') as { getRootElement: () => PanelElement }).getRootElement();
  } catch {
    return undefined;
  }
}

/**
 * Keeps the placeholder marks of the properties panel in step with it. The panel redraws itself (a Preact tree),
 * so a mutation observer re-marks after each redraw (new nodes or new text), and typing re-checks the field that
 * changed. The marks are attributes only: observing children and text cannot loop on them.
 */
export function usePlaceholderFields(panelRef: RefObject<HTMLElement | null>, modelerRef: RefObject<ModelerLike | null>) {
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const element = shownElement(modelerRef.current);
      markPlaceholderFields(panel, element);
      // The card header draws the plain outline icon of the design for the types that have one (bpmn-chrome.css).
      panel.querySelector('.bio-properties-panel-header')?.setAttribute('data-bpmn-type', element?.type ?? '');
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(panel, { childList: true, characterData: true, subtree: true });
    panel.addEventListener('input', schedule);
    schedule();
    return () => {
      observer.disconnect();
      panel.removeEventListener('input', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [panelRef, modelerRef]);
}
