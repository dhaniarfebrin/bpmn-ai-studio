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

// Screen space covered by floating chrome: palette (left), zoom toolbar (right),
// prompt card (bottom) and import warnings (top).
export const CANVAS_INSETS: Insets = { top: 64, right: 120, bottom: 176, left: 88 };

/**
 * Viewbox that fits `inner` into the part of `outer` not covered by `insets`,
 * centred there. Returns null when `inner` has no area (empty diagram).
 */
export function fitViewbox(
  inner: Box,
  outer: { width: number; height: number },
  insets: Insets,
  maxScale = 1,
): Box | null {
  if (!(inner.width > 0) || !(inner.height > 0)) return null;
  const freeW = Math.max(1, outer.width - insets.left - insets.right);
  const freeH = Math.max(1, outer.height - insets.top - insets.bottom);
  const s = Math.min(freeW / inner.width, freeH / inner.height, maxScale);
  return {
    x: inner.x + inner.width / 2 - (insets.left + freeW / 2) / s,
    y: inner.y + inner.height / 2 - (insets.top + freeH / 2) / s,
    width: outer.width / s,
    height: outer.height / s,
  };
}
