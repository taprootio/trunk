import { sanitizeDiagnostic } from "./errors.js";
import { isCalendarDate } from "./marketing-contract.js";

/**
 * Turns the analytics responses into the report `analytics summary` prints (TR01229). Nothing here reads the
 * network, and a figure the API did not measure stays absent: it is never shown as zero.
 */

/** The Sources tab's channel names. A contract test in ux compares them, so the two cannot drift. */
export const SOURCE_CHANNELS = Object.freeze({
  ANALYTICS_REFERRER_GROUP_DIRECT: "Direct/unknown",
  ANALYTICS_REFERRER_GROUP_SEARCH: "Search",
  ANALYTICS_REFERRER_GROUP_SOCIAL: "Social",
  ANALYTICS_REFERRER_GROUP_AI_TOOLS: "AI tools",
  ANALYTICS_REFERRER_GROUP_EMAIL: "Email",
  ANALYTICS_REFERRER_GROUP_SHARES: "Shares",
  ANALYTICS_REFERRER_GROUP_TAGGED: "Tagged traffic",
  ANALYTICS_REFERRER_GROUP_INTERNAL: "Internal navigation",
  ANALYTICS_REFERRER_GROUP_OTHER: "Other",
});

const OTHER_GROUP = "ANALYTICS_REFERRER_GROUP_OTHER";
const QUALITIES = Object.freeze({
  ANALYTICS_METRIC_QUALITY_EXACT: "exact",
  ANALYTICS_METRIC_QUALITY_ESTIMATED: "estimated",
});
const UNAVAILABLE = "unavailable";
const WIRE_DAY = /^(\d{4}-\d{2}-\d{2})T/u;

const list = (value) => (Array.isArray(value) ? value : []);
const text = (value) => sanitizeDiagnostic(value, "");
const formatCount = (value) => value.toLocaleString("en-US");
const formatOneDecimal = (value) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });

