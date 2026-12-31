import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import test from "node:test";
import { runCli } from "../src/cli.js";
import { getWorkflowReference } from "../src/reference/index.js";
import { SCHEDULE_HOLD_REASONS, SCHEDULE_REFUSALS } from "../src/page-schedules.js";
import {
  reportCanceledSchedules, reportSchedulesToCancel, scheduledPageProblems, unscheduledItem,
} from "../src/page-schedules-api.js";
import { approve } from "../src/verbs/approve.js";
import { deploy } from "../src/verbs/deploy.js";
import { deploymentsShow } from "../src/verbs/deployments-show.js";
import { pagesMetaSet } from "../src/verbs/pages-meta-set.js";
import { pagesPush, plannedPageWriteIdentity } from "../src/verbs/pages-push.js";
import { apply, plan } from "../src/verbs/plan.js";
import { previewPage } from "../src/verbs/preview-page.js";
import { pull } from "../src/verbs/pull.js";
import { pulledPublishAt } from "../src/publish-at.js";
import { scheduleCancel, scheduleDefaults, scheduleList, scheduleSet } from "../src/verbs/schedule.js";
import { status } from "../src/verbs/status.js";
import {
  ABOUT_PAGE_ID,
  api,
  contentsRoute,
  DEFAULT_PUBLISH_TIME,
  DEPLOYMENT_ID,
  DEPLOYMENTS,
  DEPLOY_REVIEW,
  deployRoutes,
  displayAuthorSite,
  fixture,
  invoke,
  jsonResponse,
  manifestFixture,
  PAGE_SCHEDULE,
  PAGE_BY_ID,
  PAGE_SCHEDULES,
  pageSummary,
  paragraphDocument,
  PAGES_LIST,
  PUBLISH_DRAFTS,
  pushRoutes,
  readWorkspaceJson,
  REAL_CONTENT,
  SETTING,
  STORY_PAGE_ID,
  trackedAboutEntry,
  trackedRoutes,
  violation,
  workspacePath,
  writeWorkspaceJson,
} from "../test-support/verbs-harness.js";

const scheduleRow = (overrides = {}, summary = {}) => ({
  pageId: ABOUT_PAGE_ID,
  title: "About",
  path: "about",
  summary: {
    state: "PAGE_SCHEDULE_STATE_SCHEDULED",
    localTime: "2027-01-05T08:00",
    timeZone: "America/Los_Angeles",
    publishAt: "2027-01-05T16:00:00Z",
    ...summary,
  },
  scheduledByName: "Ada",
  scheduledAt: "2026-12-23T10:00:00Z",
  ...overrides,
});

const listRoute = (schedules = [], extra = {}) => ({
  method: "GET",
  pattern: PAGE_SCHEDULES,
  reply: { schedules, timeZone: "America/Los_Angeles", defaultPublishTime: "08:00", ...extra },
});

const pagesRoute = (...pages) => ({ method: "GET", pattern: PAGES_LIST, reply: { pages, nextPageToken: "" } });

const about = (overrides = {}) => pageSummary({ status: "PAGE_STATUS_APPROVED", ...overrides });
const story = (overrides = {}) => about({ pageId: STORY_PAGE_ID, path: "news/story", title: "Story", ...overrides });

const LINK_WARNING = {
  code: "LINK_NOT_LIVE",
  message: "/news/story is not live by then.",
  targetPath: "/news/story",
  targetPageId: STORY_PAGE_ID,
};

/** Answers a schedule request; `refused` maps a page id to a violation code and sentence. */
const scheduleRoute = ({ refused = {}, warnings = {} } = {}) => ({
  method: "POST",
  pattern: PAGE_SCHEDULE,
  reply: (call) => {
    const { pageId } = call.body;
    if (refused[pageId]) return jsonResponse(violation(...refused[pageId]), 400);
    return {
      schedule: scheduleRow({ pageId, path: pageId === ABOUT_PAGE_ID ? "about" : "news/story" }),
      versionToken: `token-${pageId.slice(0, 2)}`,
      warnings: warnings[pageId] ?? [],
    };
  },
});

const MANIFEST = {
  ".taproot-site-manifest.json": manifestFixture([
    { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
    { pageId: STORY_PAGE_ID, path: "news/story", title: "Story", file: "pages/news/story.md" },
  ]),
};

async function run(context, verb, routes, extra = {}, files = MANIFEST) {
  const workspace = await fixture(context, files);
  const wire = api(routes);
  const { invocation, progress } = invoke(workspace, wire, { verb, ...extra });
  return { workspace, wire, invocation, progress };
}

test("schedule set reads each version's token first, then schedules that version", async (context) => {
  const { wire, invocation } = await run(context, "schedule set", [listRoute(), pagesRoute(about()), scheduleRoute()], {
    schedulePages: ["/about"],
    publishAt: "2027-01-05",
  });
  const result = await scheduleSet(invocation);
  const [look, write] = wire.matching("POST", PAGE_SCHEDULE).map((call) => call.body);
  assert.deepEqual([look.dryRun, look.versionToken, write.dryRun, write.versionToken], [true, undefined, undefined, "token-22"]);
  assert.equal(write.version, "PAGE_SCHEDULE_VERSION_APPROVED");
  assert.equal(write.publishAt, "2027-01-05");
  const [item] = result.pages.items;
  assert.equal(item.ok, true);
  assert.equal(item.versionToken, "token-22");
  assert.deepEqual(
    { ...item.schedule },
    {
      pageId: ABOUT_PAGE_ID, path: "about", title: "About", state: "scheduled", localTime: "2027-01-05T08:00",
      timeZone: "America/Los_Angeles", publishAtUtc: "2027-01-05T16:00:00Z", scheduledBy: "Ada", scheduledByUserId: "",
      scheduledAt: "2026-12-23T10:00:00Z", attempts: 0, hasNewerDraft: false,
    },
  );
});

test("a dry run writes nothing and reports warnings; a given version token is the one sent", async (context) => {
  const routes = [listRoute(), pagesRoute(about()), scheduleRoute({ warnings: { [ABOUT_PAGE_ID]: [LINK_WARNING] } })];
  const dry = await run(context, "schedule set", routes, { schedulePages: ["about"], publishAt: "2027-01-05", dryRun: true });
  const result = await scheduleSet(dry.invocation);
  assert.equal(dry.wire.matching("POST", PAGE_SCHEDULE).length, 1);
  assert.equal(result.dryRun, true);
  assert.equal(result.pages.items[0].warnings[0].code, "LINK_NOT_LIVE");
  assert.ok(dry.progress.some((line) => line.includes("warning [LINK_NOT_LIVE]")));

  const seen = await run(context, "schedule set", routes, {
    schedulePages: ["about"], publishAt: "2027-01-05", expectedVersion: "looked-at",
  });
  await scheduleSet(seen.invocation);
  assert.deepEqual(seen.wire.matching("POST", PAGE_SCHEDULE).map((call) => call.body.versionToken), ["looked-at"]);
});

test("one refused page does not stop the rest, and each refusal keeps its code, sentence and next step", async (context) => {
  const sentence = "That time has passed. Choose a later one.";
  const { invocation } = await run(context, "schedule set", [
    listRoute(),
    pagesRoute(about(), story()),
    scheduleRoute({ refused: { [ABOUT_PAGE_ID]: ["PAGE_SCHEDULE_TIME_PAST", sentence] } }),
  ], { schedulePages: ["about", "news/story", "missing"], publishAt: "2027-01-05" });
  const result = await scheduleSet(invocation);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "schedule.pages_refused");
  assert.equal(result.pages.refused, 2);
  const byPath = Object.fromEntries(result.pages.items.map((item) => [item.path, item]));
  assert.equal(byPath.about.code, "PAGE_SCHEDULE_TIME_PAST");
  assert.equal(byPath.about.message, sentence);
  assert.match(byPath.about.nextStep, /Choose a later time/u);
  assert.equal(byPath["news/story"].ok, true);
  assert.equal(byPath.missing.code, "schedule.page_not_found");
});

