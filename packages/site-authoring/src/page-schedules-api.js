import { listSitePages, PAGE_STATUS_APPROVED, query, requireObject, sitePath } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { cliCommand, localNow, normalizeScheduleSummary, scheduleNextStep, selectorOf, wireText } from "./page-schedules.js";
import { CHECK_AREA, problemsOf } from "./problems.js";
import { reportedList } from "./session.js";
import { isLegalTemplateType } from "./typed-pages.js";
import { displayPagePath, normalizePagePath } from "./workspace.js";

const CONTRACT = "api.page_schedule_contract";
const MAXIMUM_REPORTED = 20;

export const SCHEDULE_VERSION_DRAFT = "PAGE_SCHEDULE_VERSION_DRAFT";
export const SCHEDULE_VERSION_APPROVED = "PAGE_SCHEDULE_VERSION_APPROVED";

const PAGE_TEXT_FIELDS = Object.freeze({
  pageId: "pageId", title: "title", scheduledByName: "scheduledBy", scheduledByUserId: "scheduledByUserId",
  scheduledAt: "scheduledAt",
});

const scheduleInApp = (path) => `Schedule ${path} again in the app.`;

/** The step for a held page, and `readOnly` for a legal page, whose schedule a key cannot change. */
function scheduleGuidance(value, holdReason, path) {
  const command = scheduleNextStep(holdReason, path);
  const readOnly = value?.readOnly === true;
  return {
    ...(readOnly ? { readOnly } : {}),
    ...(command === undefined ? {} : { nextStep: readOnly ? scheduleInApp(path) : command }),
  };
}

/** A wire `PageSchedule` as every result reports it. */
export function normalizeSchedule(value) {
  const path = displayPagePath(normalizePagePath(value?.path ?? "") ?? "");
  const summary = normalizeScheduleSummary(value?.summary) ?? { state: "unknown" };
  const text = Object.fromEntries(Object.entries(PAGE_TEXT_FIELDS).map(([wire, name]) => [name, wireText(value?.[wire])]));
  return {
    ...text,
    path,
    ...summary,
    attempts: Number(value?.attemptCount ?? 0),
    hasNewerDraft: value?.hasNewerDraft === true,
    ...scheduleGuidance(value, summary.holdReason, path),
  };
}

/** Pages with a saved publish time, a version waiting to publish and no schedule, which a key may schedule. */
export function datedWithoutSchedule(pages) {
  return pages.filter((page) => page.publishAt !== "" && page.schedule === undefined && !page.isGenerated
    && (page.hasDraft || page.status === PAGE_STATUS_APPROVED)
    && !page.removalStaged && page.status !== "PAGE_STATUS_DELETED" && !isLegalTemplateType(page.templateType));
}

export function unscheduledItem(page, publishAt = page.publishAt) {
  const path = displayPagePath(normalizePagePath(page.path) ?? page.path);
  return {
    pageId: page.pageId,
    path,
    publishAt,
    nextStep: cliCommand(page.hasDraft
      ? `approve ${selectorOf(path)} --publish-at ${publishAt}`
      : `schedule set ${selectorOf(path)} --at ${publishAt}`),
  };
}

const isAhead = (publishAt, defaultPublishTime, current) =>
  (publishAt.includes("T") ? publishAt : `${publishAt}T${defaultPublishTime}`) > current;

const spoken = (localTime) => localTime.replace("T", " ");

const pagePathOf = (page) => displayPagePath(page.pagePath ?? normalizePagePath(page.path) ?? page.path);

/**
 * How to schedule a page again after an edit. The server refuses a passed time, so that asks for a new one. With no
 * clock to check (`list` is empty), the old time is given and the server decides.
 */
function rescheduleStep(page, localTime, { list, now }) {
  const path = pagePathOf(page);
  if (isLegalTemplateType(page.templateType)) return { path, passed: false, nextStep: scheduleInApp(path) };
  const passed = list?.timeZone !== undefined
    && !isAhead(localTime, list.defaultPublishTime, localNow(list.timeZone, now()));
  const time = passed ? "<date[Ttime]>" : localTime;
  return { path, passed, nextStep: cliCommand(`approve ${selectorOf(path)} --publish-at ${time}`) };
}

const lostSchedule = (page) => Boolean(page.canceledPublishAt) && !page.removalStaged && page.status !== "PAGE_STATUS_DELETED";