/** An int64 arrives as a string of digits. Anything else is a count the API did not give. */
function count(value) {
  const number = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function dayRange(range) {
  const from = WIRE_DAY.exec(range?.start ?? "")?.[1];
  const to = WIRE_DAY.exec(range?.end ?? "")?.[1];
  return from === undefined || to === undefined ? undefined : { from, to };
}

/** Leaves out each field the API gave no value for. */
const given = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** What the API says about how a figure was measured: its quality, and how much of the period it covers. */
function measurement(metric) {
  const quality = QUALITIES[metric?.quality] ?? UNAVAILABLE;
  const coverage = metric?.coverage ?? {};
  return {
    quality,
    complete: quality !== UNAVAILABLE && coverage.complete === true,
    ...given({
      observedDays: count(metric?.observedDayCount),
      requestedDays: count(coverage.requestedDayCount),
      availablePeriod: coverage.rangeRestricted === true ? dayRange(coverage.effectiveRange) : undefined,
    }),
  };
}

function pageViewFigure(metric) {
  const measured = measurement(metric);
  const total = measured.quality === UNAVAILABLE ? undefined : count(metric.total);
  return { ...(total === undefined ? {} : { total }), ...measured };
}

const dayWords = (day, options) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", ...options });

/** "October 1 to 31, 2026". The year is always there, because January is compared with December of the year before. */
function periodWords({ from, to }) {
  const last = dayWords(to, { year: "numeric" });
  if (from === to) return last;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dayWords(from)} to ${last.replace(/^\S+ /u, "")}`;
  return `${dayWords(from, from.slice(0, 4) === to.slice(0, 4) ? {} : { year: "numeric" })} to ${last}`;
}

/** The change in words. The Analytics page says the same, and a contract test in ux compares the two. */
function comparisonWords(state, { percentChange, period, pageViews }) {
  const dates = period === undefined ? "the period before" : periodWords(period);
  const total = pageViews === undefined ? "" : ` (${formatCount(pageViews)} ${pageViews === 1 ? "page view" : "page views"})`;
  switch (state) {
    case "available": {
      // Round before choosing the sign, so a tiny change reads "0%" and not "+0%" or "-0%".
      const rounded = Math.round(percentChange * 10) / 10 || 0;
      return `${rounded > 0 ? "+" : ""}${rounded}% from ${dates}${total}`;
    }
    case "no_earlier_views":
      return `no percentage, because ${dates} had 0 page views`;
    case "no_change":
      return `no change from ${dates}${total}`;
    case "not_comparable":
      return `no comparison, because ${dates} was measured differently`;
  }
  return `a comparison with ${dates} is unavailable`;
}

const COMPARISON_STATES = Object.freeze({
  ANALYTICS_COMPARISON_STATE_AVAILABLE: "available",
  ANALYTICS_COMPARISON_STATE_NEW_NO_BASELINE: "no_earlier_views",
  ANALYTICS_COMPARISON_STATE_NO_CHANGE: "no_change",
  ANALYTICS_COMPARISON_STATE_INCOMPATIBLE: "not_comparable",
});

/** The change from the period before. A percentage appears only when the API's state gives one. */
export function comparisonOf(comparison) {
  const percentChange = comparison?.percentChange;
  let state = COMPARISON_STATES[comparison?.state] ?? UNAVAILABLE;
  if (state === "available" && !Number.isFinite(percentChange)) state = UNAVAILABLE;
  const figures = given({
    percentChange: state === "available" ? percentChange : undefined,
    period: dayRange(comparison?.priorRange),
    pageViews: count(comparison?.priorTotal),
  });
  return { state, ...figures, description: comparisonWords(state, figures) };
}

function dailyVisitorFigure(metric) {
  const measured = measurement(metric);
  const average = metric?.averageDaily;
  const usable = measured.quality !== UNAVAILABLE && Number.isFinite(average) && (measured.observedDays ?? 0) > 0;
  return { ...(usable ? { averagePerDay: average } : {}), ...measured };
}

/** One source's row. The grouped small sources are one row with their number. */
function sourceRow(entry, channel) {
  const members = list(entry.members).length;
  const grouped = members === 0 ? 0 : members + (count(entry.otherMemberCount) ?? 0);
  const name = text(entry.displayName) || text(entry.key) || channel;
  return {
    source: grouped === 0 ? name : `${name} (${formatCount(grouped)})`,
    channel,
    ...given({ pageViews: count(entry.viewCount) }),
  };
}

/** A group's sources. A group with none of its own, such as Direct/unknown, is one row from the group's count. */
function groupRows(group) {
  const key = group.group ?? OTHER_GROUP;
  const channel = SOURCE_CHANNELS[key] ?? text(key);
  const sources = list(group.topDomains);
  if (sources.length > 0) return sources.map((entry) => sourceRow(entry, channel));
  const pageViews = count(group.viewCount);
  return pageViews === undefined || pageViews === 0 ? [] : [{ source: channel, channel, pageViews }];
}

/** Every source with its channel, ordered as the Sources tab lists them. */
export function sourceRows(groups) {
  return list(groups).flatMap(groupRows).sort((left, right) =>
    (right.pageViews ?? 0) - (left.pageViews ?? 0) || left.source.localeCompare(right.source)
  );
}

/** The Sources tab's sentences for page views it cannot attribute; only a count above zero has one. */
export function sourceCoverageNotes(coverage) {
  const notes = [];
  const add = (value, sentence) => {
    const views = count(value);
    if (views !== undefined && views > 0) notes.push(sentence(formatCount(views), views === 1 ? "page view" : "page views"));
  };
  add(coverage?.preAttributionDirectPageViews, (views, noun) =>
    `${views} Direct/unknown ${noun} in this range were collected before source tagging, so some of them may be `
    + "internal navigation or tagged links.");
  add(coverage?.unreportedTagPageViews, (views, noun) =>
    `${views} ${noun} carried a campaign, source or medium tag that Taproot does not report. A recognized source is `
    + "still counted under that source.");
  add(coverage?.referrerUnresolvedPageViews, (views, noun) =>
    `${views} ${noun} could not be checked against your site's own addresses, so some may be internal navigation.`);
  return notes;
}

