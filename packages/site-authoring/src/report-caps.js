/**
 * The one place the theme report's evidence caps live (TR01477).
 *
 * The bounded stdout result keeps a few rows of each kind of evidence; `theme resolve --out` keeps all of it.
 * Each source collects either every row (when the complete report was asked for) or only as many as these caps
 * allow, and these helpers cut the complete evidence to the same shape the capped source would have produced, so
 * the bounded result is the same bytes whether or not a file was also written.
 */

/** Skipped navigation and footer page links listed with their count. */
export const MAXIMUM_SKIPPED_LINKS = 50;
/** Section and call-to-action uses of a context, and the page sources a usage count skipped. */
export const MAXIMUM_LISTED_USES = 20;
/** Status-color paint records, counted per family; a warning keeps all its records or none. */
export const MAXIMUM_STATUS_RECORDS = 12;

/** The list of skipped links cut to the cap, keeping the true count and saying when rows were left out. */
export function capSkippedLinks(skipped) {
  if (skipped === undefined) return undefined;
  return {
    count: skipped.count,
    items: skipped.items.slice(0, MAXIMUM_SKIPPED_LINKS),
    ...(skipped.count > MAXIMUM_SKIPPED_LINKS ? { truncated: true } : {}),
  };
}

/** A row list with its true total, cut to the cap. `total` counts rows the source never kept as well. */
export function capListedRows({ items, total }, limit = MAXIMUM_LISTED_USES) {
  const kept = items.slice(0, limit);
  return { items: kept, total, truncated: total > kept.length };
}

/** Per-context use counts with each context's listed uses cut to the cap. */
export function capContextUsage(usage) {
  if (usage === undefined) return undefined;
  return new Map([...usage].map(([name, { usedIn, ...counts }]) => [
    name,
    { ...counts, ...(usedIn === undefined ? {} : { usedIn: capListedRows(usedIn) }) },
  ]));
}

/** A usage scan whose lists are cut to the caps; counts, status and unavailability are untouched. */
export function capUsageScan(scan) {
  if (scan === undefined) return undefined;
  return {
    ...scan,
    usage: capContextUsage(scan.usage),
    ...(scan.skipped === undefined ? {} : { skipped: capListedRows(scan.skipped) }),
  };
}
