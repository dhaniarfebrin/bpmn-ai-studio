import { describe, expect, it } from 'vitest';
import { shiftToFree } from './useWalkCanvas';

const insets = { top: 64, right: 372, bottom: 72, left: 32 };
const outer = { width: 1440, height: 900 };
const view = { x: 0, y: 0, width: 1440, height: 900, scale: 1 };
const box = (x: number, y: number) => ({ x, y, width: 100, height: 80 });

describe('shiftToFree', () => {
  it('leaves an element that is in the free area where it is', () => {
    expect(shiftToFree(view, outer, insets, box(400, 300))).toBeNull();
  });

  it('moves an element hidden under the right card to the middle of the free area', () => {
    const next = shiftToFree(view, outer, insets, box(1200, 300))!;
    // Free area: 64..1036 wide (32 margin each side), centre 550; element centre 1250.
    expect(next.x).toBeCloseTo(1250 - 550);
    // Free area: 96..796 high, centre 446; element centre 340.
    expect(next.y).toBeCloseTo(340 - 446);
  });

  it('works at another zoom', () => {
    const zoomed = { x: 100, y: 50, width: 720, height: 450, scale: 2 };
    expect(shiftToFree(zoomed, outer, insets, box(150, 100))).toBeNull();
    const next = shiftToFree(zoomed, outer, insets, box(900, 60))!;
    expect(next.x).toBeCloseTo(950 - 550 / 2);
  });

  it('moves an element above the top pills down into view', () => {
    const next = shiftToFree({ ...view, y: 200 }, outer, insets, box(400, 210))!;
    expect(next.y).toBeLessThan(200);
  });
});
