import { sanitizeDiagnostic } from "./errors.js";
import { MAXIMUM_STATUS_RECORDS } from "./report-caps.js";
import { getPaintingComponents } from "./token-reach.js";

/**
 * Which components render the status colors a warning names (TR01412).
 *
 * Espalier's status-color warnings say two families are hard to tell apart; they
 * do not say whether anything in the author's site paints either one. These
 * records name the components that do, read from the token manifest through
 * the same catalog `help tokens` uses.
 */

const STATUS_FAMILIES = Object.freeze(["danger", "success", "warning", "info"]);
// Everything before these words is the list of names the warning is about.
const NAMES_END = / (?:are hard to distinguish|cannot be separated|may not separate)/u;
const ACTION_ALIAS = /actionBackground is sourced from the "([a-z]+)" status family/u;

/** The status families a warning names, whatever the warning's remedy says. */
function familiesIn(warning) {
  const alias = ACTION_ALIAS.exec(warning);
  if (alias !== null) return STATUS_FAMILIES.filter((family) => family === alias[1]);
  const start = warning.indexOf("Status colors ");
  if (start === -1) return [];
  const listed = warning.slice(start + "Status colors ".length).split(NAMES_END)[0];
  const names = new Set([...listed.matchAll(/"([a-z]+)"/gu)].map((match) => match[1]));
  return STATUS_FAMILIES.filter((family) => names.has(family));
}

const CONTEXT_SCOPE = /^(?:light|dark): contexts\.([^:]+): /u;
export const UNUSED_CONTEXT_NOTE = "no use found in this workspace";

const longestUsageCounts = {
  header: false,
  footer: false,
  listingCards: false,
  placeCard: false,
  placeVerdict: false,
  saveButton: false,
  folders: Number.MAX_SAFE_INTEGER,
  sections: Number.MAX_SAFE_INTEGER,
  ctas: Number.MAX_SAFE_INTEGER,
};
const warningUsageBytes = Math.max(
  Buffer.byteLength(JSON.stringify({ usedBy: longestUsageCounts })),
  Buffer.byteLength(JSON.stringify({ usedBy: null, usedByNote: UNUSED_CONTEXT_NOTE })),
) - 1;

/** Hold the same room for counts before fitting a theme report with or without page evidence. */
export function warningUsageByteReserve(records) {
  return records.filter(({ warning }) => CONTEXT_SCOPE.test(warning)).length * warningUsageBytes;
}

/**
 * The warnings whose record groups fit the bound, each with its families. A warning keeps all of its records or
 * none: once a group would pass the bound, it and every later one are left out. `complete` (TR01477) keeps every
 * group, for the report written to a file.
 */
function retainedGroups(warnings, complete = false) {
  const retained = [];
  let count = 0;
  for (const warning of new Set(warnings ?? [])) {
    const families = familiesIn(warning);
    if (!complete && count + families.length > MAXIMUM_STATUS_RECORDS) break;
    count += families.length;
    retained.push({ warning, families });
  }
  return retained;
}

/**
 * Whether a warning the report keeps is a status-color warning for a named context, the only kind a usage read can
 * annotate. A warning the bound drops never triggers the read.
 */
export function hasContextScopedStatusWarning(warnings) {
  return retainedGroups(warnings).some(({ warning, families }) => families.length > 0 && CONTEXT_SCOPE.test(warning));
}

/** The context names the context-scoped status warnings mention, the only ones a usage count needs to keep. */
export function contextScopedNames(warnings, { complete = false } = {}) {
  const names = new Set();
  for (const { warning, families } of retainedGroups(warnings, complete)) {
    const name = families.length > 0 ? CONTEXT_SCOPE.exec(warning)?.[1] : undefined;
    if (name !== undefined) names.add(name);
  }
  return names;
}

/**
 * What a context-scoped warning's record says about use; nothing without workspace evidence (TR01419). With
 * `listed`, the first record of the warning also lists the sections and calls to action behind the counts (TR01426).
 */
function usageFields(warning, usage, listed) {
  const name = usage === undefined ? undefined : CONTEXT_SCOPE.exec(warning)?.[1];
  if (name === undefined) return {};
  const used = usage.get(name);
  if (used === undefined) return { usedBy: null, usedByNote: UNUSED_CONTEXT_NOTE };
  const { usedIn, ...counts } = used;
  return { usedBy: counts, ...(listed && usedIn !== undefined ? { usedIn } : {}) };
}

const USE_KIND_LABEL = Object.freeze({ section: "section", cta: "call to action" });

const USAGE_SURFACES = [
  ["header", "header"],
  ["footer", "footer"],
  ["listingCards", "listing cards"],
  ["placeCard", "place card"],
  ["placeVerdict", "place verdict"],
  ["saveButton", "save button"],
];
const USAGE_COUNTS = [
  ["folders", "folder(s)"],
  ["sections", "section(s)"],
  ["ctas", "call(s) to action"],
];

