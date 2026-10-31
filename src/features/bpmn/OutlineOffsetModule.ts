import { isAny } from 'bpmn-js/lib/util/ModelUtil';

// How far the selection ring sits from a step, in diagram units (bpmn-js draws it 5 off; the design 9).
const RING_OFFSET = 9;
const BOXES = ['bpmn:Task', 'bpmn:SubProcess', 'bpmn:CallActivity'];

type Shape = { type?: string; width: number; height: number; businessObject?: unknown };
type Listener = (event: { element: Shape; gfx: SVGElement }) => void;
type EventBus = { on: (events: string[], priority: number, listener: Listener) => void };

/**
 * Pushes the ring of tasks, sub-processes and events out to the design's offset. bpmn-js hard-codes its
 * outline geometry, so this runs after the outline is drawn and sets the geometry again each time (never adds
 * to it).
 */
class OutlineOffset {
  static $inject = ['eventBus'];

  constructor(eventBus: EventBus) {
    // Outline itself listens at 500; this one runs right after it.
    eventBus.on(['shape.added', 'shape.changed'], 400, ({ element, gfx }) => {
      const outline = gfx.querySelector('.djs-outline');
      if (!outline) return;
      const { width, height } = element;
      if (isAny(element, BOXES)) {
        outline.setAttribute('x', String(-RING_OFFSET));
        outline.setAttribute('y', String(-RING_OFFSET));
        outline.setAttribute('width', String(width + RING_OFFSET * 2));
        outline.setAttribute('height', String(height + RING_OFFSET * 2));
      } else if (outline.tagName === 'circle') {
        // An end event is drawn 1px bigger, and bpmn-js allows for it.
        outline.setAttribute('r', String(width / 2 + RING_OFFSET + (element.type === 'bpmn:EndEvent' ? 1 : 0)));
      }
    });
  }
}

export const OutlineOffsetModule = {
  __init__: ['outlineOffset'],
  outlineOffset: ['type', OutlineOffset],
};
