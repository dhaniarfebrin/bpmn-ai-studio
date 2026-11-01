import { isAny } from 'bpmn-js/lib/util/ModelUtil';

// How far the selection ring sits from a step, in diagram units (bpmn-js draws it 5 off; the design 9).
const RING_OFFSET = 9;
const BOXES = ['bpmn:Task', 'bpmn:SubProcess', 'bpmn:CallActivity'];

type Shape = { type?: string; width: number; height: number; businessObject?: unknown };
type OutlineService = {
  registerProvider: (
    priority: number,
    provider: { updateOutline: (element: Shape, outline: SVGElement) => boolean }
  ) => void;
};

// bpmn-js registers its own provider at 1000. This one goes first and says it handled the shapes it moves.
const PRIORITY = 1500;

/**
 * Pushes the ring of tasks, sub-processes and events out to the design's offset. diagram-js creates an outline
 * only when an element is first hovered or selected, then sizes it through the registered providers, so the
 * offset is set there (a listener on `shape.added` would run before the outline exists). The geometry is set
 * again on every update, never added to.
 */
class OutlineOffset {
  static $inject = ['outline'];

  constructor(outline: OutlineService) {
    outline.registerProvider(PRIORITY, {
      updateOutline: (element, outline) => {
        const { width, height } = element;
        if (isAny(element, BOXES)) {
          outline.setAttribute('x', String(-RING_OFFSET));
          outline.setAttribute('y', String(-RING_OFFSET));
          outline.setAttribute('width', String(width + RING_OFFSET * 2));
          outline.setAttribute('height', String(height + RING_OFFSET * 2));
          return true;
        }
        if (outline.tagName === 'circle') {
          // An end event is drawn 1px bigger, and bpmn-js allows for it.
          outline.setAttribute(
            'r',
            String(width / 2 + RING_OFFSET + (element.type === 'bpmn:EndEvent' ? 1 : 0))
          );
          return true;
        }
        return false;
      },
    });
  }
}

export const OutlineOffsetModule = {
  __init__: ['outlineOffset'],
  outlineOffset: ['type', OutlineOffset],
};