/** Pages whose schedule an edit canceled, each with the step that schedules the new version. */
function canceledSchedules(pages, options) {
  if (pages.length === 0) return {};
  const items = pages.map((page) => {
    const { path, passed, nextStep } = rescheduleStep(page, page.canceledPublishAt, options);
    options.onProgress(
      `${path}: an edit canceled its schedule for ${spoken(page.canceledPublishAt)}, and that version is no longer `
        + `approved.${passed ? " That time has passed, so give a new one." : ""} Next: ${nextStep}`,
    );
    return { pageId: page.pageId, path, scheduledFor: page.canceledPublishAt, nextStep };
  });
  return { canceledSchedules: reportedList(items, MAXIMUM_REPORTED) };
}

/** For a command that has just saved pages: what those saves canceled. */
export async function reportCanceledSchedules(client, siteId, saved, { now, onProgress }) {
  const pages = saved.filter(lostSchedule);
  if (pages.length === 0) return {};
  const list = await advisory(onProgress, () => listPageSchedules(client, siteId));
  return canceledSchedules(pages, { list, now, onProgress });
}

/**
 * Why the server would refuse any save of a scheduled page, or `undefined` when it takes one. A save would unapprove
 * a scheduled legal page, which only a person may do.
 */
function refusedWhileScheduled(page) {
  if (page.schedule?.state === "publishing") {
    return { code: "pages.page_publishing", why: "is publishing now", nextStep: "Push this page after it is live." };
  }
  if (page.schedule !== undefined && isLegalTemplateType(page.templateType)) {
    return {
      code: "pages.legal_page_scheduled", why: "can be changed only in the app",
      nextStep: "Edit this page in the app, which cancels its schedule.",
    };
  }
  return undefined;
}

/** For `pages push --dry-run` and `plan`: the scheduled pages the push would update, before anything is written. */
export async function reportSchedulesToCancel(client, siteId, planned, { now, onProgress }) {
  const pages = planned.filter((page) => !page.unchanged && page.action === "updated" && page.schedule !== undefined
    // A push of only a new publishAt keeps the schedule. A page that refuses every save refuses even that.
    && (!page.publishAtOnly || refusedWhileScheduled(page) !== undefined));
  if (pages.length === 0) return {};
  const list = await advisory(onProgress, () => listPageSchedules(client, siteId));
  const items = pages.map((page) => {
    const { state, localTime } = page.schedule;
    const item = { pageId: page.pageId, scheduledFor: localTime, state };
    const refused = refusedWhileScheduled(page);
    if (refused !== undefined) {
      const path = pagePathOf(page);
      const { code, why, nextStep } = refused;
      onProgress(`${path}: its schedule for ${spoken(localTime)} ${why}, so the push will be refused. ${nextStep}`);
      return { ...item, path, refusalCode: code, nextStep };
    }
    const { path, passed, nextStep } = rescheduleStep(page, localTime, { list, now });
    // A new publishAt changes a Markdown file, so this cannot see whether anything else in it changed too.
    const unsure = page.publishAtWrite !== undefined && page.publishAtOnly === undefined;
    const effect = `pushing will cancel its schedule for ${spoken(localTime)} and unapprove that version`;
    onProgress(
      `${path}: ${unsure ? `if anything besides publishAt changed, ${effect}` : effect}.`
        + `${passed ? " That time has passed, so give a new one." : ""} After the push: ${nextStep}`,
    );
    return { ...item, path, nextStep, ...(unsure ? { onlyIfOtherChanges: true } : {}) };
  });
  return { schedulesToCancel: reportedList(items, MAXIMUM_REPORTED) };
}

/** `plan` is not ready while the server would refuse a page it sends. */
export function scheduledPageProblems(pages) {
  return pages.flatMap((page) => {
    const refused = refusedWhileScheduled(page);
    return refused === undefined ? [] : problemsOf(
      new SiteAuthoringError(
        refused.code,
        `'${page.file}' cannot be sent, because its page's schedule ${refused.why}. ${refused.nextStep}`,
        { field: "publishAt" },
      ),
      { area: CHECK_AREA.pages, file: page.file },
    );
  });
}

const schedulePath = (siteId, pageId) => sitePath(siteId, `page-schedules/${encodeURIComponent(pageId)}`);

