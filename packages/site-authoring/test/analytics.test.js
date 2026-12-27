import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { sourceRows } from "../src/analytics-report.js";
import { runCli } from "../src/cli.js";
import { LIMITS } from "../src/constants.js";
import { resolvePeriod } from "../src/verbs/analytics-summary.js";

const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";
const NOW = Date.parse("2026-12-25T09:00:00Z");
const GROUP = "ANALYTICS_REFERRER_GROUP_";

// ---------------------------------------------------------------------------
// The period
// ---------------------------------------------------------------------------

test("each date option names completed UTC days, both ends included", () => {
  const period = (options) => resolvePeriod(options, NOW);
  assert.deepEqual(period({}), { from: "2026-11-25", to: "2026-12-24", days: 30 });
  assert.deepEqual(period({ analyticsLast: "1" }), { from: "2026-12-24", to: "2026-12-24", days: 1 });
  assert.deepEqual(period({ analyticsMonth: "2026-11" }), { from: "2026-11-01", to: "2026-11-30", days: 30 });
  assert.deepEqual(period({ analyticsMonth: "2024-02" }), { from: "2024-02-01", to: "2024-02-29", days: 29 });
  assert.deepEqual(period({ analyticsFrom: "2026-12-10", analyticsTo: "2026-12-24" }), {
    from: "2026-12-10",
    to: "2026-12-24",
    days: 15,
  });
  assert.equal(period({ analyticsLast: "3660" }).days, 3660);
  // A month counts as over on the first day of the next one.
  assert.equal(resolvePeriod({ analyticsMonth: "2026-12" }, Date.parse("2027-01-01T00:00:00Z")).to, "2026-12-31");
});

test("a period that cannot be reported is refused with the option at fault", () => {
  const refused = [
    [{ analyticsLast: "7", analyticsMonth: "2026-11" }, "period", /only one of/u],
    [{ analyticsLast: "7", analyticsTo: "2026-12-01" }, "period", /only one of/u],
    [{ analyticsLast: "0" }, "last", /1 to 3660/u],
    [{ analyticsLast: "ten" }, "last", /1 to 3660/u],
    [{ analyticsLast: "3661" }, "period", /at most 3660/u],
    [{ analyticsMonth: "2026-13" }, "month", /YYYY-MM/u],
    [{ analyticsMonth: "2026-12" }, "month", /not over yet/u],
    [{ analyticsFrom: "2026-12-01" }, "to", /used together/u],
    [{ analyticsTo: "2026-12-01" }, "from", /used together/u],
    [{ analyticsFrom: "2026-02-30", analyticsTo: "2026-03-01" }, "from", /YYYY-MM-DD/u],
    [{ analyticsFrom: "2026-12-10", analyticsTo: "2026-12-01" }, "from", /after --to/u],
    [{ analyticsFrom: "2026-12-10", analyticsTo: "2026-12-25" }, "to", /before today/u],
    [{ analyticsFrom: "2010-01-01", analyticsTo: "2026-12-01" }, "period", /at most 3660/u],
  ];
  for (const [options, field, message] of refused) {
    assert.throws(
      () => resolvePeriod(options, NOW),
      (error) => error.code === "analytics.period_invalid" && error.field === field && error.exitCode === 2 && message.test(error.message),
      JSON.stringify(options),
    );
  }
});

// ---------------------------------------------------------------------------
// The report, through the real transport
// ---------------------------------------------------------------------------

function metric({ total, average, quality = "EXACT", observed = 30, requested = 30, complete = true, ...coverage } = {}) {
  return {
    ...(total === undefined ? {} : { total: String(total) }),
    ...(average === undefined ? {} : { averageDaily: average }),
    observedDayCount: observed,
    quality: `ANALYTICS_METRIC_QUALITY_${quality}`,
    coverage: { requestedDayCount: requested, complete, rangeRestricted: false, ...coverage },
  };
}

const evidence = (total, valuesComplete = true) => ({ compatiblePageViews: metric({ total }), valuesComplete });
const source = (key, displayName, viewCount, more = {}) => ({ key, displayName, viewCount: String(viewCount), ...more });

