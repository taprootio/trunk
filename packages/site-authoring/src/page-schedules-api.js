import { listSitePages, PAGE_STATUS_APPROVED, query, requireObject, sitePath } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { cliCommand, localNow, normalizeScheduleSummary, scheduleNextStep, wireText } from "./page-schedules.js";
import { boundedList } from "./session.js";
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

/** A wire `PageSchedule` as every result reports it. */
export function normalizeSchedule(value) {
  const path = displayPagePath(normalizePagePath(value?.path ?? "") ?? "");
  const summary = normalizeScheduleSummary(value?.summary) ?? { state: "unknown" };
  const nextStep = scheduleNextStep(summary.holdReason, path);
  const text = Object.fromEntries(Object.entries(PAGE_TEXT_FIELDS).map(([wire, name]) => [name, wireText(value?.[wire])]));
  return {
    ...text,
    path,
    ...summary,
    attempts: Number(value?.attemptCount ?? 0),
    hasNewerDraft: value?.hasNewerDraft === true,
    ...(nextStep === undefined ? {} : { nextStep }),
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
      ? `approve ${path} --publish-at ${publishAt}`
      : `schedule set ${path} --at ${publishAt}`),
  };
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
 * Names the pages whose saved publish time is still ahead but not scheduled, for `approve`, `deploy --staging` and
 * `status`. The time zone is read only when some page has a saved time.
 */
export async function reportUnscheduled(client, siteId, pages, { now, onProgress, list }) {
  const dated = datedWithoutSchedule(pages);
  if (dated.length === 0) return {};
  const { timeZone, defaultPublishTime } = list ?? await listPageSchedules(client, siteId);
  const current = localNow(timeZone, now());
  const due = dated.filter((page) =>
    (page.publishAt.includes("T") ? page.publishAt : `${page.publishAt}T${defaultPublishTime}`) > current);
  if (due.length === 0) return {};
  const items = due.map((page) => unscheduledItem(page));
  for (const item of items) {
    onProgress(`${item.path} has the publish time ${item.publishAt} but is not scheduled. Next: ${item.nextStep}.`);
  }
  return { unscheduled: { total: items.length, items: boundedList(items, MAXIMUM_REPORTED).items } };
}

/**
 * A report added to a command that has already done its work, so a failed read warns instead of failing it.
 */
export async function advisory(onProgress, read) {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    onProgress(`Warning: scheduled pages could not be checked (${error.code}). Run 'taproot-site schedule list'.`);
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
      : { scheduledPages: { total: scheduledPages.length, items: boundedList(scheduledPages, MAXIMUM_REPORTED).items } }),
    ...await advisory(onProgress, () => reportSiteUnscheduled(client, siteId, { now, onProgress })),
  };
}