test("a link to another page of the same command is not reported", async (context) => {
  const routes = [listRoute(), pagesRoute(about(), story()), scheduleRoute({ warnings: { [ABOUT_PAGE_ID]: [LINK_WARNING] } })];
  const { invocation } = await run(context, "schedule set", routes, {
    schedulePages: ["about", "news/story"], publishAt: "2027-01-05",
  });
  const result = await scheduleSet(invocation);
  assert.deepEqual(result.pages.items.map((item) => item.warnings.length), [0, 0]);
});

test("a link to the address a scheduled page's draft moved to is still reported", async (context) => {
  const moved = { ...LINK_WARNING, targetPath: "/news/moved" };
  const { invocation } = await run(context, "schedule set", [
    listRoute(), pagesRoute(about(), story({ path: "news/moved" })), scheduleRoute({ warnings: { [ABOUT_PAGE_ID]: [moved] } }),
  ], { schedulePages: ["about", STORY_PAGE_ID], publishAt: "2027-01-05" });
  const result = await scheduleSet(invocation);
  assert.deepEqual(result.pages.items.map((item) => item.warnings.length), [1, 0]);
});

test("schedule list reports state, zone and hold reason with its next step", async (context) => {
  const held = scheduleRow({ pageId: STORY_PAGE_ID, path: "news/story", attemptCount: 3 }, {
    state: "PAGE_SCHEDULE_STATE_HELD", holdReason: "ATTEMPTS_EXHAUSTED", holdMessage: "Three tries failed.",
  });
  const { invocation, progress } = await run(context, "schedule list", [listRoute([held], { timeZone: "UTC" })]);
  const result = await scheduleList(invocation);
  assert.equal(result.defaultPublishTime, "08:00");
  assert.match(result.timeZoneNotice, /schedule defaults --time-zone/u);
  assert.equal(result.schedules.items[0].state, "held");
  assert.equal(result.schedules.items[0].holdReason, "ATTEMPTS_EXHAUSTED");
  assert.match(result.schedules.items[0].nextStep, /schedule set news\/story/u);
  assert.match(progress.join("\n"), /\[ATTEMPTS_EXHAUSTED\] Three tries failed\./u);
  // A held page keeps the zone it was scheduled in when the site's zone changes.
  assert.match(progress.join("\n"), /held, 2027-01-05 08:00 America\/Los_Angeles/u);
});

test("schedule list marks a held legal page read-only and sends the reader to the app", async (context) => {
  const held = scheduleRow({ path: "terms", readOnly: true }, {
    state: "PAGE_SCHEDULE_STATE_HELD", holdReason: "ATTEMPTS_EXHAUSTED", holdMessage: "Three tries failed.",
  });
  const { invocation } = await run(context, "schedule list", [listRoute([held, scheduleRow()])]);
  const { schedules } = await scheduleList(invocation);
  assert.deepEqual(schedules.items.map(({ readOnly, nextStep }) => ({ readOnly, nextStep })), [
    { readOnly: true, nextStep: "Schedule terms again in the app." }, { readOnly: undefined, nextStep: undefined },
  ]);
});

test("schedule set finds a page by its scheduled path after its draft moved", async (context) => {
  const { wire, invocation } = await run(context, "schedule set", [
    listRoute([scheduleRow({ path: "old-address" })]),
    pagesRoute(about()),
    scheduleRoute(),
  ], { schedulePages: ["old-address"], publishAt: "2027-01-05" });
  const result = await scheduleSet(invocation);
  assert.equal(result.pages.items[0].ok, true);
  assert.equal(wire.matching("POST", PAGE_SCHEDULE).at(-1).body.pageId, ABOUT_PAGE_ID);
});

test("schedule cancel finds a page by its scheduled path and passes a dry run through", async (context) => {
  const { wire, invocation } = await run(context, "schedule cancel", [
    listRoute([scheduleRow({ path: "old-address" })]),
    pagesRoute(about()),
    { method: "DELETE", pattern: PAGE_SCHEDULE, reply: { schedule: scheduleRow() } },
  ], { schedulePages: ["old-address"], dryRun: true });
  const result = await scheduleCancel(invocation);
  const [call] = wire.matching("DELETE", PAGE_SCHEDULE);
  assert.ok(call.pathname.endsWith(ABOUT_PAGE_ID));
  assert.equal(call.query.get("dryRun"), "true");
  assert.equal(result.pages.items[0].schedule.localTime, "2027-01-05T08:00");
  assert.match(result.note, /stays approved, so the next 'taproot-site deploy --staging' includes it/u);
});