const OCTOBER = { priorRange: { start: "2026-10-01T00:00:00Z", end: "2026-10-31T00:00:00Z" } };

function advancedSite() {
  return {
    traffic: {
      retention: { advancedEnabled: true, dailyRetentionDays: 400 },
      pageViews: metric({ total: 1234 }),
      dailyVisitors: metric({ average: 21.44, quality: "ESTIMATED" }),
      pageViewComparison: { state: "ANALYTICS_COMPARISON_STATE_AVAILABLE", percentChange: 12.34, direction: "ANALYTICS_TREND_DIRECTION_UP", ...OCTOBER, priorTotal: "1098" },
      // Deprecated: the report must never use them.
      trend: "ANALYTICS_TREND_DIRECTION_DOWN",
      totalUniqueVisitors: "987654",
    },
    "top-content": {
      pageViews: metric({ total: 1234 }),
      entries: [
        { pagePath: "/soup", title: "Winter soup", pageViews: metric({ total: 400 }) },
        { pagePath: "/", title: "/", pageViews: metric({ total: 90, quality: "ESTIMATED" }) },
      ],
    },
    referrers: {
      pageViews: metric({ total: 1234 }),
      dimensionEvidence: evidence(1234),
      attributionCoverage: { preAttributionDirectPageViews: "0", unreportedTagPageViews: "0", referrerUnresolvedPageViews: "0" },
      groups: [
        { group: `${GROUP}SEARCH`, viewCount: "300", topDomains: [source("google", "Google", 300)] },
        { group: `${GROUP}DIRECT`, viewCount: "800", topDomains: [] },
        { group: `${GROUP}AI_TOOLS`, viewCount: "104", topDomains: [source("chatgpt", "ChatGPT", 104)] },
        {
          group: `${GROUP}OTHER`,
          viewCount: "30",
          topDomains: [source("", "Other sources", 30, { members: [source("a.example", "a.example", 20)], otherMemberCount: 12 })],
        },
      ],
    },
    geographic: { dimensionEvidence: evidence(1234), countries: [source("US", "United States", 1200), source("CA", "Canada", 34)] },
    devices: { dimensionEvidence: evidence(1234), devices: [source("mobile", "Mobile", 1000)] },
  };
}

function rootSite() {
  const { devices: _devices, ...site } = advancedSite();
  site.traffic = { retention: { advancedEnabled: false, dailyRetentionDays: 30 }, pageViews: metric({ total: 1234 }) };
  return site;
}

const apiRefusal = (code) => ({ httpStatus: 400, body: { code, message: "internal words", details: [] } });

/** Runs the real command against recorded responses. An entry with `httpStatus` is a refusal. */
async function summary(t, site, args = []) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "taproot-site-analytics-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const settings = path.join(root, "config-home", "taproot-site");
  await mkdir(settings, { recursive: true });
  await writeFile(path.join(settings, "settings.json"), JSON.stringify({ schemaVersion: 1, apiBaseUrl: "https://app.taproot.test/api" }));
  await writeFile(path.join(root, "taproot-site.json"), JSON.stringify({ configVersion: 1, siteId: SITE_ID, workspaceDir: "site" }));
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url);
    assert.equal(init.method ?? "GET", "GET");
    const report = target.pathname.replace(`/api/v1/analytics/sites/${SITE_ID}/`, "");
    calls.push({ report, parameters: Object.fromEntries(target.searchParams) });
    const answer = typeof site[report] === "function" ? site[report](target.searchParams) : site[report];
    assert.ok(answer, `unexpected call to ${target.pathname}`);
    const { httpStatus = 200, body = answer } = answer;
    return new Response(JSON.stringify(body), { status: httpStatus, headers: { "content-type": "application/json" } });
  };
  let stdout = "";
  let stderr = "";
  const exit = await runCli({
    arguments_: ["analytics", "summary", ...args],
    cwd: root,
    environment: { TAPROOT_SITE_KEY: "tr_live_site_key_for_analytics_tests", HOME: root, XDG_CONFIG_HOME: path.join(root, "config-home") },
    fetch: fetchImpl,
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  });
  return { exit, stdout, stderr, calls };
}

