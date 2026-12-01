/**
 * YYYY-MM-DD of the calendar day `d` falls on in the user's timezone.
 *
 * `d.toISOString().slice(0, 10)` returns the UTC day instead: at local
 * midnight anywhere east of UTC that is the previous day.
 */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * `<YYYY-MM-DD>-<HH:MM>` of a focus block's start, for the
 * `focus-block-<date>-<HH:MM>` test id (`e2e/TESTIDS-REQUIRED.md` §4).
 *
 * The dashboard grid is the browser's own zone, so the key is read with local
 * getters — and on the 24-hour clock, never through `formatTime`, which
 * carries the user's 12/24 choice.
 */
export function focusBlockKey(start: Date): string {
  const hh = String(start.getHours()).padStart(2, "0");
  const mm = String(start.getMinutes()).padStart(2, "0");
  return `${localISODate(start)}-${hh}:${mm}`;
}

/** YYYY-MM-DD of the Monday of the week containing the local date `iso`. */
export function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return localISODate(date);
}
