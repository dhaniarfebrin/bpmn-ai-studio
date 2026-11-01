// Motion tokens: the "Pen" tempo. Easings and timings are the values the owner approved in the prototype.

export const EASE = {
  // Same curve as --ease in index.css.
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  glide: 'cubic-bezier(0.45, 0, 0.15, 1)',
  // A flow draws at constant speed, so the cursor can ride the pen tip.
  linear: 'linear',
} as const;

export const TEMPO = {
  appear: { dur: 340, ease: EASE.out, from: 'scale(0.9)' },
  // Container wipe, left to right.
  wipe: 520,
  // Same-rank stagger, top to bottom.
  rowGap: 60,
  draw: { speed: 1.9, min: 160, max: 460, ease: EASE.linear },
  // n = nodes + flows + containers; k = changed things. The whole timeline is compressed to the cap.
  capGenerate: (n: number) => Math.min(2500, 700 + 60 * n),
  capEdit: (k: number) => Math.min(1200, 450 + 180 * k),
} as const;

// Reduced motion: one short opacity fade, nothing else.
export const REDUCED_FADE = 180;
// More animated items than this: ranks are grouped into beats.
export const BEATS_THRESHOLD = 120;
export const MAX_BEATS = 14;
export const BEAT_GAP = 120;

// Attribute on the canvas container while a run plays (read by CSS and by tests).
export const REVEAL_ATTR = 'data-reveal';