/** @returns the schedule, the version's current token and the warnings. A dry run changes nothing. */
export async function schedulePage(client, siteId, pageId, { version, publishAt, versionToken, dryRun = false }) {
  const response = requireObject(await client.request(schedulePath(siteId, pageId), {
    method: "POST",
    body: {
      siteId, pageId, version, publishAt,
      ...(versionToken === undefined ? {} : { versionToken }),
      ...(dryRun ? { dryRun: true } : {}),
    },
  }), CONTRACT, "page schedule");
  if (typeof response.versionToken !== "string") {
    throw new SiteAuthoringError(CONTRACT, "Taproot did not return the page's version token.");
  }
  return {
    schedule: normalizeSchedule(response.schedule),
    versionToken: response.versionToken,
    warnings: (response.warnings ?? []).map(({ code, message, targetPath, targetPageId }) => ({
      code,
      message,
      ...(targetPath ? { targetPath } : {}),
      ...(targetPageId ? { targetPageId } : {}),
    })),
  };
}

export async function cancelPageSchedule(client, siteId, pageId, { dryRun = false } = {}) {
  const path = `${schedulePath(siteId, pageId)}${dryRun ? query([["dryRun", "true"]]) : ""}`;
  const response = requireObject(await client.request(path, { method: "DELETE" }), CONTRACT, "page schedule");
  return normalizeSchedule(response.schedule);
}

export async function listPageSchedules(client, siteId) {
  const response = requireObject(await client.request(sitePath(siteId, "page-schedules")), CONTRACT, "page schedules");
  return {
    timeZone: response.timeZone || "UTC",
    defaultPublishTime: response.defaultPublishTime || "08:00",
    schedules: (response.schedules ?? []).map(normalizeSchedule),
  };
}

export async function setDefaultPublishTime(client, siteId, defaultPublishTime) {
  const response = requireObject(await client.request(sitePath(siteId, "default-publish-time"), {
    method: "POST",
    body: { siteId, defaultPublishTime },
  }), CONTRACT, "default publish time");
  return response.defaultPublishTime;
}

/**
 * For `approve`, `deploy --staging` and `status`: the pages an edit took off their schedule, then the other pages
 * whose saved publish time is still ahead but not scheduled. The time zone is read only when there is one to name.
 */
export async function reportUnscheduled(client, siteId, pages, { now, onProgress, list }) {
  const lost = pages.filter(lostSchedule);
  const dated = datedWithoutSchedule(pages).filter((page) => !lostSchedule(page));
  if (lost.length === 0 && dated.length === 0) return {};
  // The lost pages are already known, so a failed read still names them.
  const read = list ?? await advisory(onProgress, () => listPageSchedules(client, siteId));
  const canceled = canceledSchedules(lost, { list: read, now, onProgress });
  if (read.timeZone === undefined) return canceled;
  const current = localNow(read.timeZone, now());
  const due = dated.filter((page) => isAhead(page.publishAt, read.defaultPublishTime, current));
  if (due.length === 0) return canceled;
  const items = due.map((page) => unscheduledItem(page));
  for (const item of items) {
    onProgress(`${item.path} has the publish time ${item.publishAt} but is not scheduled. Next: ${item.nextStep}.`);
  }
  return { ...canceled, unscheduled: reportedList(items, MAXIMUM_REPORTED) };
}

/**
 * A report added to a command that has already done its work, so a failed read warns instead of failing it.
 */
export async function advisory(onProgress, read) {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    onProgress(`Warning: scheduled pages could not be checked (${error.code}). Run 'taproot-site status'.`);
    return {};
  }
}

/** The pages with a saved time and no schedule, for a command that has not listed the pages itself. */
export async function reportSiteUnscheduled(client, siteId, options) {
  const { pages } = await listSitePages(client, siteId);
  return reportUnscheduled(client, siteId, pages, options);
}

/** What `deploy --staging` leaves out for a schedule, and the dated pages nothing has scheduled. */
export async function reportLeftForSchedules(client, siteId, scheduledPages = [], { presentationOnly, now, onProgress }) {
  if (presentationOnly) return {};
  for (const page of scheduledPages) {
    onProgress(`Left out: ${page.path} is scheduled for ${page.localTime?.replace("T", " ")} (${page.timeZone}).`);
  }
  return {
    ...(scheduledPages.length === 0
      ? {}
      : { scheduledPages: reportedList(scheduledPages, MAXIMUM_REPORTED) }),
    ...await advisory(onProgress, () => reportSiteUnscheduled(client, siteId, { now, onProgress })),
  };
}
