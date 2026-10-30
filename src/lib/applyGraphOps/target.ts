import { createModdle, detectTarget, type ExecutionTarget } from '../bpmnModdle';
import type { Box } from '../incrementalPlacement';
import type { ModdleEl } from './modeler';

export type TargetDiagram = {
  byId: Map<string, ModdleEl>;
  bounds: Map<string, Box & { isExpanded?: boolean }>;
};

// The target XML is parsed with its own moddle: moddleCopy refuses ids already
// claimed in the canvas moddle, so the source objects must live elsewhere. It
// carries the extension package of the canvas's execution target (the graph's when
// the caller knows it, else a guess from the XML), so engine extensions come out typed like the canvas's.
export async function parseTarget(
  xml: string,
  target: ExecutionTarget = detectTarget(xml),
): Promise<TargetDiagram | null> {
  const parsed = (await createModdle(target).fromXML(xml)) as {
    elementsById?: Record<string, ModdleEl>;
  };
  if (!parsed.elementsById) return null;
  const byId = new Map<string, ModdleEl>();
  const bounds: TargetDiagram['bounds'] = new Map();
  for (const element of Object.values(parsed.elementsById)) {
    if (element.$type === 'bpmndi:BPMNShape') {
      const ref = element.bpmnElement as ModdleEl | undefined;
      const box = element.bounds as Box | undefined;
      if (ref?.id && box) {
        const isExpanded = element.isExpanded as boolean | undefined;
        bounds.set(ref.id, {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          ...(isExpanded === undefined ? {} : { isExpanded }),
        });
      }
    } else if (!element.$type.startsWith('bpmndi:')) {
      byId.set(element.id as string, element);
    }
  }
  return { byId, bounds };
}
