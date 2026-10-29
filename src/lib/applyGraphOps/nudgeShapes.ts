import { firstFreeCenter, type Point } from '../incrementalPlacement';
import {
  centerOf,
  isConnection,
  service,
  type ApplyModeler,
  type ElementRegistryLike,
  type ShapeLike,
} from './modeler';
import { obstacleBoxes } from './mutationSupport';

type MovingLike = { moveElements: (elements: unknown[], delta: Point) => void };

// After a full render that kept the positions on the canvas, the shapes the edit created sit where the
// plain grid put them and can lie on kept shapes. Moves each down to the first free spot, the way an
// in-place apply places a new shape. Boundary events stay on their host's edge and containers carry
// their content, so neither moves. Best effort: an unreadable canvas is left as it is.
export function nudgeNewShapes(modeler: ApplyModeler, ids: string[]): void {
  try {
    const registry = service<ElementRegistryLike>(modeler, 'elementRegistry');
    const modeling = service<MovingLike>(modeler, 'modeling');
    for (const id of ids) {
      const shape = registry.get(id) as (ShapeLike & { children?: unknown[] }) | undefined;
      if (!shape || isConnection(shape) || shape.businessObject?.$type === 'bpmn:BoundaryEvent') continue;
      if (shape.children && shape.children.length > 0) continue;
      const center = centerOf(shape);
      const free = firstFreeCenter(center, shape, obstacleBoxes(registry, shape.parent, new Set([id])));
      if (free.y !== center.y) modeling.moveElements([shape], { x: 0, y: free.y - center.y });
    }
  } catch {
    // Nudging is cosmetic; the graph on the canvas is already valid.
  }
}
