import { CLI_BINARY_NAME } from "../constants.js";
import { SCHEDULE_HOLD_REASONS, SCHEDULE_REFUSALS, SCHEDULE_WARNINGS } from "../page-schedules.js";

const run = (command) => `${CLI_BINARY_NAME} ${command}`;
const codes = (heading, table) => `${heading}: ${Object.entries(table).map(([code, text]) => `${code}: ${text}`).join(" | ")}`;

export const SCHEDULE_REFERENCE = Object.freeze({
  title: "Scheduled publishing",
  summary: "Publish pages at a set time: time zone, approve and schedule, reschedule, cancel, and every code.",
  usage: run("approve <page> --publish-at <date[Ttime]>"),
  details: Object.freeze([
    "A schedule publishes one version of one authored page on a Standard site at a time on the site's clock. "
    + "Scheduled pages due together go out in one release holding only them, and every other release leaves them out. "
    + "The site must have been published once. Legal pages are "
    + "scheduled in the app: schedule list shows them with readOnly, and a push of one is refused while it is scheduled.",
    `Time zone first: ${run("schedule list")} shows timeZone and defaultPublishTime. If the zone is UTC and the author `
    + `means another, run ${run("schedule defaults --time-zone America/Los_Angeles")} (Design access). --publish-at and `
    + "--at take YYYY-MM-DD (the default publish time) or YYYY-MM-DDTHH:mm on that clock. A time the clocks skip moves "
    + "forward; a time that happens twice means the first. Release runs every quarter hour, so a page goes live at the "
    + "first quarter hour at or after its time, plus the time the release takes.",
    `A draft: ${run("approve <page> --publish-at 2027-01-05T09:00")} approves it and schedules it in one step. `
    + `An approved version: ${run("schedule set <page> --at 2027-01-05T09:00")}. Both accept several pages, --dry-run `
    + "and --expected-version <versionToken> (one page). Without --expected-version the command does its own dry run "
    + "and reports the versionToken it used. Each page has its own result in pages.items (ok, schedule, warnings, or "
    + "code, message and nextStep); any refusal makes the exit code 1.",
    `Look before scheduling: ${run("preview page <page>")} shows the draft; add --approved for the approved version `
    + "when a newer draft exists.",
    `Change or stop: run the same command again with another time to reschedule; ${run("schedule cancel <page>")} `
    + "cancels and leaves the page approved, so the next deploy --staging offers it again.",
    "To change what publishes, push the edit. That cancels the schedule and unapproves the version it held; a live "
    + `version stays. Then run ${run("approve <page> --publish-at <date[Ttime]>")}. A push that changes nothing keeps `
    + "the schedule, and a push is refused while the page is publishing. pages push reports each canceled schedule "
    + "with its old time (canceledSchedules), and --dry-run and plan say so first (schedulesToCancel; an item with refusalCode is a push that will be refused). approve, deploy "
    + "--staging and status list these pages until they are approved or scheduled again. "
    + "approve with no pages leaves them as drafts; naming one approves it. To change member access, "
    + `run ${run("schedule cancel <page>")}, change it, then schedule the page again.`,
    "publishAt is a page's requested publish time, a date or date and time, in Markdown front matter, a typed .pm.json "
    + `or ${run("pages meta set <path> --publish-at <value>")} for a free-form .pm.json page. 'pages push' saves it `
    + "when the file newly declares it and never schedules; pull returns it. approve, deploy --staging and status list "
    + "unscheduled pages whose publishAt is still ahead, with the schedule set command.",
    `Where schedules show: ${run("schedule list")} and status (state scheduled, publishing or held, localTime, `
    + "timeZone, publishAtUtc (the instant in UTC), scheduledBy, attempts, hasNewerDraft, readOnly, holdReason, holdMessage, nextStep). "
    + "deploy --staging names the pages it leaves out, plain approve skips them, and deployments show says a release "
    + "was scheduled, by whom and when.",
    "A schedule belongs to the person behind the sign-in or key and publishes only if that person and credential may "
    + "still publish then. A held page stays unpublished until it is scheduled again.",
    codes("Refusals", SCHEDULE_REFUSALS),
    codes("Hold reasons", SCHEDULE_HOLD_REASONS),
    codes("Warnings", SCHEDULE_WARNINGS),
  ]),
});
