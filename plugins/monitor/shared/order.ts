/** Marks, in the saved order, where the services you follow end and the others begin. */
export const SEPARATOR = "---";

/**
 * Splits service keys into the ones above the separator, in the saved order, and the others: those
 * saved below the separator, then any new ones alphabetically. Without a separator, every saved key
 * is above it.
 */
export function arrange(keys: readonly string[], order: readonly string[]): { pinned: string[]; others: string[] } {
  const present = new Set(keys);
  const at = order.indexOf(SEPARATOR);
  const pinned = (at === -1 ? order : order.slice(0, at)).filter((key) => present.has(key));
  const below = (at === -1 ? [] : order.slice(at + 1)).filter((key) => present.has(key));
  const placed = new Set([...pinned, ...below]);
  return { pinned, others: [...below, ...keys.filter((key) => !placed.has(key)).sort()] };
}

/**
 * Moves a key, or the separator, to just before `before` (null: to the end); returns the whole
 * order to save. Saved keys missing from `keys` keep their place.
 */
export function moveTo(keys: readonly string[], order: readonly string[], item: string, before: string | null): string[] {
  const all = [...new Set([...keys, ...order.filter((key) => key !== SEPARATOR)])];
  const { pinned, others } = arrange(all, order);
  const sequence = [...pinned, SEPARATOR, ...others].filter((key) => key !== item);
  const at = before === null ? -1 : sequence.indexOf(before);
  sequence.splice(at === -1 ? sequence.length : at, 0, item);
  return sequence;
}

/**
 * The entry a dragged line lands before, after moving `lines` lines in the `shown` list; `end` when
 * it lands last (the first hidden entry while the others are folded, else null).
 */
export function dropTarget(shown: readonly string[], item: string, lines: number, end: string | null): string | null {
  const rest = shown.filter((key) => key !== item);
  const to = Math.max(0, Math.min(rest.length, shown.indexOf(item) + lines));
  return rest[to] ?? end;
}
