import { describe, expect, it } from 'vitest';
import { CANVAS_INSETS, fitViewbox } from './fitViewport';

const outer = { width: 1200, height: 1000 };

describe('fitViewbox', () => {
  it('keeps a wide diagram inside the free area horizontally', () => {
    const inner = { x: 0, y: 0, width: 4000, height: 1000 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS)!;
    const s = outer.width / box.width;
    expect((inner.x - box.x) * s).toBeGreaterThanOrEqual(CANVAS_INSETS.left - 0.5);
    expect((inner.x + inner.width - box.x) * s).toBeLessThanOrEqual(outer.width - CANVAS_INSETS.right + 0.5);
  });

  it('keeps a tall diagram inside the free area vertically', () => {
    const inner = { x: 0, y: 0, width: 1000, height: 4000 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS)!;
    const s = outer.height / box.height;
    expect((inner.y - box.y) * s).toBeGreaterThanOrEqual(CANVAS_INSETS.top - 0.5);
    expect((inner.y + inner.height - box.y) * s).toBeLessThanOrEqual(outer.height - CANVAS_INSETS.bottom + 0.5);
  });

  it('keeps vertical bounds for a wide diagram too', () => {
    const inner = { x: 0, y: 0, width: 4000, height: 1000 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS)!;
    const s = outer.height / box.height;
    expect((inner.y - box.y) * s).toBeGreaterThanOrEqual(CANVAS_INSETS.top - 0.5);
    expect((inner.y + inner.height - box.y) * s).toBeLessThanOrEqual(outer.height - CANVAS_INSETS.bottom + 0.5);
  });

  it('does not zoom a small diagram past 1 and centres it in the free area', () => {
    const inner = { x: 0, y: 0, width: 100, height: 80 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS)!;
    const s = outer.width / box.width;
    expect(s).toBeLessThanOrEqual(1);
    const cx = (inner.x + inner.width / 2 - box.x) * s;
    const cy = (inner.y + inner.height / 2 - box.y) * s;
    expect(Math.abs(cx - (CANVAS_INSETS.left + (outer.width - CANVAS_INSETS.left - CANVAS_INSETS.right) / 2))).toBeLessThan(1);
    expect(Math.abs(cy - (CANVAS_INSETS.top + (outer.height - CANVAS_INSETS.top - CANVAS_INSETS.bottom) / 2))).toBeLessThan(1);
  });

  it('returns null for an empty diagram', () => {
    expect(fitViewbox({ x: 0, y: 0, width: 0, height: 0 }, outer, CANVAS_INSETS)).toBeNull();
    expect(fitViewbox({ x: 0, y: 0, width: 10, height: 0 }, outer, CANVAS_INSETS)).toBeNull();
  });
});

describe('fitViewbox readable floor', () => {
  const free = {
    w: outer.width - CANVAS_INSETS.left - CANVAS_INSETS.right,
    h: outer.height - CANVAS_INSETS.top - CANVAS_INSETS.bottom,
  };
  const scaleOf = (box: { width: number }) => outer.width / box.width;

  it('shrinks to fit when the fit scale is above the floor', () => {
    const inner = { x: 0, y: 0, width: 1500, height: 400 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS, 1, 0.6)!;
    expect(scaleOf(box)).toBeCloseTo(free.w / 1500, 5);
  });

  it('holds the floor and anchors the diagram start at the top-left when it cannot fit', () => {
    const inner = { x: 200, y: 100, width: 4000, height: 3000 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS, 1, 0.6)!;
    const s = scaleOf(box);
    expect(s).toBeCloseTo(0.6, 5);
    expect((inner.x - box.x) * s).toBeCloseTo(CANVAS_INSETS.left, 5);
    expect((inner.y - box.y) * s).toBeCloseTo(CANVAS_INSETS.top, 5);
  });

  it('anchors only the overflowing axis and centres the other', () => {
    const inner = { x: 0, y: 0, width: 4000, height: 400 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS, 1, 0.6)!;
    const s = scaleOf(box);
    expect(s).toBeCloseTo(0.6, 5);
    expect((inner.x - box.x) * s).toBeCloseTo(CANVAS_INSETS.left, 5);
    const cy = (inner.y + inner.height / 2 - box.y) * s;
    expect(cy).toBeCloseTo(CANVAS_INSETS.top + free.h / 2, 5);
  });

  it('keeps fit-everything when no floor is given', () => {
    const inner = { x: 0, y: 0, width: 4000, height: 3000 };
    const box = fitViewbox(inner, outer, CANVAS_INSETS)!;
    expect(scaleOf(box)).toBeLessThan(0.3);
  });
});
