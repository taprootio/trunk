// `schedule list|set|cancel|defaults` (TR01623). The server owns every rule; this reads and reports.
import { setSetting, withRefusalGuidance } from "../api.js";
import { SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES } from "../settings-catalog.js";
import {
  CLI_BINARY_NAME,
  VERB_SCHEDULE_CANCEL,
  VERB_SCHEDULE_DEFAULTS,
  VERB_SCHEDULE_LIST,
  VERB_SCHEDULE_SET,
} from "../constants.js";
import {
  advisory,
  cancelPageSchedule,
  reportSiteUnscheduled,
  listPageSchedules,
  SCHEDULE_VERSION_APPROVED,
  setDefaultPublishTime,
} from "../page-schedules-api.js";
import { utcNotice } from "../page-schedules.js";
import { boundedByBytes, openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { findTargets, forEachPage, listLivePages, pagesResult, scheduleOne } from "./schedule-run.js";

const SCHEDULES_BYTES = 40 * 1024;
// `status` shares its result with every other report, and `schedule list` has the rest.
const STATUS_SCHEDULES_BYTES = 8 * 1024;
const TIME_PASSED = "TIME_PASSED_ON_ZONE_CHANGE";

export function scheduleReport(list, budget = SCHEDULES_BYTES) {
  const { items, truncated } = boundedByBytes(list.schedules, budget);
  return {
    timeZone: list.timeZone,
    ...utcNotice(list.timeZone),
    defaultPublishTime: list.defaultPublishTime,
    schedules: { total: list.schedules.length, items, ...(truncated ? { itemsTruncated: true } : {}) },
  };
}

export function describeSchedules(list, onProgress) {
  if (list.schedules.length === 0) {
    onProgress(`No page is scheduled. Time zone: ${list.timeZone}.`);
    return;
  }
  const lines = list.schedules.map((schedule) =>
    `  ${schedule.path}: ${schedule.state}, ${schedule.localTime.replace("T", " ")} ${schedule.timeZone}, by ${schedule.scheduledBy || "a removed account"}`
      + (schedule.holdReason === undefined ? "" : `\n    [${schedule.holdReason}] ${schedule.holdMessage} Next: ${schedule.nextStep}`));
  onProgress(`Scheduled pages:\n${lines.join("\n")}`);
}

/** `status`: every scheduled page, and the dated pages nothing has scheduled. */
export async function statusSchedules(client, siteId, { presentationOnly, now, onProgress }) {
  if (presentationOnly) return {};
  return advisory(onProgress, async () => {
    const list = await listPageSchedules(client, siteId);
    describeSchedules(list, onProgress);
    return {
      pageSchedules: scheduleReport(list, STATUS_SCHEDULES_BYTES),
      ...await reportSiteUnscheduled(client, siteId, { now, onProgress, list }),
    };
  });
}

export async function scheduleList(invocation) {
  const { client, siteId, onProgress } = await openSession(invocation);
  return withRefusalGuidance(onProgress, VERB_SCHEDULE_LIST, async () => {
    const list = await listPageSchedules(client, siteId);
    describeSchedules(list, onProgress);
    return successResult(VERB_SCHEDULE_LIST, siteId, scheduleReport(list));
  });
}

export async function scheduleSet(invocation) {
  const session = await openSession(invocation);
  const { client, siteId, onProgress } = session;
  const { publishAt, expectedVersion, dryRun } = invocation;
  warnIfExternalWritesPaused(session, VERB_SCHEDULE_SET);
  return withRefusalGuidance(onProgress, VERB_SCHEDULE_SET, async () => {
    const { schedules } = await listPageSchedules(client, siteId);
    const pages = await listLivePages(client, siteId, onProgress);
    const items = await forEachPage(findTargets(invocation.schedulePages, pages, schedules), (target) =>
      scheduleOne(client, siteId, target.pageId, {
        version: SCHEDULE_VERSION_APPROVED, publishAt, expectedVersion, dryRun,
      }), { dryRun });
    return pagesResult(VERB_SCHEDULE_SET, siteId, items, {
      dryRun, done: dryRun ? "would be scheduled for" : "scheduled for", onProgress,
      extra: utcNotice(items.find((item) => item.ok)?.schedule.timeZone),
    });
  });
}

const CANCELED_STAYS_APPROVED = "A page whose schedule is canceled stays approved, so the next "
  + `'${CLI_BINARY_NAME} deploy --staging' includes it.`;

export async function scheduleCancel(invocation) {
  const session = await openSession(invocation);
  const { client, siteId, onProgress } = session;
  const { dryRun } = invocation;
  warnIfExternalWritesPaused(session, VERB_SCHEDULE_CANCEL);
  return withRefusalGuidance(onProgress, VERB_SCHEDULE_CANCEL, async () => {
    const { schedules } = await listPageSchedules(client, siteId);
    const pages = await listLivePages(client, siteId, onProgress);
    const items = await forEachPage(findTargets(invocation.schedulePages, pages, schedules), async (target) => ({
      schedule: await cancelPageSchedule(client, siteId, target.pageId, { dryRun }),
    }), { dryRun });
    onProgress(CANCELED_STAYS_APPROVED);
    return pagesResult(VERB_SCHEDULE_CANCEL, siteId, items, {
      dryRun, done: dryRun ? "would cancel the schedule for" : "canceled the schedule for", onProgress,
      extra: { note: CANCELED_STAYS_APPROVED },
    });
  });
}

/** What a time zone change did to the schedules that were waiting. */
function zoneEffect(before, after) {
  const waiting = new Map(before.schedules.filter((row) => row.state === "scheduled").map((row) => [row.pageId, row]));
  const now = after.schedules.filter((row) => waiting.has(row.pageId));
  return {
    moved: now.filter((row) => row.state === "scheduled" && row.timeZone !== waiting.get(row.pageId).timeZone).length,
    held: now.filter((row) => row.state === "held" && row.holdReason === TIME_PASSED).length,
  };
}

async function writeDefaults(client, siteId, { timeZone, defaultPublishTime }) {
  // The time goes first: a refused one must not leave the zone already changed.
  if (defaultPublishTime !== undefined) await setDefaultPublishTime(client, siteId, defaultPublishTime);
  if (timeZone === undefined) return;
  try {
    await setSetting(client, siteId, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, "timeZone", timeZone);
  } catch (error) {
    throw defaultPublishTime === undefined ? error : error.withCompletedWrites?.(["default publish time"]) ?? error;
  }
}

function describeZoneChange(effect, onProgress) {
  onProgress(
    `${effect.moved} schedule(s) moved to the new time zone and ${effect.held} are now held. Published pages show the `
      + "new time zone after the next release.",
  );
}

export async function scheduleDefaults(invocation) {
  const session = await openSession(invocation);
  const { client, siteId, onProgress } = session;
  const { timeZone, defaultPublishTime, dryRun } = invocation;
  const changing = timeZone !== undefined || defaultPublishTime !== undefined;
  if (changing) warnIfExternalWritesPaused(session, VERB_SCHEDULE_DEFAULTS);
  return withRefusalGuidance(onProgress, VERB_SCHEDULE_DEFAULTS, async () => {
    const before = await listPageSchedules(client, siteId);
    const scheduled = before.schedules.filter((row) => row.state === "scheduled").length;
    const current = { timeZone: before.timeZone, defaultPublishTime: before.defaultPublishTime };
    if (!changing || dryRun) {
      onProgress(`Time zone: ${current.timeZone}. Default publish time: ${current.defaultPublishTime}. `
        + `${scheduled} page(s) are waiting for their time.${dryRun ? " Nothing was changed." : ""}`);
      return successResult(VERB_SCHEDULE_DEFAULTS, siteId, {
        ...current,
        ...utcNotice(current.timeZone),
        scheduledPages: scheduled,
        ...(dryRun ? { dryRun: true, proposed: {
          ...(timeZone === undefined ? {} : { timeZone }),
          ...(defaultPublishTime === undefined ? {} : { defaultPublishTime }),
        } } : {}),
      });
    }
    await writeDefaults(client, siteId, { timeZone, defaultPublishTime });
    const after = await listPageSchedules(client, siteId);
    const effect = timeZone === undefined ? undefined : zoneEffect(before, after);
    if (effect !== undefined) describeZoneChange(effect, onProgress);
    onProgress(`Time zone: ${after.timeZone}. Default publish time: ${after.defaultPublishTime}.`);
    return successResult(VERB_SCHEDULE_DEFAULTS, siteId, {
      timeZone: after.timeZone,
      ...utcNotice(after.timeZone),
      defaultPublishTime: after.defaultPublishTime,
      ...(effect === undefined ? {} : {
        schedules: effect,
        nextStep: "Published pages show the new time zone after the next release. Run 'taproot-site pull' before "
          + "editing settings.",
      }),
    });
  });
}
