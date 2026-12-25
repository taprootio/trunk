// The requested publish time through push and pull (TR01623). It is sent only when the source newly declares it, so
// an unchanged file never replaces a time set by `schedule set` or in the app.
import { cliCommand, selectorOf } from "./page-schedules.js";
import { displayPagePath } from "./workspace.js";
import { reportedList } from "./session.js";

const MAXIMUM_REPORTED = 20;

/** What a planned page carries about its publish time: the declaration, the field to send and the schedule. */
export function planPublishAt({ freeFormPage, declaredPerson, document_, baseline, target }) {
  const publishAt = freeFormPage ? declaredPerson.publishAt : document_.publishAt;
  return {
    publishAt,
    publishAtWrite: publishAtWrite(publishAt, baseline, target === undefined),
    schedule: target?.schedule,
  };
}

/** The write field for one page: present only when the declaration differs from what was last agreed. */
function publishAtWrite(declared, baseline, isNewPage) {
  const agreed = isNewPage ? "" : baseline?.publishAt ?? "";
  return declared === undefined || declared === agreed ? undefined : { requestedPublishAt: declared };
}

/** What a push records: the declaration, else the time the site answered with. */
export function publishAtBaseline(declared, summary) {
  const publishAt = declared ?? (summary.publishAt || undefined);
  return publishAt === undefined ? {} : { publishAt };
}

/**
 * Names the pages whose open schedule is for another time than the source says. A push never schedules. Before a push,
 * a page that sends a new publishAt can also carry an edit, which would cancel its schedule.
 */
export function publishAtWarnings(planned, onProgress, { beforePush = false } = {}) {
  const items = planned
    .filter((page) => page.publishAt && page.schedule && !page.schedule.localTime.startsWith(page.publishAt))
    .map((page) => ({
      file: page.file,
      path: displayPagePath(page.pagePath),
      publishAt: page.publishAt,
      scheduledFor: page.schedule.localTime,
      nextStep: (beforePush && page.publishAtWrite !== undefined
        ? "If the push keeps the schedule, nothing more is needed."
        : "Nothing is needed to keep the schedule.") + " Only to move it to the file's time, run "
        + `${cliCommand(`schedule set ${selectorOf(displayPagePath(page.pagePath))} --at ${page.publishAt}`)}.`,
    }));
  for (const item of items) {
    onProgress(
      `${item.path} is scheduled for ${item.scheduledFor}, not the publishAt ${item.publishAt} in '${item.file}'. `
        + `A push does not move a schedule. ${item.nextStep}`,
    );
  }
  return items.length === 0
    ? {}
    : { scheduledForAnotherTime: reportedList(items, MAXIMUM_REPORTED) };
}

/** What a pull records for a source it rewrites: the site's time. */
export function sitePublishAt(page) {
  return page.requestedPublishAt ? { publishAt: page.requestedPublishAt } : {};
}

/**
 * The time a pull records as agreed. Where the workspace keeps its own time, the last agreed one stays, or the next
 * push would send the kept time as new. A free-form .pm.json page has its time in the manifest entry, which an edit
 * there (a new title) keeps; any other page has it in its source file.
 */
export function pulledPublishAt(page, baseline, { inManifest, metadataEdited, sourceKept }) {
  const kept = inManifest ? metadataEdited : sourceKept;
  if (!kept) return sitePublishAt(page);
  return baseline?.publishAt === undefined ? {} : { publishAt: baseline.publishAt };
}