test("schedule defaults reads, and a zone change says how many moved and are now held", async (context) => {
  const rows = [scheduleRow(), scheduleRow({ pageId: STORY_PAGE_ID, path: "news/story" })];
  const read = await run(context, "schedule defaults", [listRoute(rows)]);
  assert.equal((await scheduleDefaults(read.invocation)).scheduledPages, 2);

  let changed = false;
  const routes = [
    {
      method: "GET",
      pattern: PAGE_SCHEDULES,
      reply: () => changed
        ? {
          timeZone: "Europe/Paris",
          defaultPublishTime: "09:00",
          schedules: [
            scheduleRow({}, { timeZone: "Europe/Paris" }),
            scheduleRow({ pageId: STORY_PAGE_ID }, {
              state: "PAGE_SCHEDULE_STATE_HELD", holdReason: "TIME_PASSED_ON_ZONE_CHANGE", timeZone: "Europe/Paris",
            }),
          ],
        }
        : { timeZone: "America/Los_Angeles", defaultPublishTime: "08:00", schedules: rows },
    },
    { method: "POST", pattern: SETTING, reply: () => (changed = true, {}) },
    { method: "POST", pattern: DEFAULT_PUBLISH_TIME, reply: { defaultPublishTime: "09:00" } },
  ];
  const dry = await run(context, "schedule defaults", routes, { timeZone: "Europe/Paris", dryRun: true });
  const preview = await scheduleDefaults(dry.invocation);
  assert.equal(preview.scheduledPages, 2);
  assert.equal(dry.wire.matching("POST", SETTING).length, 0);

  const write = await run(context, "schedule defaults", routes, { timeZone: "Europe/Paris", defaultPublishTime: "09:00" });
  const result = await scheduleDefaults(write.invocation);
  assert.deepEqual(write.wire.matching("POST", SETTING)[0].body.value, "Europe/Paris");
  assert.equal(write.wire.matching("POST", SETTING)[0].body.setting, "timeZone");
  assert.equal(write.wire.matching("POST", DEFAULT_PUBLISH_TIME)[0].body.defaultPublishTime, "09:00");
  assert.deepEqual(result.schedules, { moved: 1, held: 1 });
  assert.match(result.nextStep, /after the next release/u);
});

test("approve --publish-at schedules a draft as a draft and an approved page as approved", async (context) => {
  // The gate runs under the capabilities `schedule set` declares, which --publish-at adds to approve's own.
  const { wire, invocation, workspace } = await run(context, "schedule set", [
    pagesRoute(about({ status: "PAGE_STATUS_DRAFT", hasDraft: true }), story()),
    scheduleRoute(),
  ], { pagePaths: ["about", "news/story"], publishAt: "2027-01-05T09:00" });
  const result = await approve(invocation);
  const writes = wire.matching("POST", PAGE_SCHEDULE).map((call) => call.body).filter((body) => !body.dryRun);
  assert.deepEqual(writes.map((body) => body.version), ["PAGE_SCHEDULE_VERSION_DRAFT", "PAGE_SCHEDULE_VERSION_APPROVED"]);
  assert.equal(result.pages.refused, 0);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].status, "PAGE_STATUS_APPROVED");
  assert.equal(manifest.pages[1].status, undefined);
});

test("plain approve skips a scheduled page and names saved times that are not scheduled", async (context) => {
  const tracked = manifestFixture([
    ...MANIFEST[".taproot-site-manifest.json"].pages,
    { pageId: "44444444-4444-4444-8444-444444444444", path: "later", title: "Later", file: "pages/later.md" },
  ]);
  const { wire, invocation } = await run(context, "approve", [
    pagesRoute(
      about({ hasDraft: true, schedule: scheduleRow().summary }),
      story({ hasDraft: true, requestedPublishAt: "2099-01-01" }),
      about({
        pageId: "44444444-4444-4444-8444-444444444444", path: "later", hasDraft: true,
        schedule: scheduleRow({}, { state: "PAGE_SCHEDULE_STATE_HELD" }).summary,
      }),
    ),
    listRoute(),
    { method: "POST", pattern: PUBLISH_DRAFTS, reply: (call) => ({ pages: call.body.pageIds.map((pageId) => story({ pageId })) }) },
  ], {}, { ".taproot-site-manifest.json": tracked });
  const result = await approve(invocation);
  assert.equal(result.skipped.items[1].nextStep, "taproot-site approve later --publish-at <date[Ttime]>");
  assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS)[0].body.pageIds, [STORY_PAGE_ID]);
  assert.equal(result.skipped.items[0].reason, "scheduled");
  assert.equal(result.skipped.items[0].nextStep, "taproot-site approve about --publish-at 2027-01-05T08:00");
  assert.equal(result.unscheduled.items[0].path, "news/story");
  assert.equal(result.unscheduled.items[0].nextStep, "taproot-site schedule set news/story --at 2099-01-01");
});

test("deploy --staging names the scheduled pages it leaves out and the unscheduled dated ones", async (context) => {
  const routes = [
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: {
        stagedPages: [{ pageId: ABOUT_PAGE_ID }],
        settingsChanges: [],
        scheduledPages: [{ pageId: STORY_PAGE_ID, path: "news/story", schedule: scheduleRow().summary }],
      },
    },
    pagesRoute(about({ requestedPublishAt: "2099-01-01T10:00", hasDraft: true })),
    listRoute(),
    ...deployRoutes(),
  ];
  const { invocation, progress } = await run(context, "deploy", routes, { deployTarget: "staging" });
  const result = await deploy(invocation);
  assert.equal(result.scheduledPages.items[0].localTime, "2027-01-05T08:00");
  assert.equal(result.unscheduled.items[0].nextStep, "taproot-site approve about --publish-at 2099-01-01T10:00");
  assert.ok(progress.some((line) => line.startsWith("Left out: news/story is scheduled for 2027-01-05 08:00")));
});

test("status lists scheduled pages and unscheduled dated pages", async (context) => {
  const routes = [
    pagesRoute(
      story({ requestedPublishAt: "2099-01-01" }),
      about({ requestedPublishAt: "2020-01-01" }),
      about({ pageId: DEPLOYMENT_ID, path: "live", status: "PAGE_STATUS_PUBLISHED", requestedPublishAt: "2099-01-01" }),
    ),
    listRoute(Array.from({ length: 100 }, () => scheduleRow())),
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      reply: { deployments: [{ id: DEPLOYMENT_ID, releaseReason: "scheduled", scheduledPages: [{ title: "About" }] }] },
    },
    ...deployRoutes(),
  ];
  const { invocation } = await run(context, "status", routes);
  const result = await status(invocation);
  // The pages of past releases are counted, not listed.
  assert.equal(result.deployments.items[0].scheduledPageCount, 1);
  assert.equal(result.deployments.items[0].scheduledPages, undefined);
  assert.equal(result.pageSchedules.schedules.total, 100);
  assert.equal(result.pageSchedules.schedules.itemsTruncated, true);
  assert.equal(result.pageSchedules.timeZone, "America/Los_Angeles");
  // Neither a saved time that has passed nor a live page with nothing waiting is named.
  assert.deepEqual(result.unscheduled.items.map((item) => item.path), ["news/story"]);
});

