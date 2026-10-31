export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// The least space a diagram keeps from each edge of the canvas: the top pills, the view pill and the
// snackbars at the bottom, a side margin. Floating cards are measured at fit time (see measureInsets) and
// only ever add to this floor.
export const CANVAS_INSETS: Insets = { top: 64, right: 32, bottom: 72, left: 32 };

// Below this zoom the text of a diagram is hard to read.
export const READABLE_MIN_SCALE = 0.6;

/**
 * Viewbox that fits `inner` into the part of `outer` not covered by `insets`,
 * centred there. Returns null when `inner` has no area (empty diagram).
 * With `minScale`, a diagram that needs a smaller scale is shown at `minScale`
 * instead; an axis that overflows is anchored at its start (left/top, where a
 * process begins) and an axis that still fits stays centred.
 */
export function fitViewbox(
  inner: Box,
  outer: { width: number; height: number },
  insets: Insets,
  maxScale = 1,
  minScale = 0,
): Box | null {
  if (!(inner.width > 0) || !(inner.height > 0)) return null;
  const freeW = Math.max(1, outer.width - insets.left - insets.right);
  const freeH = Math.max(1, outer.height - insets.top - insets.bottom);
  const s = Math.max(Math.min(freeW / inner.width, freeH / inner.height, maxScale), minScale);
  const place = (start: number, size: number, lead: number, free: number) =>
    size * s <= free ? start + size / 2 - (lead + free / 2) / s : start - lead / s;
  return {
    x: place(inner.x, inner.width, insets.left, freeW),
    y: place(inner.y, inner.height, insets.top, freeH),
    width: outer.width / s,
    height: outer.height / s,
  };
}
