import {
  readCountries,
  readDevices,
  readSources,
  readTopPages,
  readTrafficOverview,
  TOP_PAGES_SHOWN,
} from "../analytics-api.js";
import { buildAnalyticsReport } from "../analytics-report.js";
import { withRefusalGuidance } from "../api.js";
import { VERB_ANALYTICS_SUMMARY } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { isCalendarDate } from "../marketing-contract.js";
import { boundedByBytes, boundedList, openSession, successResult } from "../session.js";

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 30;
// The API's own limit for one report.
const MAXIMUM_DAYS = 3660;
const ROWS_SHOWN = 10;

function invalid(message, field) {
  // The JSON result carries a reason and not the message.
  return new SiteAuthoringError("analytics.period_invalid", message, { reason: message, field, exitCode: 2 });
}

const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MILLISECONDS);
const dayText = (number) => new Date(number * DAY_MILLISECONDS).toISOString().slice(0, 10);

function monthDays(value, yesterday) {
  if (!isCalendarDate(`${value}-01`)) throw invalid("--month is a month written YYYY-MM, such as 2026-11.", "month");
  const [year, month] = value.split("-").map(Number);
  const last = Math.floor(Date.UTC(year, month, 1) / DAY_MILLISECONDS) - 1;
  if (last > yesterday) throw invalid(`${value} is not over yet in UTC. Use --from and --to for part of a month.`, "month");
  return [dayNumber(`${value}-01`), last];
}

function rangeDays(from, to) {
  for (const [field, value] of [["from", from], ["to", to]]) {
    if (value === undefined) throw invalid("--from and --to are used together.", field);
    if (!isCalendarDate(value)) throw invalid(`--${field} is a day written YYYY-MM-DD.`, field);
  }
  return [dayNumber(from), dayNumber(to)];
}

function lastDays(value, yesterday) {
  if (!/^[1-9]\d{0,3}$/u.test(value)) throw invalid(`--last is a number of days from 1 to ${MAXIMUM_DAYS}.`, "last");
  return [yesterday - Number(value) + 1, yesterday];
}

/** The first and last day number the options name, before the rules every period shares. */
function requestedDays({ analyticsLast, analyticsMonth, analyticsFrom, analyticsTo }, yesterday) {
  const range = analyticsFrom ?? analyticsTo;
  if ([analyticsLast, analyticsMonth, range].filter((value) => value !== undefined).length > 1) {
    throw invalid("Use only one of --last, --month, or --from with --to.", "period");
  }
  if (analyticsMonth !== undefined) return monthDays(analyticsMonth, yesterday);
  if (range !== undefined) return rangeDays(analyticsFrom, analyticsTo);
  return lastDays(analyticsLast ?? String(DEFAULT_DAYS), yesterday);
}

/** The period to report, refused here so a wrong date never opens a session. Only completed UTC days count. */
export function resolvePeriod(options, now) {
  const yesterday = Math.floor(now / DAY_MILLISECONDS) - 1;
  const [first, last] = requestedDays(options, yesterday);
  if (first > last) throw invalid("--from is after --to.", "from");
  if (last > yesterday) throw invalid("--to must be before today in UTC, because a report covers completed days.", "to");
  const days = last - first + 1;
  if (days > MAXIMUM_DAYS) throw invalid(`A report covers at most ${MAXIMUM_DAYS} days.`, "period");
  return { from: dayText(first), to: dayText(last), days };
}

/** Cuts a list by count and then by size, because titles and names vary in length. */
function bound(rows, maximumBytes, maximumRows = ROWS_SHOWN) {
  const byCount = boundedList(rows, maximumRows);
  const bySize = boundedByBytes(byCount.items, maximumBytes);
  return { ...byCount, ...bySize };
}

/**
 * `analytics summary` — the figures of the site's Analytics page for one period, read only.
 *
 * The traffic overview goes first because it says what the license includes. It asks for no comparison, because a
 * site without advanced analytics refuses one in the same way as a period it no longer keeps.
 */
export async function analyticsSummary(invocation) {
  const period = resolvePeriod(invocation, (invocation.now ?? Date.now)());
  const { client, siteId, onProgress } = await openSession(invocation);
  const report = await withRefusalGuidance(onProgress, VERB_ANALYTICS_SUMMARY, async () => {
    let overview = await readTrafficOverview(client, siteId, period);
    const advanced = overview.retention?.advancedEnabled === true;
    if (advanced) overview = await readTrafficOverview(client, siteId, period, { includePriorPeriod: true });
    return buildAnalyticsReport({
      period,
      overview,
      pages: await readTopPages(client, siteId, period),
      sources: await readSources(client, siteId, period),
      countries: await readCountries(client, siteId, period),
      devices: advanced ? await readDevices(client, siteId, period) : undefined,
      bound,
      pagesShown: TOP_PAGES_SHOWN,
    });
  });
  return successResult(VERB_ANALYTICS_SUMMARY, siteId, { report });
}
