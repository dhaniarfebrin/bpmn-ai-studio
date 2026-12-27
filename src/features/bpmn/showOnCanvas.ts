import { shiftToFree } from '@/features/forms/useWalkCanvas';
import { measureInsets } from './canvasSync';
import { highlightChanges } from './highlightChanges';

type Box = { x: number; y: number; width: number; height: number };
type Canvas = {
  viewbox: {
    (): Box & { scale: number; outer: { width: number; height: number } };
    (box: Box): void;
  };
  getContainer: () => Element;
};
type Registry = { get: (id: string) => Box | undefined };

// The mark of the step shown last.
let clearMark = () => {};

/**
 * Pans to a step and marks it for a while. The zoom stays, and nothing is selected, so it cannot ride along on the next
 * request. False when the step is no longer on the canvas.
 */
export function showOnCanvas(modeler: unknown, id: string): boolean {
  try {
    const services = modeler as { get: (name: string) => unknown };
    const canvas = services.get('canvas') as Canvas;
    const shape = (services.get('elementRegistry') as Registry).get(id);
    if (!shape) return false;
    clearMark();
    const view = canvas.viewbox();
    const next = shiftToFree(view, view.outer, measureInsets(canvas.getContainer()), shape);
    if (next) canvas.viewbox({ ...next, width: view.width, height: view.height });
    clearMark = highlightChanges(modeler, [id]);
    return true;
  } catch {
    return false;
  }
}
