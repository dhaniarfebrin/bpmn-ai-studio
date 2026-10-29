import { describe, expect, it, vi } from 'vitest';
import { restoreCanvasPositions, type ShapePosition } from './canvasSync';

type Shape = { id: string; type: string; x: number; y: number };
type Connection = { id: string; waypoints: unknown[]; source: Shape; target: Shape };

// A canvas with a -> b -> c -> d in a row (b -> c is the middle one), as the fresh layout drew it.
function canvas() {
  const shape = (id: string, x: number): Shape => ({ id, type: 'bpmn:Task', x, y: 100 });
  const [a, b, c, d] = [shape('a', 0), shape('b', 200), shape('c', 400), shape('d', 600)];
  const link = (id: string, source: Shape, target: Shape): Connection => ({ id, waypoints: [], source, target });
  const everything = [a, b, c, d, link('ab', a, b), link('bc', b, c), link('cd', c, d)];
  const moved: string[] = [];
  const routed: string[] = [];
  const services: Record<string, unknown> = {
    elementRegistry: {
      get: (id: string) => everything.find((el) => el.id === id),
      getAll: () => everything,
    },
    modeling: {
      moveElements: ([el]: Shape[], delta: { x: number; y: number }) => {
        el.x += delta.x;
        el.y += delta.y;
        moved.push(el.id);
      },
      layoutConnection: (connection: Connection) => routed.push(connection.id),
    },
    canvas: {
      viewbox: vi.fn(() => ({ inner: { x: 0, y: 0, width: 800, height: 300 }, outer: { width: 800, height: 300 } })),
    },
  };
  const modeler = { get: (name: string) => services[name] };
  const positions = (changes: Record<string, number> = {}) =>
    new Map<string, ShapePosition>(
      [a, b, c, d].map((el): [string, ShapePosition] => [el.id, { x: changes[el.id] ?? el.x, y: el.y }]),
    );
  return { modeler, positions, moved, routed };
}

describe('restoreCanvasPositions', () => {
  it('routes again only the connections of a shape that went back to another place', () => {
    const { modeler, positions, moved, routed } = canvas();

    restoreCanvasPositions(modeler, positions({ b: 260 }));

    expect(moved).toEqual(['b']);
    // a -> b and b -> c touch b; c -> d does not.
    expect(routed.sort()).toEqual(['ab', 'bc']);
  });

  it('routes the connections the edit created or reconnected, although no shape moved', () => {
    const { modeler, positions, routed } = canvas();

    restoreCanvasPositions(modeler, positions(), new Set(['cd']));

    expect(routed).toEqual(['cd']);
  });

  it('routes the connections of a shape the edit created', () => {
    const { modeler, positions, routed } = canvas();

    restoreCanvasPositions(modeler, positions(), new Set(['d']));

    expect(routed).toEqual(['cd']);
  });

  it('leaves every connection alone when nothing moved and nothing changed', () => {
    const { modeler, positions, moved, routed } = canvas();

    restoreCanvasPositions(modeler, positions());

    expect(moved).toEqual([]);
    expect(routed).toEqual([]);
  });
});