/**
 * How far a source, country or device list can be trusted. `complete` says that the whole period was measured, and
 * `detailComplete` that the rows account for every page view in the measured days. Either can be false alone.
 */
function listMeasurement(response) {
  const evidence = response.dimensionEvidence;
  return {
    ...measurement(evidence?.compatiblePageViews ?? response.pageViews),
    detailComplete: evidence?.valuesComplete === true,
  };
}

function namedRows(entries) {
  return list(entries).map((entry) => {
    const views = count(entry.viewCount);
    return {
      name: text(entry.displayName) || text(entry.key) || "Unknown",
      ...(views === undefined ? {} : { pageViews: views }),
    };
  });
}

function pageRows(entries) {
  return list(entries).map((entry) => {
    const { total, quality, complete } = pageViewFigure(entry.pageViews);
    return {
      path: text(entry.pagePath),
      title: text(entry.title),
      ...(total === undefined ? {} : { pageViews: total }),
      quality,
      complete,
    };
  });
}

/** The day the current count began, for a period that starts before it. Such a period has no figure for its first days. */
function countingStartedOn(retention, { from }) {
  const since = retention?.countedSince;
  return isCalendarDate(since) && from < since ? since : undefined;
}

/**
 * The whole report. `bound(rows, maximumBytes, maximumRows)` cuts a list for the result and says when it did; the
 * caller supplies it because the limit belongs to the command's output.
 */
export function buildAnalyticsReport({ period, overview, pages, sources, countries, devices, bound, pagesShown }) {
  const advanced = overview.retention?.advancedEnabled === true;
  const rows = pageRows(pages.entries);
  const topPages = bound(rows.slice(0, pagesShown), 16 * 1024, pagesShown);
  const notes = advanced
    ? []
    : ["Devices, daily visitors and the comparison with the period before need advanced analytics."];
  return {
    period,
    ...given({ countingStartedOn: countingStartedOn(overview.retention, period) }),
    advancedAnalytics: advanced,
    pageViews: {
      ...pageViewFigure(overview.pageViews),
      ...(advanced ? { comparison: comparisonOf(overview.pageViewComparison) } : {}),
    },
    ...(advanced ? { dailyVisitors: dailyVisitorFigure(overview.dailyVisitors) } : {}),
    topPages: {
      ...pageViewFigure(pages.pageViews),
      items: topPages.items,
      // The API gives no total, so this says only that there are others.
      ...(rows.length > pagesShown || topPages.truncated ? { morePages: true } : {}),
    },
    topSources: {
      ...listMeasurement(sources),
      ...bound(sourceRows(sources.groups), 8 * 1024),
      coverageNotes: sourceCoverageNotes(sources.attributionCoverage),
    },
    topCountries: { ...listMeasurement(countries), ...bound(namedRows(countries.countries), 8 * 1024) },
    ...(devices === undefined
      ? {}
      : { devices: { ...listMeasurement(devices), ...bound(namedRows(devices.devices), 8 * 1024) } }),
    notes,
  };
}

/** "estimated; 28 of 30 days measured", or an empty string for an exact figure over the whole period. */
function caveat({ quality, complete, observedDays, requestedDays }) {
  const parts = [];
  if (quality === "estimated") parts.push("estimated");
  if (!complete && quality !== UNAVAILABLE) {
    parts.push(
      observedDays !== undefined && requestedDays !== undefined && observedDays < requestedDays
        ? `${formatCount(observedDays)} of ${formatCount(requestedDays)} days measured`
        : "part of the period",
    );
  }
  return parts.join("; ");
}

