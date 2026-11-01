import { describe, expect, it } from 'vitest';
import { compress, cursorPlan, endOf, type Step } from './timeline';

const step = (at: number, dur: number): Step => ({ effect: 'fade', at, dur });

describe('compress', () => {
  it('scales a long timeline so it ends at the cap', () => {
    const steps = [step(0, 1000), step(4000, 1000)];
    expect(compress(steps, 2500)).toBe(2500);
    expect(endOf(steps)).toBeCloseTo(2500);
    // The order and the proportions stay.
    expect(steps[1].at).toBeCloseTo(2000);
    expect(steps[0].dur).toBeCloseTo(500);
  });

  it('never stretches a short timeline', () => {
    const steps = [step(0, 300), step(100, 400)];
    expect(compress(steps, 1200)).toBe(500);
    expect(steps[1].at).toBe(100);
    expect(steps[1].dur).toBe(400);
  });

  it('handles an empty timeline', () => {
    expect(compress([], 1200)).toBe(0);
  });
});

describe('cursorPlan', () => {
  it('has no plan without visits or time', () => {
    expect(cursorPlan([], 1000)).toBeNull();
    expect(cursorPlan([{ at: 0, x: 1, y: 1 }], 0)).toBeNull();
  });

  it('keeps offsets monotonic in [0, 1] and ends on the last visit', () => {
    const plan = cursorPlan(
      [
        { at: 500, x: 100, y: 100 },
        { at: 0, x: 10, y: 10 },
        { at: 900, x: 200, y: 50 },
      ],
      1200,
    );
    expect(plan).not.toBeNull();
    const offsets = plan?.frames.map((frame) => frame.offset) ?? [];
    expect(offsets[0]).toBe(0);
    expect(offsets[offsets.length - 1]).toBe(1);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]).toBeGreaterThanOrEqual(offsets[i - 1]);
      expect(offsets[i]).toBeLessThanOrEqual(1);
    }
    const last = plan?.frames[plan.frames.length - 1];
    expect([last?.x, last?.y]).toEqual([200, 50]);
    expect(plan?.duration).toBe(1200 + 360);
    expect(plan?.fadeIn).toBeLessThanOrEqual(plan?.fadeOut ?? 0);
  });

  it('follows the ride points of a visit instead of hopping', () => {
    const plan = cursorPlan(
      [
        { at: 0, x: 0, y: 0 },
        {
          at: 600,
          x: 100,
          y: 0,
          ride: [
            { t: 200, x: 20, y: 0 },
            { t: 500, x: 100, y: 0 },
          ],
        },
      ],
      800,
    );
    const linear = plan?.frames.filter((frame) => frame.easing === 'linear').length ?? 0;
    const glide = plan?.frames.filter((frame) => frame.easing !== 'linear').length ?? 0;
    expect(glide).toBe(0);
    expect(linear).toBeGreaterThan(3);
  });
});