async function report(t, site, args = []) {
  const run = await summary(t, site, [...args, "--json"]);
  assert.equal(run.exit, 0, run.stderr);
  return { ...run, report: JSON.parse(run.stdout).report };
}

const PERIOD = ["--from", "2026-11-01", "--to", "2026-11-30"];

test("a site with advanced analytics gets the whole report in plain language", async (t) => {
  const { exit, stdout, stderr, calls } = await summary(t, advancedSite(), PERIOD);

  assert.equal(exit, 0, stderr);
  assert.equal(
    stdout,
    `Visit report for 2026-11-01 to 2026-11-30 (30 UTC days)

Page views: 1,234, +12.3% from October 1 to 31, 2026 (1,098 page views)
Daily visitors: about 21.4 on an average day (an estimate)

Top pages
  400  Winter soup  /soup
   90  / (estimated)

Top sources
  800  Direct/unknown
  300  Google, Search
  104  ChatGPT, AI tools
   30  Other sources (13), Other

Top countries
  1,200  United States
     34  Canada

Devices
  1,000  Mobile
`,
  );
  // The license is read before a comparison is asked for, and ten pages are printed of the eleven asked for.
  assert.deepEqual(calls.map(({ report: name }) => name), ["traffic", "traffic", "top-content", "referrers", "geographic", "devices"]);
  assert.deepEqual(calls[0].parameters, { rangeStart: "2026-11-01T00:00:00Z", rangeEnd: "2026-11-30T00:00:00Z" });
  assert.equal(calls[1].parameters.includePriorPeriod, "true");
  assert.equal(calls[2].parameters.limit, "11");
});

test("a Root site gets the rest and is told what needs advanced analytics", async (t) => {
  const { report: result, calls } = await report(t, rootSite());
  assert.deepEqual(calls.map(({ report: name }) => name), ["traffic", "top-content", "referrers", "geographic"]);
  assert.ok(calls.every(({ parameters }) => parameters.includePriorPeriod === undefined));
  assert.equal(result.period.days, 30);
  assert.equal(result.devices, undefined);
  assert.equal(result.dailyVisitors, undefined);
  assert.equal(result.pageViews.comparison, undefined);

  const { stdout } = await summary(t, rootSite());
  assert.match(stdout, /Devices, daily visitors and the comparison with the period before need advanced analytics\./u);
  assert.doesNotMatch(stdout, /Daily visitors:|from the period before/u);
});

test("the two refusals the dates cannot explain are worded, as text and as JSON", async (t) => {
  // The API refuses a period that starts before the days the license keeps.
  const keeping = (days) => {
    const site = rootSite();
    const { traffic } = site;
    const firstDay = Math.floor(Date.now() / 86_400_000) - days;
    site.traffic = (parameters) => Date.parse(parameters.get("rangeStart")) / 86_400_000 < firstDay ? apiRefusal(3) : traffic;
    return site;
  };
  const keeps14 = keeping(14);
  assert.equal((await summary(t, keeps14, ["--last", "14"])).exit, 0);
  assert.equal((await summary(t, keeping(30))).exit, 0);

  for (const [site, args, code, words] of [
    [keeps14, [], "analytics.period_not_kept", /no longer keeps the first days of that period/u],
    [keeping(30), ["--month", "2026-01"], "analytics.period_not_kept", /no longer keeps/u],
    [{ traffic: apiRefusal(9) }, [], "analytics.not_in_license", /license does not include analytics/u],
  ]) {
    for (const mode of [[], ["--json"]]) {
      const { exit, stdout, stderr, calls } = await summary(t, site, [...args, ...mode]);
      const { error } = JSON.parse(stdout);
      assert.equal(exit, 1);
      assert.equal(error.code, code);
      assert.match(error.reason, words);
      assert.match(stderr, words);
      assert.doesNotMatch(stdout + stderr, /internal words/u);
      assert.equal(calls.length, 1);
    }
  }
});

