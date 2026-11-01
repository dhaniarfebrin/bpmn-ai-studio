export interface ClickMods {
  /** Shift: everything between the last selected field and this one. */
  range: boolean;
  /** Cmd or Ctrl: add this field to the selection, or take it out. */
  toggle: boolean;
}

/**
 * Selection after a click on `clicked`. The last id is the primary one, the field the inspector shows.
 * `order` is the field ids in form order, which a range follows.
 */
export function nextSelection(
  current: readonly string[],
  order: readonly string[],
  clicked: string,
  mods: ClickMods
): string[] {
  if (mods.toggle) {
    return current.includes(clicked)
      ? current.filter((id) => id !== clicked)
      : [...current, clicked];
  }
  if (mods.range && current.length > 0) {
    const from = order.indexOf(current[current.length - 1]);
    const to = order.indexOf(clicked);
    if (from >= 0 && to >= 0) {
      const [a, b] = from < to ? [from, to] : [to, from];
      const span = order.slice(a, b + 1).filter((id) => id !== clicked);
      return [...span, clicked];
    }
  }
  return [clicked];
}

/** The selection without the ids that are no longer on the form (same array when nothing changed). */
export function pruneSelection(
  current: readonly string[],
  order: readonly string[]
): readonly string[] {
  const kept = current.filter((id) => order.includes(id));
  return kept.length === current.length ? current : kept;
}