/** The text line saying what uses the warning's context, or none. */
function usageLine(record) {
  if (record.usedBy === undefined) return [];
  if (record.usedBy === null) return [`  Used by: ${record.usedByNote}`];
  const parts = USAGE_SURFACES.filter(([key]) => record.usedBy[key]).map(([, label]) => label);
  for (const [key, label] of USAGE_COUNTS) {
    const count = record.usedBy[key];
    if (count > 0) parts.push(`${count} ${label}`);
  }
  const { items = [], total = 0 } = record.usedIn ?? {};
  const where = items.map(({ file, kind, position }) => `${file} ${USE_KIND_LABEL[kind] ?? kind} ${position}`);
  if (total > items.length) where.push(`and ${total - items.length} more`);
  return [`  Used by: ${parts.join(", ")}${where.length > 0 ? `: ${where.join(", ")}` : ""}`];
}

/**
 * Where the text view finds the `usedIn` lists a JSON result shed to fit its bound. A symbol key is not
 * serialized, so the JSON stays as fitted while the default text output still names the pages.
 */
export const TEXT_USED_IN = Symbol("theme-resolve.textUsedIn");

/** The records with the text view's `usedIn` lists put back where the JSON dropped them. */
export function withTextUsedIn(records, lists) {
  if (records === undefined || lists === undefined) return records;
  const seen = new Set();
  return records.map((record) => {
    if (seen.has(record.warning)) return record;
    seen.add(record.warning);
    return record.usedIn === undefined && lists.has(record.warning) ? { ...record, usedIn: lists.get(record.warning) } : record;
  });
}

/** The records' `usedIn` lists by warning, which sit on each warning's first record. */
export function usedInOf(records) {
  return new Map((records ?? []).filter((record) => record.usedIn !== undefined).map((record) => [record.warning, record.usedIn]));
}

/** The records without their `usedIn` lists, the shape every existing fitting stage sizes. */
export function withoutUsedIn(records) {
  return records?.map(({ usedIn: _listed, ...record }) => record);
}

/** The one text line naming the pages a context-scoped count left out, or none. */
export function notCountedLine(skipped) {
  if (skipped === undefined) return [];
  const files = skipped.items.map(({ file, code }) => `${sanitizeDiagnostic(file, "")} (${code})`);
  if (skipped.total > skipped.items.length) files.push(`and ${skipped.total - skipped.items.length} more`);
  return [`Not counted: ${skipped.total} page source(s) skipped: ${files.join(", ")}`];
}

/** The one text line saying the page inventory could not be read, so no usage was counted. */
export function usageUnavailableLine(unavailable) {
  if (unavailable === undefined) return [];
  return [`Usage not counted: the page inventory could not be read (${unavailable.code}${unavailable.field === undefined ? "" : `, ${unavailable.field}`}).`];
}

/**
 * One record per status family each status-color warning names. A warning keeps all of its records or none:
 * once a warning's group would pass the bound, it and every later one are left out (see omittedStatusWarnings).
 * With `usage` (see buildContextUsage), records for a context also say what uses that context.
 */
export function statusWarningPaints(warnings, { paintsFor = getPaintingComponents, usage, usedIn = true, complete = false } = {}) {
  return retainedGroups(warnings, complete).flatMap(({ warning, families }) =>
    families.map((family, index) => ({
      warning,
      family,
      paints: paintsFor(family),
      ...usageFields(warning, usage, usedIn && index === 0),
    }))
  );
}

/** How many status warnings have no records, so a reader knows the paint information is incomplete. */
export function omittedStatusWarnings(warnings, records) {
  const covered = new Set(records.map(({ warning }) => warning));
  return new Set((warnings ?? []).filter((warning) => familiesIn(warning).length > 0 && !covered.has(warning))).size;
}

/** The result fields for the records: the list, and how many warnings it could not hold. */
export function statusPaintFields(warnings, records) {
  const omitted = omittedStatusWarnings(warnings, records);
  return {
    ...(records.length === 0 ? {} : { statusWarningPaints: records }),
    ...(omitted === 0 ? {} : { statusWarningPaintsOmitted: omitted }),
  };
}

/** The text line under a warning for each family it names. */
export function statusPaintLines(records, warning) {
  const own = (records ?? []).filter((record) => record.warning === warning);
  const lines = own.map(({ family, paints }) =>
    `  Paints (${family}): ${paints.length === 0 ? "no component paint row in this Espalier release" : paints.join(", ")}`
  );
  // Every record of a warning shares its context, so one line covers them.
  if (own.length > 0) lines.push(...usageLine(own[0]));
  return lines.length > 0 || familiesIn(warning).length === 0 ? lines : ["  Paints: not listed; too many status warnings"];
}
