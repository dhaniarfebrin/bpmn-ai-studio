import { describe, expect, it } from 'vitest';
import { alignmentOffset, firstFreeCenter, relativeCenter } from './incrementalPlacement';

describe('incrementalPlacement', () => {
  it('keeps the target offset from the anchor', () => {
    expect(relativeCenter({ x: 500, y: 300 }, { x: 100, y: 100 }, { x: 250, y: 100 })).toEqual({
      x: 650,
      y: 300,
    });
  });

  it('takes the median offset so one moved shape does not skew it', () => {
    const pairs = [
      { live: { x: 110, y: 0 }, target: { x: 100, y: 0 } },
      { live: { x: 112, y: 0 }, target: { x: 100, y: 0 } },
      { live: { x: 600, y: 0 }, target: { x: 100, y: 0 } },
    ];
    expect(alignmentOffset(pairs)).toEqual({ x: 12, y: 0 });
    expect(alignmentOffset([])).toEqual({ x: 0, y: 0 });
  });

  describe('firstFreeCenter', () => {
    const size = { width: 100, height: 80 };
    const obstacle = { x: 0, y: 0, width: 100, height: 80 };

    it('returns the input when nothing collides', () => {
      expect(firstFreeCenter({ x: 50, y: 40 }, size, [])).toEqual({ x: 50, y: 40 });
      // Touching edges do not collide.
      expect(firstFreeCenter({ x: 150, y: 40 }, size, [obstacle])).toEqual({ x: 150, y: 40 });
    });

    it('moves down by step past a colliding obstacle', () => {
      const free = firstFreeCenter({ x: 50, y: 40 }, size, [obstacle], 40, 6);
      expect(free).toEqual({ x: 50, y: 120 });
    });

    it('returns the last candidate after the allowed tries', () => {
      const wall = { x: -1000, y: -1000, width: 5000, height: 5000 };
      expect(firstFreeCenter({ x: 50, y: 40 }, size, [wall], 40, 6)).toEqual({ x: 50, y: 280 });
    });
  });
});
