// `approve <page…> --publish-at` (TR01623): approves and schedules each named page in one request.
import { PAGE_STATUS_APPROVED, withRefusalGuidance } from "../api.js";
import { CLI_BINARY_NAME, VERB_APPROVE } from "../constants.js";
import { selectorOf, utcNotice } from "../page-schedules.js";
import {
  advisory,
  reportUnscheduled,
  SCHEDULE_VERSION_APPROVED,
  SCHEDULE_VERSION_DRAFT,
} from "../page-schedules-api.js";
import { openSession, warnIfExternalWritesPaused } from "../session.js";
import { displayPagePath, readManifest, writeManifest } from "../workspace.js";
import { findTargets, forEachPage, listLivePages, pagesResult, scheduleOne } from "./schedule-run.js";

/**
 * Plain `approve` leaves a scheduled page alone: approving it for its schedule names the time. With no pages named it
 * also leaves one an edit took off its schedule, so a later deploy cannot publish it early.
 */
export function leaveScheduled(candidates, pathOf, onProgress, { named }) {
  const remaining = [];
  const skipped = [];
  for (const page of candidates) {
    const path = displayPagePath(pathOf(page));
    if (page.schedule === undefined) {
      if (named || !page.canceledPublishAt) {
        remaining.push(page);
        continue;
      }
      // The command that schedules it follows, with the other canceled schedules.
      onProgress(`Leaving ${path} as a draft, because an edit canceled its schedule.`);
      skipped.push({ pageId: page.pageId, path, status: page.status, reason: "schedule_canceled" });
      continue;
    }
    // A held page's time has normally passed, so the reader has to choose another.
    const time = page.schedule.state === "held" ? "<date[Ttime]>" : page.schedule.localTime;
    const nextStep = `${CLI_BINARY_NAME} approve ${selectorOf(path)} --publish-at ${time}`;
    onProgress(`Skipping ${path}, which is scheduled. Next: ${nextStep}.`);
    skipped.push({ pageId: page.pageId, path, status: page.status, reason: "scheduled", nextStep });
  }
  return { remaining, skipped };
}

/** Names the pages in this approval's scope that have a saved publish time and no schedule. */
export function approvalUnscheduled({ client, siteId, now, onProgress }, tracked, pathOf, requestedPaths, approved = []) {
  const published = new Set(approved.map((page) => page.pageId));
  const scope = tracked
    .filter((page) => requestedPaths === undefined || requestedPaths.has(pathOf(page)))
    // Approving clears the canceled time, which this earlier listing still holds.
    .map((page) => published.has(page.pageId)
      ? { ...page, status: PAGE_STATUS_APPROVED, hasDraft: false, canceledPublishAt: undefined }
      : page);
  return advisory(onProgress, () => reportUnscheduled(client, siteId, scope, { now, onProgress }));
}

function markApproved(entry) {
  Object.assign(entry, { status: PAGE_STATUS_APPROVED, hasDraft: false, pendingApproval: false });
}

export async function approveAndSchedule(invocation) {
  const session = await openSession(invocation);
  const { client, config, siteId, onProgress } = session;
  const { publishAt, expectedVersion, dryRun } = invocation;
  warnIfExternalWritesPaused(session, VERB_APPROVE);
  const manifest = await readManifest(config.workspaceDir, siteId);
  const tracked = new Map(manifest.pages.filter((entry) => typeof entry?.pageId === "string")
    .map((entry) => [entry.pageId, entry]));
  return withRefusalGuidance(onProgress, VERB_APPROVE, async () => {
    const pages = (await listLivePages(client, siteId, onProgress)).filter((page) => tracked.has(page.pageId));
    let manifestDirty = false;
    let items;
    try {
      items = await forEachPage(findTargets(invocation.pagePaths, pages), async (target) => {
        const draft = target.page?.hasDraft === true;
        const scheduled = await scheduleOne(client, siteId, target.pageId, {
          version: draft ? SCHEDULE_VERSION_DRAFT : SCHEDULE_VERSION_APPROVED, publishAt, expectedVersion, dryRun,
        });
        if (draft && !dryRun) {
          markApproved(tracked.get(target.pageId));
          manifestDirty = true;
        }
        return scheduled;
      }, { dryRun });
    } finally {
      if (manifestDirty) await writeManifest(config.workspaceDir, manifest);
    }
    return pagesResult(VERB_APPROVE, siteId, items, {
      dryRun, done: dryRun ? "would be approved and scheduled for" : "approved and scheduled for", onProgress,
      extra: utcNotice(items.find((item) => item.ok)?.schedule.timeZone),
    });
  });
}