const bracketed = (value) => (value === "" ? "" : ` (${value})`);
const views = (value) => (value === undefined ? UNAVAILABLE : formatCount(value));

function table(rows) {
  const width = Math.max(0, ...rows.map(([figure]) => figure.length));
  return rows.map(([figure, label]) => `  ${figure.padStart(width)}  ${label}`);
}

/** A source, country or device section: rows, then what is missing from them. */
function listSection(title, section, label) {
  const known = section.complete && section.detailComplete;
  const lines = ["", `${title}${bracketed(caveat(section))}`, ...table(section.items.map((row) => [views(row.pageViews), label(row)]))];
  if (section.items.length === 0) return [...lines, known ? "  None in this period." : "  Unavailable."];
  if (section.truncated) lines.push(`  ${formatCount(section.items.length)} of ${formatCount(section.count)} shown.`);
  if (!section.detailComplete) {
    lines.push("  This list is incomplete: its stored detail does not cover every page view.");
  }
  return lines;
}

function dailyVisitorsLine(dailyVisitors) {
  if (dailyVisitors.averagePerDay === undefined) return "Daily visitors: unavailable";
  const partial = dailyVisitors.complete ? "" : `; ${caveat({ ...dailyVisitors, quality: "exact" })}`;
  return `Daily visitors: about ${formatOneDecimal(dailyVisitors.averagePerDay)} on an average day (an estimate${partial})`;
}

/** The pages. A row repeats the section's own caveat only when its figure differs from it. */
function topPagesSection(topPages) {
  const pagesCaveat = caveat(topPages);
  const row = (page) => {
    const own = caveat(page);
    // The API sends the path as the title of a page that has none.
    const name = page.title === "" || page.title === page.path ? page.path : `${page.title}  ${page.path}`;
    return [views(page.pageViews), `${name}${own === pagesCaveat ? "" : bracketed(own)}`];
  };
  const lines = ["", `Top pages${bracketed(pagesCaveat)}`, ...table(topPages.items.map(row))];
  if (topPages.items.length === 0) lines.push(topPages.complete && topPages.total === 0 ? "  None in this period." : "  Unavailable.");
  if (topPages.morePages) lines.push("  There are more pages.");
  return lines;
}

/** The report in plain language, which is the command's default output. */
export function formatAnalyticsReport({ report }) {
  const { period, pageViews, dailyVisitors, topPages, topSources, topCountries, devices } = report;
  const comparison = pageViews.comparison === undefined ? "" : `, ${pageViews.comparison.description}`;
  const lines = [
    `Visit report for ${period.from} to ${period.to} (${formatCount(period.days)} UTC ${period.days === 1 ? "day" : "days"})`,
    "",
    `Page views: ${views(pageViews.total)}${bracketed(caveat(pageViews))}${comparison}`,
  ];
  if (report.countingStartedOn !== undefined) {
    lines.push(`Counting started on ${dayWords(report.countingStartedOn, { year: "numeric" })}.`);
  }
  if (pageViews.availablePeriod !== undefined) {
    lines.push(`The site has figures only for ${pageViews.availablePeriod.from} to ${pageViews.availablePeriod.to}.`);
  }
  if (dailyVisitors !== undefined) lines.push(dailyVisitorsLine(dailyVisitors));
  lines.push(...topPagesSection(topPages));
  lines.push(...listSection("Top sources", topSources, (row) =>
    row.source === row.channel ? row.source : `${row.source}, ${row.channel}`));
  lines.push(...topSources.coverageNotes.map((note) => `  ${note}`));
  lines.push(...listSection("Top countries", topCountries, (row) => row.name));
  if (devices !== undefined) lines.push(...listSection("Devices", devices, (row) => row.name));
  if (report.notes.length > 0) lines.push("", ...report.notes);
  return `${lines.join("\n")}\n`;
}
