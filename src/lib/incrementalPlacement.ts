export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };

// Keeps the target layout's offset from the anchor, applied to the anchor's live centre.
export function relativeCenter(anchorLive: Point, anchorTarget: Point, nodeTarget: Point): Point {
  return {
    x: anchorLive.x + (nodeTarget.x - anchorTarget.x),
    y: anchorLive.y + (nodeTarget.y - anchorTarget.y),
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Median live-minus-target offset over shared shapes. The median ignores shapes
// the user moved far away.
export function alignmentOffset(pairs: Array<{ live: Point; target: Point }>): Point {
  return {
    x: median(pairs.map((pair) => pair.live.x - pair.target.x)),
    y: median(pairs.map((pair) => pair.live.y - pair.target.y)),
  };
}

function collides(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

// Nudges the centre down by `step` until the box is free. After `tries` nudges the
// last candidate is returned even when it still collides.
export function firstFreeCenter(
  center: Point,
  size: { width: number; height: number },
  obstacles: Box[],
  step = 40,
  tries = 6,
): Point {
  let candidate = center;
  for (let attempt = 0; attempt <= tries; attempt++) {
    candidate = { x: center.x, y: center.y + attempt * step };
    const box = {
      x: candidate.x - size.width / 2,
      y: candidate.y - size.height / 2,
      width: size.width,
      height: size.height,
    };
    if (!obstacles.some((obstacle) => collides(box, obstacle))) return candidate;
  }
  return candidate;
}