test("deployments show says a release was scheduled, by whom and when", async (context) => {
  const { invocation, progress } = await run(context, "deployments show", [contentsRoute, {
    method: "GET",
    pattern: DEPLOYMENTS,
    reply: {
      deployments: [{
        id: DEPLOYMENT_ID,
        releaseReason: "scheduled",
        scheduledPages: [{
          pageId: ABOUT_PAGE_ID, title: "About", localTime: "2027-01-05T08:00", timeZone: "UTC",
          scheduledByName: "Ada", scheduledAt: "2026-12-23T10:00:00Z",
        }],
      }],
    },
  }], { deploymentId: DEPLOYMENT_ID });
  const result = await deploymentsShow(invocation);
  assert.equal(result.release.releaseReason, "scheduled");
  assert.equal(result.release.scheduledPages.items[0].scheduledBy, "Ada");
  assert.equal(result.release.scheduledPages.total, 1);
  assert.match(progress.join("\n"), /set for 2027-01-05 08:00 \(UTC\) by Ada/u);
});

test("preview page --approved asks for the approved version", async (context) => {
  const { wire, invocation } = await run(context, "preview page", [
    { method: "POST", pattern: /\/authoring-previews\/pages\/[^/]+$/u, reply: () => jsonResponse(violation("PageId"), 400) },
  ], { pageSelectors: [ABOUT_PAGE_ID], useApprovedVersion: true });
  await assert.rejects(previewPage(invocation));
  assert.equal(wire.calls.find((call) => call.method === "POST").body.useApprovedVersion, true);
});

const PUSH_FILES = (frontMatter = "") => ({
  ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
  "pages/about.md": `---\ntitle: About us\npath: about\ndescription: Who we are\n${frontMatter}---\n\nHello.\n`,
});

async function push(context, files, live = about()) {
  const prepared = await run(context, "pages push", pushRoutes({ live: [live] }), { content: REAL_CONTENT }, files);
  const result = await pagesPush(prepared.invocation);
  return { ...prepared, result };
}

