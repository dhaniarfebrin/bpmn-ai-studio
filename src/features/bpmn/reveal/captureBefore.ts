// What the reveal reads from the canvas: a flat, DOM-light copy of every element, plus its graphics node.
// The copy is taken before an apply (the "before"), and again from the final canvas (the "after").

export type Pt = { x: number; y: number };

export type RevealEl = {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  // Connections only.
  waypoints?: Pt[];
  source?: string;
  target?: string;
  // Labels only: the element they name.
  labelTarget?: string;
  // The id of the element it sits in, and of the task a boundary event is attached to.
  parent?: string;
  host?: string;
  // The `g.djs-element` of the element. After an apply that removed it, it is detached but intact.
  gfx: SVGGraphicsElement;
};

export type BeforeMap = Map<string, RevealEl>;

type Ref = { id?: string };
type RawElement = {
  id: string;
  type: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  waypoints?: Pt[];
  source?: Ref;
  target?: Ref;
  labelTarget?: Ref;
  parent?: Ref | null;
  host?: Ref;
  businessObject?: { name?: string; processRef?: { name?: string } };
};

export type CanvasLike = {
  getContainer: () => HTMLElement;
  getLayer: (name: string, index?: number) => SVGGElement;
  viewbox: () => {
    x: number;
    y: number;
    scale: number;
    outer: { width: number; height: number };
  };
};
export type RegistryLike = {
  getAll: () => RawElement[];
  getGraphics: (element: RawElement) => SVGGraphicsElement | undefined;
};
export type BusLike = {
  on: (event: string, handler: () => void) => void;
  off: (event: string, handler: () => void) => void;
};

type Services = { get: (name: string) => unknown };

export const services = (modeler: unknown) => {
  const m = modeler as Services;
  return {
    canvas: m.get('canvas') as CanvasLike,
    registry: m.get('elementRegistry') as RegistryLike,
    bus: m.get('eventBus') as BusLike,
  };
};

// Every shape, connection and label on the canvas. Throws when the modeler has no canvas services.
export function readElements(modeler: unknown): RevealEl[] {
  const { registry } = services(modeler);
  const out: RevealEl[] = [];
  for (const el of registry.getAll()) {
    // The root has no parent; it is the diagram, not a thing in it.
    if (!el.parent) continue;
    const gfx = registry.getGraphics(el);
    if (!gfx) continue;
    const name = el.businessObject?.name ?? el.businessObject?.processRef?.name ?? '';
    out.push({
      id: el.id,
      type: el.type,
      name: typeof name === 'string' ? name : '',
      x: el.x ?? 0,
      y: el.y ?? 0,
      w: el.width ?? 0,
      h: el.height ?? 0,
      ...(el.waypoints && { waypoints: el.waypoints.map((p) => ({ x: p.x, y: p.y })) }),
      ...(el.source?.id && { source: el.source.id }),
      ...(el.target?.id && { target: el.target.id }),
      ...(el.labelTarget?.id && { labelTarget: el.labelTarget.id }),
      ...(el.parent.id && { parent: el.parent.id }),
      ...(el.host?.id && { host: el.host.id }),
      gfx,
    });
  }
  return out;
}

export const MOTION_KEY = 'bpmn-studio.debug.motion';

// Test-only switch (same convention as bpmn-studio.debug.forceFullImport): the e2e run sets it to 'off'.
// It is not a product setting; the OS reduced-motion preference is the only switch a user has.
export function motionEnabled(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(MOTION_KEY) !== 'off';
  } catch {
    return true;
  }
}

// Taken right before an apply. Null when there is nothing to animate: motion is off or the canvas cannot be read.
export function captureBefore(modeler: unknown): BeforeMap | null {
  if (!motionEnabled()) return null;
  try {
    return new Map(readElements(modeler).map((el) => [el.id, el]));
  } catch {
    return null;
  }
}