test("a wrong date is refused before any call, and a missing value never swallows the next option", async (t) => {
  for (const args of [["--month", "2026-13"], ["--last", "7", "--month", "2026-11"], ["--last", "--json"], ["--last", "7", "--last", "8"]]) {
    const { exit, calls } = await summary(t, {}, args);
    assert.equal(exit, 2, args.join(" "));
    assert.deepEqual(calls, []);
  }
});

test("a figure says when it is estimated, partial or unavailable, and an absent figure is never zero", async (t) => {
  const site = advancedSite();
  site.traffic.pageViews = metric({
    total: 700, quality: "ESTIMATED", observed: 28, complete: false, rangeRestricted: true,
    effectiveRange: { start: "2026-11-03T00:00:00Z", end: "2026-11-30T00:00:00Z" },
  });
  site.traffic.dailyVisitors = metric({ average: 5, quality: "ESTIMATED", observed: 28, complete: false });
  site["top-content"] = {
    pageViews: metric({ total: 700, observed: 28, complete: false }),
    entries: [{ pagePath: "/soup", title: "Soup", viewCount: "0", pageViews: metric({ quality: "UNAVAILABLE", complete: false }) }],
  };
  const { stdout } = await summary(t, site, PERIOD);
  assert.match(stdout, /Page views: 700 \(estimated; 28 of 30 days measured\)/u);
  assert.match(stdout, /figures only for 2026-11-03 to 2026-11-30\./u);
  assert.match(stdout, /about 5 on an average day \(an estimate; 28 of 30 days measured\)/u);
  assert.match(stdout, /Top pages \(28 of 30 days measured\)\n {2}unavailable {2}Soup {2}\/soup\n/u);

  site.traffic.pageViews = metric({ total: 0, quality: "UNAVAILABLE", observed: 0, complete: false });
  site.traffic.dailyVisitors = metric({ quality: "UNAVAILABLE", observed: 0, complete: false });
  const missing = await report(t, site, PERIOD);
  assert.equal(Object.hasOwn(missing.report.pageViews, "total"), false);
  assert.equal(Object.hasOwn(missing.report.dailyVisitors, "averagePerDay"), false);
  assert.match((await summary(t, site, PERIOD)).stdout, /Page views: unavailable.*\nDaily visitors: unavailable\n/u);
});

test("a period that starts before the current count says when counting started", async (t) => {
  const site = advancedSite();
  site.traffic.retention.countedSince = "2026-11-03";
  site.traffic.pageViews = metric({ total: 7, observed: 28, complete: false });
  assert.match((await summary(t, site, PERIOD)).stdout, /28 of 30 days measured.*\nCounting started on November 3, 2026\.\n/u);
  assert.equal((await report(t, site, PERIOD)).report.countingStartedOn, "2026-11-03");

  site.traffic.retention.countedSince = "2026-11-01";
  assert.doesNotMatch((await summary(t, site, PERIOD)).stdout, /Counting started/u);
  assert.equal("countingStartedOn" in (await report(t, site, PERIOD)).report, false);
});

test("a site with no visits says none, and does not say unavailable", async (t) => {
  const site = advancedSite();
  site.traffic.pageViews = metric({ total: 0 });
  site.traffic.pageViewComparison = { state: "ANALYTICS_COMPARISON_STATE_NO_CHANGE", ...OCTOBER, priorTotal: "0" };
  site.traffic.dailyVisitors = metric({ average: 0 });
  site["top-content"] = { pageViews: metric({ total: 0 }), entries: [] };
  site.referrers = { dimensionEvidence: evidence(0), groups: [{ group: `${GROUP}DIRECT`, viewCount: "0", topDomains: [] }] };
  site.geographic = { dimensionEvidence: evidence(0), countries: [] };
  site.devices = { dimensionEvidence: evidence(0), devices: [] };
  const { stdout } = await summary(t, site, PERIOD);
  assert.match(stdout, /Page views: 0, no change from October 1 to 31, 2026 \(0 page views\)\n/u);
  assert.equal(stdout.match(/None in this period\./gu).length, 4);
  assert.doesNotMatch(stdout, /navailable|incomplete/u);

  // An empty page list proves nothing when its own figures are unavailable.
  site["top-content"] = { pageViews: metric({ quality: "UNAVAILABLE", complete: false }), entries: [] };
  assert.match((await summary(t, site, PERIOD)).stdout, /Top pages\n {2}Unavailable\./u);
});