test("publishAt is sent once, not resent when unchanged, and a push names a different schedule", async (context) => {
  const first = await push(context, PUSH_FILES("publishAt: 2027-01-05\n"));
  const [sent] = first.wire.matching("PATCH", /\/pages\//u);
  assert.equal(sent.body.requestedPublishAt, "2027-01-05");
  const manifest = await readWorkspaceJson(first.workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].baseline.publishAt, "2027-01-05");

  const wire = api(pushRoutes({
    live: [about({ requestedPublishAt: "2027-02-01", schedule: scheduleRow({}, { localTime: "2027-02-01T08:00" }).summary })],
  }));
  const again = invoke(first.workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(again.invocation);
  assert.equal(result.pages.unchanged, 1);
  assert.equal(wire.matching("PATCH", /\/pages\//u).length, 0);
  assert.equal(result.scheduledForAnotherTime.items[0].scheduledFor, "2027-02-01T08:00");
  assert.equal(
    result.scheduledForAnotherTime.items[0].nextStep,
    "Nothing is needed to keep the schedule. Only to move it to the file's time, run "
      + "taproot-site schedule set about --at 2027-01-05.",
  );
  assert.equal(wire.matching("POST", PAGE_SCHEDULE).length, 0);
});

const scheduled = (localTime, state = "SCHEDULED") => about({
  schedule: scheduleRow({}, { localTime, state: `PAGE_SCHEDULE_STATE_${state}` }).summary,
});

async function pushEdit(context, live, { canceledPublishAt, dryRun = false, files = PUSH_FILES() } = {}) {
  const routes = pushRoutes({ live: [live] }).map((route) => route.method !== "PATCH" ? route : {
    ...route,
    reply: (call) => ({ ...about({ status: "PAGE_STATUS_DRAFT", hasDraft: true }), path: call.body.path, canceledPublishAt }),
  });
  const prepared = await run(context, "pages push", [listRoute(), ...routes], { content: REAL_CONTENT, dryRun }, files);
  return { ...prepared, result: await pagesPush(prepared.invocation) };
}

test("a push reports the schedule it canceled, with the command that schedules the new version", async (context) => {
  // The file's own time differs from the old schedule, which is gone, so nothing compares the two.
  const { result, progress } = await pushEdit(context, scheduled("2027-01-05T09:00"), {
    canceledPublishAt: "2027-01-05T09:00", files: PUSH_FILES("publishAt: 2027-02-01\n"),
  });
  const command = "taproot-site approve about --publish-at 2027-01-05T09:00";
  assert.deepEqual(result.canceledSchedules.items, [
    { pageId: ABOUT_PAGE_ID, path: "about", scheduledFor: "2027-01-05T09:00", nextStep: command },
  ]);
  assert.equal(result.nextStep, command);
  assert.equal(result.scheduledForAnotherTime, undefined);
  assert.ok(progress.includes(
    "about: an edit canceled its schedule for 2027-01-05 09:00, and that version is no longer approved. "
      + `Next: ${command}`,
  ));
});

test("a push with nothing left to send still names a page an earlier push took off its schedule", async (context) => {
  const first = await push(context, PUSH_FILES());
  const lost = about({ status: "PAGE_STATUS_DRAFT", hasDraft: true, canceledPublishAt: "2027-01-05T09:00" });
  const wire = api([listRoute(), ...pushRoutes({ live: [lost] })]);
  const again = invoke(first.workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(again.invocation);

  assert.equal(result.pages.unchanged, 1);
  assert.equal(result.nextStep, "taproot-site approve about --publish-at 2027-01-05T09:00");
});

test("canceled schedules are cut short in the result, and a path that looks like an id keeps its slash", async () => {
  const lost = Array.from({ length: 21 }, (_, index) =>
    about({ pageId: `page-${index}`, path: index === 0 ? STORY_PAGE_ID : `p${index}`, canceledPublishAt: "2027-01-05T09:00" }));
  const progress = [];
  const { canceledSchedules } = await reportCanceledSchedules(
    { request: async () => ({ timeZone: "UTC" }) }, "site", lost, { now: () => 0, onProgress: (line) => progress.push(line) });
  assert.equal(canceledSchedules.items[0].nextStep, `taproot-site approve /${STORY_PAGE_ID} --publish-at 2027-01-05T09:00`);
  assert.deepEqual([canceledSchedules.total, canceledSchedules.items.length, canceledSchedules.itemsTruncated], [21, 20, true]);
  assert.equal(progress.length, 21);
});

test("a bare approve of many long paths stays under the result limit", async (context) => {
  const lost = Array.from({ length: 120 }, (_, index) => about({
    pageId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, "0")}`, path: `${"long/".repeat(100)}${index}`,
    status: "PAGE_STATUS_DRAFT", hasDraft: true, canceledPublishAt: "2027-01-05T09:00",
  }));
  const { invocation } = await run(context, "approve", [pagesRoute(...lost), listRoute()], {}, {
    ".taproot-site-manifest.json": manifestFixture(lost.map(({ pageId, path }) => ({ pageId, path, file: `pages/${pageId}.md` }))),
  });
  const result = await approve(invocation);
  assert.equal(result.skipped.total, 120);
  assert.equal(result.skipped.itemsTruncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < 64 * 1024);
});

test("a dated page whose path looks like an id is named with its slash", () => {
  assert.match(unscheduledItem({ pageId: ABOUT_PAGE_ID, path: STORY_PAGE_ID, publishAt: "2027-01-05" }).nextStep,
    new RegExp(`schedule set /${STORY_PAGE_ID} --at`, "u"));
});

test("a push that cannot save the workspace file still names the schedule it canceled", async (context) => {
  const routes = pushRoutes({ live: [scheduled("2027-01-05T09:00")] });
  let workspace;
  const patch = routes.find((route) => route.method === "PATCH");
  patch.reply = (call) => {
    // A folder in its place makes the save fail.
    const manifest = workspacePath(workspace, ".taproot-site-manifest.json");
    rmSync(manifest);
    mkdirSync(`${manifest}/in-the-way`, { recursive: true });
    return { ...about({ status: "PAGE_STATUS_DRAFT", hasDraft: true }), path: call.body.path, canceledPublishAt: "2027-01-05T09:00" };
  };
  const prepared = await run(context, "pages push", [listRoute(), ...routes], { content: REAL_CONTENT }, PUSH_FILES());
  workspace = prepared.workspace;
  await assert.rejects(pagesPush(prepared.invocation));
  assert.match(prepared.progress.join("\n"), /about: an edit canceled its schedule for 2027-01-05 09:00/u);
});

test("a canceled time that has passed asks for a new one", async (context) => {
  // The test clock is in November 2023.
  const { result } = await pushEdit(context, about(), { canceledPublishAt: "2020-01-05T09:00" });
  assert.equal(result.canceledSchedules.items[0].nextStep, "taproot-site approve about --publish-at <date[Ttime]>");
});

test("a dry run says which schedules the push would cancel or be refused by", async (context) => {
  const would = await pushEdit(context, scheduled("2027-01-05T09:00"), { dryRun: true });
  assert.equal(would.wire.matching("PATCH", /\/pages\//u).length, 0);
  assert.equal(would.result.schedulesToCancel.items[0].nextStep,
    "taproot-site approve about --publish-at 2027-01-05T09:00");
  assert.match(would.progress.join("\n"), /pushing will cancel its schedule for 2027-01-05 09:00/u);

  const busy = await pushEdit(context, scheduled("2027-01-05T09:00", "PUBLISHING"), { dryRun: true });
  assert.equal(would.result.schedulesToCancel.items[0].refusalCode, undefined);
  assert.equal(busy.result.schedulesToCancel.items[0].refusalCode, "pages.page_publishing");
  assert.equal(busy.result.schedulesToCancel.items[0].nextStep, "Push this page after it is live.");
  assert.match(busy.progress.join("\n"), /is publishing now, so the push will be refused/u);
});

test("a dry run says nothing about a scheduled page the push would not update", async (context) => {
  const first = await push(context, PUSH_FILES());
  const again = invoke(first.workspace, api(pushRoutes({ live: [scheduled("2027-01-05T09:00")] })), {
    verb: "pages push", content: REAL_CONTENT, dryRun: true,
  });
  const result = await pagesPush(again.invocation);
  assert.equal(result.pages.unchanged, 1);
  assert.equal(result.schedulesToCancel, undefined);
});

test("a dry run with a new publishAt says the cancel depends on other changes, and how to move the time", async (context) => {
  const { result, progress } = await pushEdit(context, scheduled("2027-01-05T09:00"), {
    dryRun: true, files: PUSH_FILES("publishAt: 2027-02-01\n"),
  });
  assert.equal(result.schedulesToCancel.items[0].onlyIfOtherChanges, true);
  assert.match(progress.join("\n"), /if anything besides publishAt changed, pushing will cancel/u);
  assert.match(
    result.scheduledForAnotherTime.items[0].nextStep,
    /^If the push keeps the schedule, nothing more is needed\..* schedule set about --at 2027-02-01/u,
  );
});

test("a dry run of only a new publishAt set with pages meta set cancels nothing", async (context) => {
  const workspace = await fixture(context, { ".taproot-site-manifest.json": manifestFixture([]) });
  const state = { body: paragraphDocument("Hello."), summary: {} };
  await pull(invoke(workspace, api(trackedRoutes(state)), { verb: "pull", content: REAL_CONTENT }).invocation);
  const set = { verb: "pages meta set", metaPagePath: "about", metaPublishAt: "2027-02-01" };
  await pagesMetaSet(invoke(workspace, api([]), set).invocation);
  state.summary = { schedule: scheduleRow().summary };
  const dry = invoke(workspace, api([listRoute(), ...trackedRoutes(state)]), {
    verb: "pages push", content: REAL_CONTENT, dryRun: true,
  });
  const result = await pagesPush(dry.invocation);
  assert.equal(result.pages.wouldUpdate, 1);
  assert.equal(result.schedulesToCancel, undefined);
  assert.equal(result.scheduledForAnotherTime.items[0].publishAt, "2027-02-01");

  // With a new title too, the schedule is lost for certain, so nothing says how to keep it.
  await pagesMetaSet(invoke(workspace, api([]), { ...set, metaTitle: "Another title" }).invocation);
  const both = await pagesPush(invoke(workspace, api([listRoute(), ...trackedRoutes(state)]), {
    verb: "pages push", content: REAL_CONTENT, dryRun: true,
  }).invocation);
  assert.equal(both.schedulesToCancel.items[0].onlyIfOtherChanges, undefined);
  assert.equal(both.scheduledForAnotherTime, undefined);
});

test("plan says which schedules apply would cancel", async (context) => {
  const { invocation, progress } = await run(
    context, "plan", [listRoute(), ...pushRoutes({ live: [scheduled("2027-01-05T09:00")] })],
    { content: REAL_CONTENT }, PUSH_FILES(),
  );
  const result = await plan(invocation);
  assert.equal(result.schedulesToCancel.items[0].nextStep, "taproot-site approve about --publish-at 2027-01-05T09:00");
  assert.match(progress.join("\n"), /about: pushing will cancel its schedule for 2027-01-05 09:00/u);
});

test("plan is not ready while a page it would send is publishing", async (context) => {
  const { invocation } = await run(
    context, "plan", [listRoute(), ...pushRoutes({ live: [scheduled("2027-01-05T09:00", "PUBLISHING")] })],
    { content: REAL_CONTENT }, PUSH_FILES(),
  );
  const result = await plan(invocation);
  assert.equal(result.ready, false);
  assert.ok(result.problems.some(({ code }) => code === "pages.page_publishing"));
});

test("a scheduled legal page is reported as refused, in a dry run and in plan", async () => {
  const page = {
    pageId: ABOUT_PAGE_ID, file: "pages/terms.pm.json", pagePath: "terms", action: "updated", unchanged: false,
    templateType: "TEMPLATE_TYPE_LEGAL", schedule: { state: "scheduled", localTime: "2027-01-05T09:00" },
  };
  const progress = [];
  const { schedulesToCancel } = await reportSchedulesToCancel(
    { request: async () => ({ timeZone: "UTC" }) }, "site", [page], { now: () => 0, onProgress: (line) => progress.push(line) });
  assert.equal(schedulesToCancel.items[0].refusalCode, "pages.legal_page_scheduled");
  assert.equal(schedulesToCancel.items[0].nextStep, "Edit this page in the app, which cancels its schedule.");
  assert.match(progress.join("\n"), /can be changed only in the app, so the push will be refused/u);
  assert.deepEqual(scheduledPageProblems([page, { ...page, templateType: "TEMPLATE_TYPE_ARTICLE" }]).map(({ code }) => code),
    ["pages.legal_page_scheduled"]);
});

test("a schedule added between plan and apply makes the plan stale", async (context) => {
  const planned = await run(
    context, "plan", [listRoute(), ...pushRoutes({ live: [about()] })], { content: REAL_CONTENT }, PUSH_FILES(),
  );
  const { planHash } = await plan(planned.invocation);
  const wire = api([listRoute(), ...pushRoutes({ live: [scheduled("2027-01-05T09:00")] })]);
  const applied = invoke(planned.workspace, wire, { verb: "apply", content: REAL_CONTENT, planHash });
  await assert.rejects(apply(applied.invocation), { code: "apply.plan_stale" });
  assert.equal(wire.matching("PATCH", /\/pages\//u).length, 0);
});

test("what apply holds the page step to includes the schedule the write would cancel", () => {
  const page = { pageId: ABOUT_PAGE_ID, revision: "r1", action: "update" };
  const held = (schedule) => JSON.stringify(plannedPageWriteIdentity({ ...page, schedule }));
  const schedule = { localTime: "2027-01-05T09:00", state: "publishing" };
  assert.notEqual(held(schedule), held(undefined));
  assert.notEqual(held(schedule), held({ ...schedule, state: "scheduled" }));
});

test("a push of only a new publishAt leaves the page approved, with nothing to approve", async (context) => {
  const kept = scheduled("2027-01-05T09:00");
  const routes = pushRoutes({ live: [kept] }).map((route) => route.method !== "PATCH" ? route : {
    ...route, reply: () => ({ ...kept, requestedPublishAt: "2027-02-01" }),
  });
  const { invocation, workspace } = await run(
    context, "pages push", [listRoute(), ...routes], { content: REAL_CONTENT }, PUSH_FILES("publishAt: 2027-02-01\n"));
  const result = await pagesPush(invocation);
  assert.equal(result.pages.updated, 1);
  assert.equal(result.nextStep, undefined);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].pendingApproval, false);
});

test("approve with no pages leaves a page that lost its schedule, and naming it approves it", async (context) => {
  const draft = { status: "PAGE_STATUS_DRAFT", hasDraft: true };
  const routes = [
    pagesRoute(about({ ...draft, canceledPublishAt: "2027-01-05T09:00" }), story(draft)),
    listRoute(),
    { method: "POST", pattern: PUBLISH_DRAFTS, reply: (call) => ({ pages: call.body.pageIds.map((pageId) => about({ pageId })) }) },
  ];
  const bare = await run(context, "approve", routes);
  const result = await approve(bare.invocation);
  // The server refuses the batch when an edit cancels another schedule after the listing.
  assert.deepEqual(bare.wire.matching("POST", PUBLISH_DRAFTS)[0].body, {
    pageIds: [STORY_PAGE_ID], refuseCanceledSchedules: true,
  });
  assert.equal(result.skipped.items[0].reason, "schedule_canceled");
  assert.equal(result.canceledSchedules.items[0].nextStep, "taproot-site approve about --publish-at 2027-01-05T09:00");
  assert.ok(bare.progress.includes("Leaving about as a draft, because an edit canceled its schedule."));

  const named = await run(context, "approve", routes, { pagePaths: ["about"] });
  const approved = await approve(named.invocation);
  assert.deepEqual(named.wire.matching("POST", PUBLISH_DRAFTS)[0].body, { pageIds: [ABOUT_PAGE_ID] });
  assert.equal(approved.canceledSchedules, undefined);
});

test("status lists pages an edit took off their schedule, even after the time, and only once", async (context) => {
  const lost = (overrides) => about({ status: "PAGE_STATUS_DRAFT", hasDraft: true, ...overrides });
  const { invocation } = await run(context, "status", [
    pagesRoute(
      lost({ canceledPublishAt: "2099-01-01T10:00", requestedPublishAt: "2099-01-01T10:00" }),
      lost({ pageId: STORY_PAGE_ID, path: "news/story", canceledPublishAt: "2020-01-01T10:00" }),
    ),
    listRoute(), ...deployRoutes(),
  ]);
  const result = await status(invocation);
  assert.deepEqual(result.canceledSchedules.items.map((item) => item.nextStep), [
    "taproot-site approve about --publish-at 2099-01-01T10:00",
    "taproot-site approve news/story --publish-at <date[Ttime]>",
  ]);
  assert.equal(result.unscheduled, undefined);
});

test("a page without publishAt sends nothing new, and a bad one is refused", async (context) => {
  const plain = await push(context, PUSH_FILES());
  assert.equal("requestedPublishAt" in plain.wire.matching("PATCH", /\/pages\//u)[0].body, false);
  await assert.rejects(push(context, PUSH_FILES("publishAt: 2027-02-30\n")), { code: "pages.publish_at_invalid" });
});

test("pull returns publishAt, and pages meta set --publish-at records it for the next push", async (context) => {
  const workspace = await fixture(context, { ".taproot-site-manifest.json": manifestFixture([]) });
  const state = { body: paragraphDocument("Hello."), summary: { requestedPublishAt: "2027-01-05" } };
  const [pages, detail, ...rest] = trackedRoutes(state);
  const site = () => api([pages, { ...detail, reply: () => ({ ...detail.reply(), requestedPublishAt: "2027-01-05" }) }, ...rest]);
  await pull(invoke(workspace, site(), { verb: "pull", content: REAL_CONTENT }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((candidate) => candidate.pageId === ABOUT_PAGE_ID);
  assert.equal(entry.publishAt, "2027-01-05");
  assert.equal(entry.baseline.publishAt, "2027-01-05");

  const set = invoke(workspace, api([]), { verb: "pages meta set", metaPagePath: "about", metaPublishAt: "2027-03-01T10:30" });
  const result = await pagesMetaSet(set.invocation);
  assert.equal(result.changed, true);
  assert.equal(result.page.publishAt, "2027-03-01T10:30");

  const pushed = site();
  await pagesPush(invoke(workspace, pushed, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.equal(pushed.matching("PATCH", /\/pages\//u)[0].body.requestedPublishAt, "2027-03-01T10:30");
});

test("a pull that keeps a title edit does not make the next push undo a newer publish time", async (context) => {
  const workspace = await fixture(context, { ".taproot-site-manifest.json": manifestFixture([]) });
  const [pages, detail, ...rest] = trackedRoutes({ body: paragraphDocument("Hello."), summary: {} });
  const site = (requestedPublishAt) => api([
    { ...pages, reply: () => ({ ...pages.reply(), pages: pages.reply().pages.map((page) => ({ ...page, requestedPublishAt })) }) },
    { ...detail, reply: () => ({ ...detail.reply(), requestedPublishAt }) },
    ...rest,
  ]);
  const pulled = (time) => pull(invoke(workspace, site(time), { verb: "pull", content: REAL_CONTENT }).invocation);
  await pulled("2027-01-05");
  await pagesMetaSet(invoke(workspace, api([]), {
    verb: "pages meta set", metaPagePath: "about", metaTitle: "Our story",
  }).invocation);
  await pulled("2027-02-01");

  const pushed = site("2027-02-01");
  await pagesPush(invoke(workspace, pushed, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const [saved] = pushed.matching("PATCH", /\/pages\//u);
  assert.equal(saved.body.title, "Our story");
  assert.equal("requestedPublishAt" in saved.body, false);
});

test("schedule defaults writes the time before the zone, and names it when the zone is then refused", async (context) => {
  const options = { timeZone: "Europe/Paris", defaultPublishTime: "09:00" };
  const refuse = () => jsonResponse(violation("PAGE_SCHEDULE_DATE_INVALID"), 400);
  const time = { method: "POST", pattern: DEFAULT_PUBLISH_TIME, reply: { defaultPublishTime: "09:00" } };
  const zone = { method: "POST", pattern: SETTING, reply: {} };

  const badTime = await run(context, "schedule defaults", [listRoute(), { ...time, reply: refuse }, zone], options);
  await assert.rejects(scheduleDefaults(badTime.invocation));
  assert.equal(badTime.wire.matching("POST", SETTING).length, 0);

  const badZone = await run(context, "schedule defaults", [listRoute(), time, { ...zone, reply: refuse }], options);
  await assert.rejects(scheduleDefaults(badZone.invocation), (error) => {
    assert.deepEqual(error.completedWrites, ["default publish time"]);
    return true;
  });
});

test("approve --publish-at changes nothing on a dry run, and sends a given version token without one", async (context) => {
  const routes = [pagesRoute(about({ status: "PAGE_STATUS_DRAFT", hasDraft: true })), scheduleRoute()];
  const options = { pagePaths: ["about"], publishAt: "2027-01-05" };

  const dry = await run(context, "schedule set", routes, { ...options, dryRun: true });
  const before = await readWorkspaceJson(dry.workspace, ".taproot-site-manifest.json");
  await approve(dry.invocation);
  assert.deepEqual(
    dry.wire.calls.filter((call) => call.method !== "GET").map((call) => call.body.dryRun),
    [true],
  );
  assert.deepEqual(await readWorkspaceJson(dry.workspace, ".taproot-site-manifest.json"), before);

  const seen = await run(context, "schedule set", routes, { ...options, expectedVersion: "looked-at" });
  await approve(seen.invocation);
  assert.deepEqual(
    seen.wire.matching("POST", PAGE_SCHEDULE).map((call) => [call.body.dryRun, call.body.versionToken]),
    [[undefined, "looked-at"]],
  );
});

test("a throttled refusal stops a multi-page set and says which pages were already scheduled", async (context) => {
  const accepted = scheduleRoute();
  const throttled = {
    ...accepted,
    reply: (call) => call.body.pageId === STORY_PAGE_ID
      ? jsonResponse({ code: 8, message: "Too many requests." }, 429)
      : accepted.reply(call),
  };
  const third = about({ pageId: "44444444-4444-4444-8444-444444444444", path: "later" });
  const { wire, invocation } = await run(context, "schedule set", [listRoute(), pagesRoute(about(), story(), third), throttled], {
    schedulePages: ["about", "news/story", "later"], publishAt: "2027-01-05",
  });
  await assert.rejects(scheduleSet(invocation), (error) => {
    assert.deepEqual(error.completedWrites, ["page about"]);
    return true;
  });
  assert.equal(wire.matching("POST", PAGE_SCHEDULE).some((call) => call.pathname.endsWith(third.pageId)), false);
});

test("status and deploy --staging warn and still succeed when the schedules cannot be read", async (context) => {
  const broken = { method: "GET", pattern: PAGE_SCHEDULES, reply: () => jsonResponse({ code: 13, message: "boom" }, 500) };
  const lost = story({ status: "PAGE_STATUS_DRAFT", hasDraft: true, canceledPublishAt: "2027-01-05T09:00" });
  const dated = pagesRoute(about({ requestedPublishAt: "2099-01-01" }), lost);
  for (const [verb, call, extra] of [["status", status, {}], ["deploy", deploy, { deployTarget: "staging" }]]) {
    const { invocation, progress } = await run(context, verb, [dated, broken, ...deployRoutes()], extra);
    const result = await call(invocation);
    assert.equal(result.ok, true, verb);
    assert.equal(result.unscheduled, undefined, verb);
    // A deploy already knows which pages an edit took off their schedule.
    if (verb === "deploy") assert.equal(result.canceledSchedules.items[0].path, "news/story");
    assert.match(progress.join("\n"), /scheduled pages could not be checked/iu, verb);
  }
});

test("a typed .pm.json keeps publishAt through push and pull, is not resent, and \"\" clears it", async (context) => {
  const workspace = await fixture(context, { ".taproot-site-manifest.json": manifestFixture([]) });
  const file = "pages/blog/story.pm.json";
  let saved = "2027-01-05";
  const site = () => api(displayAuthorSite({}).map((route) => {
    if (route.method === "PATCH") {
      return { ...route, reply: (call) => (saved = call.body.requestedPublishAt ?? saved, route.reply(call)) };
    }
    if (route.pattern === PAGES_LIST) {
      return { ...route, reply: () => ({ ...route.reply(), pages: [{ ...route.reply().pages[0], requestedPublishAt: saved }] }) };
    }
    return route.pattern === PAGE_BY_ID
      ? { ...route, reply: () => ({ ...route.reply(), requestedPublishAt: saved }) }
      : route;
  }));
  const pulled = () => pull(invoke(workspace, site(), { verb: "pull", content: REAL_CONTENT }).invocation);
  const push = async () => {
    const wire = site();
    await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
    return wire.matching("PATCH", PAGE_BY_ID).map((call) => call.body.requestedPublishAt);
  };
  const declare = async (publishAt) => writeWorkspaceJson(
    workspace.workspaceDir, file, { ...await readWorkspaceJson(workspace, file), publishAt },
  );

  await pulled();
  assert.equal((await readWorkspaceJson(workspace, file)).publishAt, "2027-01-05");
  assert.deepEqual(await push(), []);

  await declare("2027-03-01");
  assert.deepEqual(await push(), ["2027-03-01"]);
  await rm(workspacePath(workspace, file));
  await pulled();
  assert.equal((await readWorkspaceJson(workspace, file)).publishAt, "2027-03-01");
  assert.deepEqual(await push(), []);

  await declare("");
  assert.deepEqual(await push(), [""]);
  assert.deepEqual(await push(), []);
});

test("what a pull records as the agreed time follows the copy it left in the workspace", () => {
  const recorded = (options) => pulledPublishAt({ requestedPublishAt: "site" }, { publishAt: "agreed" }, options).publishAt;
  // A free-form page's time is in the manifest: a body edit does not keep it, a title edit does.
  assert.equal(recorded({ inManifest: true, metadataEdited: false, sourceKept: true }), "site");
  assert.equal(recorded({ inManifest: true, metadataEdited: true, sourceKept: false }), "agreed");
  // A typed page's time is in its document: a title edit does not keep it, a document edit does.
  assert.equal(recorded({ inManifest: false, metadataEdited: true, sourceKept: false }), "site");
  assert.equal(recorded({ inManifest: false, metadataEdited: false, sourceKept: true }), "agreed");
});

async function cli(arguments_) {
  let stdout = "";
  const calls = [];
  const exitCode = await runCli({
    arguments_,
    environment: {},
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: () => {}, isTTY: false },
    handlers: Object.fromEntries(["schedule set", "schedule cancel", "schedule defaults", "approve"].map((verb) => [
      verb,
      (invocation) => (calls.push(invocation), { ok: verb !== "schedule cancel", verb }),
    ])),
  });
  return { exitCode, stdout, invocation: calls[0] };
}

test("the command line parses the schedule options and fails a result that refused a page", async () => {
  const set = await cli(["schedule", "set", "about", "--at", "2027-01-05", "--dry-run"]);
  assert.equal(set.exitCode, 0);
  assert.equal(set.invocation.publishAt, "2027-01-05");
  assert.equal(set.invocation.dryRun, true);
  assert.deepEqual(set.invocation.schedulePages, ["about"]);
  const approved = await cli(["approve", "about", "--publish-at", "2027-01-05"]);
  assert.deepEqual(approved.invocation.capabilities, ["delegation.content", "delegation.deployments"]);
  assert.equal((await cli(["schedule", "cancel", "about"])).exitCode, 1);
  for (const [arguments_, code] of [
    [["schedule", "set", "about"], "schedule.at_required"],
    [["schedule", "set", "--at", "2027-01-05"], "schedule.page_required"],
    [["schedule", "set", "a", "b", "--at", "2027-01-05", "--expected-version", "t"], "schedule.expected_version_pages"],
    [["approve", "--publish-at", "2027-01-05"], "schedule.page_required"],
    [["approve", "about", "--dry-run"], "approve.publish_at_required"],
    [["schedule", "defaults", "--time"], "cli.option_value"],
  ]) {
    const refused = await cli(arguments_);
    assert.equal(refused.exitCode, 2, arguments_.join(" "));
    assert.equal(JSON.parse(refused.stdout).error.code, code, arguments_.join(" "));
  }
});

test("help schedule lists every refusal and hold reason", () => {
  const text = getWorkflowReference("schedule").details.join("\n");
  for (const code of [...Object.keys(SCHEDULE_REFUSALS), ...Object.keys(SCHEDULE_HOLD_REASONS)]) {
    assert.ok(text.includes(`${code}: `), code);
  }
});
