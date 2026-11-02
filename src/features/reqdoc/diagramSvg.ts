import { CHANGED_MARKER } from '@/features/bpmn/highlightChanges';
import { WALK_CURRENT, WALK_DONE } from '@/features/forms/useWalkCanvas';

/** Marker classes of the live canvas: the assistant's change highlight, the selection, hover, the walkthrough. */
const CANVAS_STATE = new Set([
  CHANGED_MARKER,
  WALK_CURRENT,
  WALK_DONE,
  'selected',
  'djs-hover',
  'djs-dragging',
]);

/**
 * The diagram as it should print: the `saveSVG` string without the classes the canvas puts on shapes while
 * the user works. The string carries no stylesheet, but an inline copy meets the app's own CSS, so the
 * classes must go before the picture is shown or rasterised.
 */
export function cleanDiagramSvg(svg: string): string {
  // Only inside tags: a label that happens to read `class="selected"` stays as written.
  return svg.replace(/<[^>]+>/g, (tag) =>
    tag.replace(/\sclass="([^"]*)"/, (_whole, value: string) => {
      const kept = value.split(/\s+/).filter((token) => token && !CANVAS_STATE.has(token));
      return kept.length > 0 ? ` class="${kept.join(' ')}"` : '';
    })
  );
}

interface SvgModeler {
  saveSVG(options: { format: boolean }): Promise<{ svg?: string }>;
}

/** The clean SVG of the live canvas, or null when it cannot be drawn. */
export async function readDiagramSvg(modeler: SvgModeler | null): Promise<string | null> {
  if (!modeler) return null;
  try {
    const { svg } = await modeler.saveSVG({ format: false });
    return svg ? cleanDiagramSvg(svg) : null;
  } catch {
    return null;
  }
}
