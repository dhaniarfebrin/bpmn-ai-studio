/**
 * Pure layout math of the video card: how many rows fit in the space left and how tall each one is.
 * The renderer (canvas) and the storyboard share the caps and the form timing from here.
 */

/** Tracks and branches a card shows at most; the rest is told as "+n more". */
export const MAX_TRACKS = 4;
export const MAX_BRANCHES = 4;

/** Form field i appears at FORM_START + i * FORM_STEP seconds; its pop cue lands FORM_POP_LAG after that. */
export const FORM_START = 0.9;
export const FORM_STEP = 0.65;
export const FORM_POP_LAG = 0.05;
/** The text of a typed field starts this long after the field appears. */
export const FORM_TYPE_LAG = 0.3;

export interface RowFit {
  /** Rows drawn. */
  rows: number;
  /** Pitch (row height plus gap) in layout pixels. */
  pitch: number;
  /** Rows that do not fit. */
  more: number;
}

/**
 * Fits `total` rows into `avail` pixels: the ideal pitch when there is room, a smaller one down to `floor`
 * when not, and when even that is too much fewer rows (`more` says how many are left out). `reserve` is the height
 * of the "+n more" pill; it is kept free when `forceReserve` is set or when rows are left out.
 */
export function fitRows(
  total: number,
  avail: number,
  ideal: number,
  floor: number,
  reserve = 0,
  forceReserve = false
): RowFit {
  const room = forceReserve ? avail - reserve : avail;
  if (total * floor <= room)
    return { rows: total, pitch: Math.min(ideal, Math.floor(room / Math.max(1, total))), more: 0 };
  const left = Math.max(0, avail - reserve);
  const rows = Math.min(total, Math.floor(left / floor));
  return { rows, pitch: floor, more: total - rows };
}

/** The first `rows` items, but the chosen one always among them: when it lies beyond, it takes the last slot. */
export function visibleBranches<T extends { flowId: string }>(
  items: T[],
  chosen: string | undefined,
  rows: number
): T[] {
  const list = items.slice(0, Math.max(0, rows));
  const at = items.findIndex((b) => b.flowId === chosen);
  if (at >= list.length && list.length > 0) list[list.length - 1] = items[at];
  return list;
}
