import { EASE } from './tokens';

export type Effect = 'appear' | 'fade' | 'wipe' | 'remove' | 'pulse' | 'glide' | 'draw' | 'undraw' | 'halo' | 'none';

// One thing that happens at a time. Times are ms from the start of the run.
// Animations use `fill: 'backwards'` and no forward fill, so the element's natural (final) state is what
// remains after a finish or a cancel: there is nothing to undo.
export type Step = {
  effect: Effect;
  at: number;
  dur: number;
  ease?: string;
  // The element that animates (appear, fade, wipe, remove, pulse, glide).
  target?: Element;
  // A line that draws or undraws, with its length in px and the arrowhead shown when it arrives.
  path?: SVGElement;
  length?: number;
  marker?: string;
  // A node that is added to the run's layer for the run (a removed element's old graphics, a halo).
  node?: Element;
  // appear: the pose it starts from.
  from?: string;
  // glide: the offset it starts from.
  dx?: number;
  dy?: number;
  // The text of the status line from this step on.
  status?: string | null;
};

// Where the cursor goes, in screen px. `ride`: points to follow on the way in (absolute ms).
export type Visit = { at: number; x: number; y: number; ride?: { t: number; x: number; y: number }[] };

export type CursorFrame = { offset: number; x: number; y: number; easing: string };
export type CursorPlan = { frames: CursorFrame[]; duration: number; fadeIn: number; fadeOut: number };
export type Timeline = { steps: Step[]; total: number; cursor: CursorPlan | null };

// The cursor arrives this long before the element lands, and stays this long after the last one.
const CURSOR_LEAD = 70;
const CURSOR_TAIL = 360;

export const endOf = (steps: readonly Step[]): number =>
  steps.reduce((max, step) => Math.max(max, step.at + step.dur), 0);

// Scales a timeline so it ends by `cap` ms (never stretches a short one). Returns the new end.
export function compress(steps: Step[], cap: number): number {
  const total = endOf(steps);
  if (total <= cap || total === 0) return total;
  const k = cap / total;
  for (const step of steps) {
    step.at *= k;
    step.dur *= k;
  }
  return cap;
}

// Cursor keyframes: hop (glide ease) to each visit a little before the element lands, hold; a visit with a
// `ride` follows those points instead (the pen tip of a flow that is drawing).
export function cursorPlan(visits: readonly Visit[], total: number): CursorPlan | null {
  if (visits.length === 0 || total <= 0) return null;
  const sorted = [...visits].sort((a, b) => a.at - b.at);
  const duration = total + CURSOR_TAIL;
  const pts: { t: number; x: number; y: number; easing: string }[] = [];
  let prev: { t: number; x: number; y: number } | null = null;
  for (const visit of sorted) {
    const arrive = Math.max(0, visit.at - CURSOR_LEAD);
    if (prev && visit.ride && visit.ride.length > 0) {
      for (const p of visit.ride) pts.push({ t: p.t, x: p.x, y: p.y, easing: EASE.linear });
    } else if (prev) {
      const hop = Math.min(260, Math.max(90, (arrive - prev.t) * 0.8));
      pts.push({ t: Math.max(prev.t, arrive - hop), x: prev.x, y: prev.y, easing: EASE.glide });
    }
    pts.push({ t: arrive, x: visit.x, y: visit.y, easing: EASE.linear });
    prev = { t: arrive, x: visit.x, y: visit.y };
  }
  if (!prev) return null;
  pts.push({ t: duration, x: prev.x, y: prev.y, easing: EASE.linear });
  pts.sort((a, b) => a.t - b.t);
  const frames: CursorFrame[] = pts.map((p) => ({
    offset: Math.min(1, Math.max(0, p.t / duration)),
    x: p.x,
    y: p.y,
    easing: p.easing,
  }));
  frames[0].offset = 0;
  if (frames[frames.length - 1].offset !== 1) frames.push({ ...frames[frames.length - 1], offset: 1 });
  const firstAt = Math.max(0, sorted[0].at - CURSOR_LEAD);
  return {
    frames,
    duration,
    fadeIn: Math.min(0.2, (firstAt + 120) / duration),
    fadeOut: Math.min(0.99, (total + 80) / duration),
  };
}