test("a comparison without a percentage prints none", async (t) => {
  const site = advancedSite();
  for (const [state, words] of [
    ["UNAVAILABLE", /a comparison with October 1 to 31, 2026 is unavailable/u],
    ["INCOMPATIBLE", /no comparison, because October 1 to 31, 2026 was measured differently/u],
    ["NEW_NO_BASELINE", /no percentage, because October 1 to 31, 2026 had 0 page views/u],
  ]) {
    site.traffic.pageViewComparison = { state: `ANALYTICS_COMPARISON_STATE_${state}`, percentChange: 55, ...OCTOBER };
    const { stdout } = await summary(t, site, PERIOD);
    assert.match(stdout, words);
    assert.doesNotMatch(stdout, /%/u);
  }
});

test("the JSON gives the compared dates, and their page views only when the API measured them", async (t) => {
  const site = advancedSite();
  const comparison = async (value) => {
    site.traffic.pageViewComparison = value;
    return (await report(t, site, PERIOD)).report.pageViews.comparison;
  };
  const period = { from: "2026-10-01", to: "2026-10-31" };
  assert.deepEqual(await comparison({ state: "ANALYTICS_COMPARISON_STATE_NEW_NO_BASELINE", ...OCTOBER, priorTotal: "0" }), {
    state: "no_earlier_views",
    period,
    pageViews: 0,
    description: "no percentage, because October 1 to 31, 2026 had 0 page views",
  });
  assert.deepEqual(await comparison({ state: "ANALYTICS_COMPARISON_STATE_UNAVAILABLE", ...OCTOBER }), {
    state: "unavailable",
    period,
    description: "a comparison with October 1 to 31, 2026 is unavailable",
  });
});

test("--month asks for the same report as the first and last day of that month", async (t) => {
  const month = await summary(t, advancedSite(), ["--month", "2026-11"]);
  const dates = await summary(t, advancedSite(), PERIOD);
  assert.equal(month.stdout, dates.stdout);
  assert.deepEqual(month.calls, dates.calls);
});

test("an unavailable list prints one line", async (t) => {
  const site = advancedSite();
  site.geographic = { dimensionEvidence: evidence(1234, false), countries: [] };
  const { stdout } = await summary(t, site, PERIOD);
  assert.match(stdout, /Top countries\n {2}Unavailable\.\n\nDevices/u);
});

test("a partly measured period with complete detail says only how many days were measured", async (t) => {
  const site = advancedSite();
  site.geographic.dimensionEvidence = {
    valuesComplete: true,
    compatiblePageViews: metric({ total: 1234, observed: 28, complete: false }),
  };
  const { stdout } = await summary(t, site, PERIOD);
  assert.match(stdout, /Top countries \(28 of 30 days measured\)\n/u);
  assert.doesNotMatch(stdout, /This list is incomplete/u);
  const { report: result } = await report(t, site, PERIOD);
  assert.equal(result.topCountries.complete, false);
  assert.equal(result.topCountries.detailComplete, true);
});

test("a source list larger than an ordinary response is still read", async (t) => {
  const site = advancedSite();
  const hosts = Array.from({ length: 6000 }, (_, index) => `${"a".repeat(180)}-${index}.example`);
  site.referrers.groups = [{ group: `${GROUP}SOCIAL`, viewCount: "6000", topDomains: hosts.map((host) => source(host, host, 1)) }];
  assert.ok(JSON.stringify(site.referrers).length > 2 * 1024 * 1024);
  const { report: result } = await report(t, site, PERIOD);
  assert.equal(result.topSources.items.length, 10);
});

test("a two-year overview with its earlier period is still read", async (t) => {
  const site = advancedSite();
  const day = { date: "2026-11-01T00:00:00Z", pageViews: metric({ total: 1 }), dailyVisitors: metric({ average: 1, quality: "ESTIMATED" }) };
  site.traffic.buckets = Array.from({ length: 1460 }, () => ({ ...day, detail: "x".repeat(600) }));
  assert.ok(JSON.stringify(site.traffic).length > 1024 * 1024);
  const { report: result } = await report(t, site, PERIOD);
  assert.equal(result.pageViews.total, 1234);
});

