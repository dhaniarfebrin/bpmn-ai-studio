import { useEffect } from 'react';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { fitCanvas, measureInsets } from '@/features/bpmn/canvasSync';
import type { Box, Insets } from '@/lib/fitViewport';
import type { WalkStep } from './walkPath';

/** Marker of the step on screen, and of the steps and flows already walked. Styled in forms.css. */
export const WALK_CURRENT = 'wk-current';
export const WALK_DONE = 'wk-done';

type Canvas = {
  addMarker: (id: string, marker: string) => void;
  removeMarker: (id: string, marker: string) => void;
  viewbox: {
    (): {
      x: number;
      y: number;
      width: number;
      height: number;
      scale: number;
      outer: { width: number; height: number };
    };
    (box: Box): void;
  };
  getContainer: () => Element;
};
type Registry = {
  get: (id: string) => { x: number; y: number; width: number; height: number } | undefined;
};
type Selection = { select: (el: unknown) => void };

// The cards slide for about 200ms when the chrome hides or comes back: measure after that.
const SETTLE_MS = 260;
const KEEP_IN_VIEW = 32;

/**
 * Where the diagram must move (in diagram units, as a new viewbox x and y) so `element` lies inside the part of the
 * canvas the cards leave free; null when it already does. The zoom never changes.
 */
export function shiftToFree(
  view: { x: number; y: number; width: number; height: number; scale: number },
  outer: { width: number; height: number },
  insets: Insets,
  element: Box,
  margin = KEEP_IN_VIEW
): { x: number; y: number } | null {
  const free = {
    left: insets.left + margin,
    right: outer.width - insets.right - margin,
    top: insets.top + margin,
    bottom: outer.height - insets.bottom - margin,
  };
  const left = (element.x - view.x) * view.scale;
  const top = (element.y - view.y) * view.scale;
  const right = left + element.width * view.scale;
  const bottom = top + element.height * view.scale;
  if (left >= free.left && right <= free.right && top >= free.top && bottom <= free.bottom)
    return null;
  const centerX = (free.left + free.right) / 2;
  const centerY = (free.top + free.bottom) / 2;
  return {
    x: element.x + element.width / 2 - centerX / view.scale,
    y: element.y + element.height / 2 - centerY / view.scale,
  };
}

/**
 * The walkthrough on the canvas: fits the whole diagram into the room the presenter view leaves, marks the current
 * step and everything walked so far, and pans to the current step when it is out of sight. Nothing is selected or
 * changed in the diagram; the markers go when the walkthrough closes.
 */
export function useWalkCanvas(steps: readonly WalkStep[], index: number): void {
  const { getModeler, canvasReady } = useBpmnModeler();

  // Open: nothing stays selected, the diagram is fitted once the editing chrome has gone. Close: fitted again.
  useEffect(() => {
    const modeler = getModeler();
    if (!modeler) return;
    try {
      modeler.get<Selection>('selection').select([]);
    } catch {
      /* a presenter view must open even when the canvas is not ready */
    }
    const timer = window.setTimeout(() => fitCanvas(modeler, 0), SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      window.setTimeout(() => {
        const m = getModeler();
        if (m) fitCanvas(m);
      }, SETTLE_MS);
    };
  }, [getModeler, canvasReady]);

  const current = steps[index];
  const walked = steps
    .slice(0, index + 1)
    .flatMap((s, i) => [...(i < index ? [s.id] : []), ...(s.viaFlowId ? [s.viaFlowId] : [])]);
  const key = `${current?.id ?? ''}|${walked.join(',')}`;

  useEffect(() => {
    const modeler = getModeler();
    if (!modeler || !current) return;
    const canvas = modeler.get<Canvas>('canvas');
    const registry = modeler.get<Registry>('elementRegistry');
    const marked: [string, string][] = [];
    const mark = (id: string, marker: string) => {
      if (!registry.get(id)) return;
      try {
        canvas.addMarker(id, marker);
        marked.push([id, marker]);
      } catch {
        /* a shape that cannot be marked must not stop the walkthrough */
      }
    };
    for (const id of new Set(walked)) mark(id, WALK_DONE);
    mark(current.id, WALK_CURRENT);

    const frame = window.requestAnimationFrame(() => {
      const shape = registry.get(current.id);
      if (!shape) return;
      try {
        const view = canvas.viewbox();
        const next = shiftToFree(view, view.outer, measureInsets(canvas.getContainer()), shape);
        if (next) canvas.viewbox({ ...next, width: view.width, height: view.height });
      } catch {
        /* the canvas is going away */
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      for (const [id, marker] of marked) {
        try {
          if (registry.get(id)) canvas.removeMarker(id, marker);
        } catch {
          /* the canvas may already be destroyed */
        }
      }
    };
    // `key` stands for `current` and `walked`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getModeler, canvasReady, key]);
}
