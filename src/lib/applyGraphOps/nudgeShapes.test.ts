import { describe, expect, it } from 'vitest';
import { nudgeNewShapes } from './nudgeShapes';

type Shape = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  businessObject: { $type: string };
  parent?: Shape;
  children?: Shape[];
};

const shape = (id: string, x: number, y: number, type = 'bpmn:Task', extra: Partial<Shape> = {}): Shape => ({
  id,
  x,
  y,
  width: 100,
  height: 80,
  businessObject: { $type: type },
  ...extra,
});

// A canvas that moves what moveElements is asked to move, like bpmn-js does.
function canvas(shapes: Shape[]) {
  const moves: Array<[string, number, number]> = [];
  const services: Record<string, unknown> = {
    elementRegistry: { get: (id: string) => shapes.find((item) => item.id === id), getAll: () => shapes },
    modeling: {
      moveElements: (moved: Shape[], delta: { x: number; y: number }) => {
        for (const item of moved) {
          item.x += delta.x;
          item.y += delta.y;
          moves.push([item.id, delta.x, delta.y]);
        }
      },
    },
  };
  return { moves, modeler: { get: (name: string) => services[name] } };
}

describe('nudgeNewShapes', () => {
  it('moves a new shape down to the first free spot when it sits on a kept shape', () => {
    const kept = shape('kept', 0, 0);
    const added = shape('added', 20, 10);
    const { moves, modeler } = canvas([kept, added]);

    nudgeNewShapes(modeler, ['added']);

    // The kept shape ends at y 80; the second 40 px step (top at y 90) clears it.
    expect(moves).toEqual([['added', 0, 80]]);
    expect(added.y).toBe(90);
    expect(kept.y).toBe(0);
  });

  it('leaves a new shape that is free where it is', () => {
    const { moves, modeler } = canvas([shape('kept', 0, 0), shape('added', 300, 0)]);

    nudgeNewShapes(modeler, ['added']);

    expect(moves).toEqual([]);
  });

  it('does not treat the lane or pool around the shape as an obstacle', () => {
    const lane = shape('lane', 0, 0, 'bpmn:Lane', { width: 600, height: 300 });
    const added = shape('added', 100, 100, 'bpmn:Task', { parent: lane });
    const { moves, modeler } = canvas([lane, added]);

    nudgeNewShapes(modeler, ['added']);

    expect(moves).toEqual([]);
  });

  it('does not touch a boundary event, a container or a shape that is not on the canvas', () => {
    const host = shape('host', 0, 0);
    const boundary = shape('timer', 40, 60, 'bpmn:BoundaryEvent');
    const sub = shape('sub', 20, 20, 'bpmn:SubProcess', { children: [shape('inner', 40, 40)] });
    const { moves, modeler } = canvas([host, boundary, sub]);

    nudgeNewShapes(modeler, ['timer', 'sub', 'gone']);

    expect(moves).toEqual([]);
  });

  it('keeps going when the canvas cannot be read', () => {
    expect(() => nudgeNewShapes({ get: () => undefined }, ['added'])).not.toThrow();
  });
});
