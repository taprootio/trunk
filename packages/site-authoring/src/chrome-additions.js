import { LIMITS } from "./constants.js";
import { usedInOf, withoutUsedIn } from "./status-warning-paints.js";

// The chrome extras may use at most this much of a result, whatever room is left.
const MAXIMUM_ADDITION_BYTES = 8 * 1024;
// Room kept for the envelope a verb wraps around its fields.
const ENVELOPE_RESERVE_BYTES = 2048;

const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");

/** The skipped-link report cut to `room` bytes: the count stays, the list shrinks, and `truncated` says so. */
export function boundSkippedLinks(skipped, room = MAXIMUM_ADDITION_BYTES) {
  if (bytes(skipped) <= room) return skipped;
  const items = [];
  let used = bytes({ ...skipped, items: [], truncated: true });
  // The report did not fit, so at least one row goes: `truncated: true` is shorter than a `false` it replaces.
  for (const item of skipped.items.slice(0, -1)) {
    const size = bytes(item) + (items.length === 0 ? 0 : 1);
    if (used + size > room) break;
    items.push(item);
    used += size;
  }
  return {
    ...skipped,
    items,
    ...(items.length < skipped.items.length || skipped.truncated ? { truncated: true } : {}),
  };
}

/**
 * Adds the context-usage fields (TR01426) to a finished, already fitted result from the bytes it has left: each
 * warning's `usedIn` list and `contextUsageSkipped`. They never displace a field that is already in the result.
 * When they do not all fit, `usedIn` lists are shed first, last warning first, and then the skipped rows are cut
 * to the total; a summary that cannot fit is left out of the JSON.
 */
export function addUsageFields(result, { usedIn = new Map(), skipped } = {}) {
  const records = result.statusWarningPaints;
  const wanted = records === undefined ? [] : [...usedIn].filter(([warning]) => records.some((record) => record.warning === warning));
  if (wanted.length === 0 && skipped === undefined) return result;
  // The result is already wrapped, so what it measures is what is left.
  const room = LIMITS.githubOutputBytes - bytes(result);
  const fit = (available) => {
    const kept = [...wanted];
    while (kept.length > 0 && listCost(kept) + skippedCost > available) kept.pop();
    let reported = skipped;
    if (skipped !== undefined && listCost(kept) + skippedCost > available) {
      const left = available - listCost(kept);
      reported = boundSkippedLinks(skipped, left - keyBytes);
      if (keyBytes + bytes(reported) > left) reported = undefined;
    }
    return { kept, reported };
  };
  // Adding a list to a record costs its comma and `"usedIn":[...]`, which is the object's size less its two braces.
  const listCost = (rows) => rows.reduce((sum, [, list]) => sum + bytes({ usedIn: list }) - 1, 0);
  // What the field adds beyond its value: the comma, the quoted key and the colon.
  const keyBytes = bytes({ contextUsageSkipped: 0 }) - 3 + 1;
  const skippedCost = skipped === undefined ? 0 : keyBytes + bytes(skipped);
  let { kept, reported } = fit(room);
  // A field left out is named, so a caller reading only JSON knows to narrow the run (TR01433).
  let omitted;
  const marker = (left, dropped) => ({
    ...(left > 0 ? { usedIn: left } : {}),
    ...(dropped ? { contextUsageSkipped: true } : {}),
    narrowWith: "taproot-site theme resolve --scheme <light|dark> --context <name>",
  });
  const markerCost = bytes({ usageFieldsOmitted: marker(wanted.length, true) }) + 1;
  // When even the marker cannot fit, the progress text is all that is left.
  if ((kept.length < wanted.length || (skipped !== undefined && reported === undefined)) && room >= markerCost) {
    ({ kept, reported } = fit(room - markerCost));
    omitted = marker(wanted.length - kept.length, skipped !== undefined && reported === undefined);
  }
  const lists = new Map(kept);
  const seen = new Set();
  return {
    ...result,
    ...(records === undefined ? {} : {
      statusWarningPaints: records.map((record) => {
        if (seen.has(record.warning)) return record;
        seen.add(record.warning);
        return lists.has(record.warning) ? { ...record, usedIn: lists.get(record.warning) } : record;
      }),
    }),
    ...(reported === undefined ? {} : { contextUsageSkipped: reported }),
    ...(omitted === undefined ? {} : { usageFieldsOmitted: omitted }),
  };
}

/**
 * Fits the skipped-link report and the status-paint records into what the rest of a result leaves, so a large
 * valid workspace never turns into output.too_large because of them. Counts stay; the skipped list shrinks with
 * `truncated: true`, and whole paint groups are dropped and counted in `statusWarningPaintsOmitted`.
 */
export function fitChromeAdditions(fields) {
  const { skippedNavigationLinks, statusWarningPaints: listedPaints, statusWarningPaintsOmitted = 0, contextUsageSkipped, ...rest } = fields;
  if (skippedNavigationLinks === undefined && listedPaints === undefined && contextUsageSkipped === undefined) return fields;
  // The usage fields come last, from what the existing records leave, so they never change what those keep.
  const usedIn = usedInOf(listedPaints);
  const statusWarningPaints = withoutUsedIn(listedPaints);
  let room = Math.min(MAXIMUM_ADDITION_BYTES, LIMITS.githubOutputBytes - bytes(rest) - ENVELOPE_RESERVE_BYTES);
  const fitted = { ...rest };
  if (statusWarningPaints !== undefined) {
    const kept = [];
    const groups = [];
    for (const record of statusWarningPaints) {
      if (groups.at(-1)?.[0].warning === record.warning) groups.at(-1).push(record);
      else groups.push([record]);
    }
    let used = 0;
    let omitted = statusWarningPaintsOmitted;
    for (const group of groups) {
      const size = bytes(group);
      if (used + size > room / 2) omitted += 1;
      else {
        kept.push(...group);
        used += size;
      }
    }
    room -= used;
    if (kept.length > 0) fitted.statusWarningPaints = kept;
    if (omitted > 0) fitted.statusWarningPaintsOmitted = omitted;
  }
  if (skippedNavigationLinks !== undefined) fitted.skippedNavigationLinks = boundSkippedLinks(skippedNavigationLinks, room);
  return addUsageFields(fitted, { usedIn, skipped: contextUsageSkipped });
}
