/** Pure text helpers for the video renderer, kept apart from the canvas so they can be unit-tested. */

/** Shortens `s` to the longest prefix that, with a trailing "…", fits `maxW`. Never splits a surrogate pair. */
export function fitText(s: string, maxW: number, width: (s: string) => number): string {
  if (width(s) <= maxW) return s;
  const chars = Array.from(s);
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(`${chars.slice(0, mid).join('').trimEnd()}…`) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
}

/** Caches `fn` by its string key; the cache is cleared once it holds more than `limit` entries. */
export function memo<A extends unknown[], R>(key: (...a: A) => string, fn: (...a: A) => R, limit = 2000): (...a: A) => R {
  const cache = new Map<string, R>();
  return (...a: A) => {
    const k = key(...a);
    if (cache.has(k)) return cache.get(k) as R;
    if (cache.size >= limit) cache.clear();
    const v = fn(...a);
    cache.set(k, v);
    return v;
  };
}

/** Splits a word wider than `maxW` into pieces that each fit, by code point (never a surrogate pair). */
export function breakWord(word: string, maxW: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of Array.from(word)) {
    if (cur && width(cur + ch) > maxW) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