test("the JSON keeps small averages and changes that the text rounds away", async (t) => {
  const site = advancedSite();
  site.traffic.dailyVisitors = metric({ average: 1 / 30, quality: "ESTIMATED" });
  site.traffic.pageViewComparison.percentChange = 0.04;
  const { report: result } = await report(t, site, PERIOD);
  assert.equal(result.dailyVisitors.averagePerDay, 1 / 30);
  assert.equal(result.pageViews.comparison.percentChange, 0.04);
  assert.equal(result.pageViews.comparison.description, "0% from October 1 to 31, 2026 (1,098 page views)");
});

test("a source list says it is incomplete beside a complete total, and carries each coverage note", async (t) => {
  const site = advancedSite();
  site.referrers.dimensionEvidence = evidence(1234, false);
  site.referrers.attributionCoverage = {
    preAttributionDirectPageViews: "9570",
    unreportedTagPageViews: "14",
    referrerUnresolvedPageViews: "1",
  };
  const { report: result } = await report(t, site, PERIOD);
  assert.equal(result.pageViews.complete, true);
  assert.equal(result.topSources.detailComplete, false);
  assert.equal(result.topCountries.detailComplete, true);
  assert.equal(result.topSources.coverageNotes.length, 3);

  const { stdout } = await summary(t, site, PERIOD);
  assert.equal(stdout.match(/This list is incomplete/gu).length, 1);
  assert.match(stdout, /9,570 Direct\/unknown page views/u);
  assert.match(stdout, /14 page views carried/u);
  assert.match(stdout, /1 page view could not be checked/u);
});

test("a channel this version does not know prints as the API sent it", () => {
  assert.deepEqual(sourceRows([{ group: `${GROUP}PODCAST`, topDomains: [source("p", "A podcast", 3)] }]), [
    { source: "A podcast", channel: `${GROUP}PODCAST`, pageViews: 3 },
  ]);
});

test("long lists are cut, say so, and stay inside the result limit", async (t) => {
  const site = advancedSite();
  const long = "\u00e9\"".repeat(2_000);
  const many = (make) => Array.from({ length: 60 }, (_, index) => make(index));
  site["top-content"].entries = many((index) => ({ pagePath: `/${index}`, title: long, pageViews: metric({ total: 60 - index }) })).slice(0, 11);
  site.referrers.groups = [{ group: `${GROUP}OTHER`, topDomains: many((index) => source(`${index}`, `${index} ${long}`, 60 - index)) }];
  site.geographic.countries = many((index) => source(`${index}`, `${index} ${long}`, 60 - index));
  site.devices.devices = many((index) => source(`${index}`, `${index} ${long}`, 60 - index));
  const { stdout, report: result } = await report(t, site, PERIOD);
  assert.ok(Buffer.byteLength(stdout) < LIMITS.githubOutputBytes);
  assert.equal(result.topPages.morePages, true);
  for (const section of [result.topSources, result.topCountries, result.devices]) {
    assert.equal(section.truncated, true);
    assert.equal(section.count, 60);
    assert.ok(section.items.length > 0);
  }

  site["top-content"].entries = many((index) => ({ pagePath: `/${index}`, title: "Short", pageViews: metric({ total: 60 - index }) })).slice(0, 11);
  site.geographic.countries = many((index) => source(`${index}`, `Country ${index}`, 60 - index));
  const { stdout: words } = await summary(t, site, PERIOD);
  assert.equal(words.match(/ Short {2}\//gu).length, 10);
  assert.match(words, /There are more pages\./u);
  assert.match(words, /10 of 60 shown\./u);
});

test("a title cannot repaint the reader's terminal", async (t) => {
  const site = advancedSite();
  site["top-content"].entries[0].title = "Soup\u001b[2J\u202e";
  assert.doesNotMatch((await summary(t, site, PERIOD)).stdout, /[\u001b\u202e]/u);
});
