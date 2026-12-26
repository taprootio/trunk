// Page schedules as the CLI reports them (TR01623): the server's codes with a next step, and the wire shapes.
import { CLI_BINARY_NAME, VERB_SCHEDULE_DEFAULTS } from "./constants.js";
import { isCanonicalUuid } from "./errors.js";

export const cliCommand = (command) => `${CLI_BINARY_NAME} ${command}`;
const run = cliCommand;

/** How a command names a page. A bare id names a page by id, so a path that looks like one needs its slash. */
export const selectorOf = (path) => isCanonicalUuid(path) ? `/${path}` : path;

const RESCHEDULE = run("schedule set <page> --at <date[Ttime]>");

/** Every schedule refusal the server sends, with what to do next. */
export const SCHEDULE_REFUSALS = Object.freeze({
  PAGE_SCHEDULE_DATE_INVALID: "Write the date as YYYY-MM-DD or YYYY-MM-DDTHH:mm, and --time as HH:mm on a 24-hour clock.",
  PAGE_SCHEDULE_TIME_PAST: `Choose a later time on the site's clock (${run("schedule defaults")} shows its time zone).`,
  PAGE_SCHEDULE_PUBLISHING: "Wait until the page is live, then repeat. To take it down then, delete the page and deploy.",
  PAGE_SCHEDULE_NOT_APPROVED: `Run ${run("approve <page> --publish-at <date[Ttime]>")} to approve the draft and schedule it.`,
  PAGE_SCHEDULE_VERSION_CHANGED: `Look at the page again (${run("preview page <page>")}, with --approved for the `
    + "approved version), then repeat with the versionToken a --dry-run reports, or without --expected-version.",
  PAGE_SCHEDULE_PRODUCTION_CHANGING: `Wait for the production release to finish (${run("status")}), then repeat.`,
  PAGE_SCHEDULE_LEGAL_REQUIRES_APP: "Do this in the app.",
  PAGE_SCHEDULE_SITE_NOT_PUBLISHED: `Publish the site once: ${run("deploy --staging")}, review it, then `
    + `${run("deploy --production")}.`,
  PAGE_SCHEDULE_CREDENTIAL_HAS_NO_PERSON: `Run ${run("login")} again, or create a new site authoring key, then repeat.`,
  PAGE_SCHEDULE_NOT_SUPPORTED: "Only authored pages on Standard sites can be scheduled. Approve and deploy this one.",
  PAGE_SCHEDULE_NOT_SCHEDULED: `There is nothing to cancel. ${run("schedule list")} shows what is scheduled.`,
  PAGE_SCHEDULE_CANCELED: `Run ${run("approve")} again. It leaves the page as a draft and says how to schedule it.`,
  PAGE_SCHEDULED: "To change what publishes, push the edit, which cancels the schedule, then run "
    + `${run("approve <page> --publish-at <date[Ttime]>")}. To change member access, run `
    + `${run("schedule cancel <page>")}, change it, then schedule the page again. Leave the page out of a deploy. `
    + `If a staged release holds it, run ${run("deploy --staging")} again.`,
});

/** Why a scheduled page is on hold, with what to do next. The server's holdMessage says what happened. */
export const SCHEDULE_HOLD_REASONS = Object.freeze({
  PERMISSION_LOST: `Someone who may publish and deploy runs ${RESCHEDULE}.`,
  CREDENTIAL_REVOKED: `Run ${run("login")} again or use a new key, then ${RESCHEDULE}.`,
  ADDRESS_TAKEN: `Give one of the two pages another path, then run ${RESCHEDULE}.`,
  APPROVED_VERSION_MISSING: `Run ${run("approve <page> --publish-at <date[Ttime]>")}.`,
  PUBLISHING_BLOCKED: `Fix what holdMessage says, then run ${RESCHEDULE}.`,
  SITE_NOT_READY: `Fix what holdMessage says, then run ${RESCHEDULE}.`,
  ATTEMPTS_EXHAUSTED: `Check the release (${run("status")}), then run ${RESCHEDULE} to try again.`,
  TIME_PASSED_ON_ZONE_CHANGE: `Run ${RESCHEDULE} with a later time.`,
});

/** Things a schedule warns about without refusing. */
export const SCHEDULE_WARNINGS = Object.freeze({
  LINK_NOT_LIVE: "The page links to a page that is not live by then; the link publishes as plain text until it is.",
  TIME_SKIPPED: "The clocks skip that time, so the page publishes at the time the message names.",
  TIME_REPEATED: "That time happens twice; the page publishes the first time.",
  NEWER_DRAFT: "A newer draft is not part of this schedule.",
  STAGED_RELEASE_NEEDS_STAGING_AGAIN: "A release waiting on staging holds this page and must be staged again.",
  SITE_CANNOT_PUBLISH: "The site cannot publish now; the page is held at its time unless that is fixed.",
});

/** The next step for a refusal or hold code, naming the page when one is known. */
export function scheduleNextStep(code, page) {
  const step = SCHEDULE_REFUSALS[code] ?? SCHEDULE_HOLD_REASONS[code];
  return step === undefined || page === undefined ? step : step.replaceAll("<page>", page);
}

export const wireText = (value) => typeof value === "string" ? value : "";
/** A contract enum value in lower case without its prefix, or "" when it is not set. */
export const wireWord = (value, prefix) => {
  const word = wireText(value).replace(prefix, "").toLowerCase();
  return word === "unspecified" ? "" : word;
};
/** The fields that have a value. */
export const present = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ""));

const STATE_PREFIX = "PAGE_SCHEDULE_STATE_";

/** A wire `PageScheduleSummary`, or `undefined` for a page with no open schedule. */
export function normalizeScheduleSummary(value) {
  const state = wireWord(value?.state, STATE_PREFIX);
  if (!["scheduled", "publishing", "held"].includes(state)) return undefined;
  return {
    state,
    localTime: wireText(value.localTime),
    timeZone: wireText(value.timeZone),
    publishAtUtc: wireText(value.publishAt),
    ...(wireText(value.holdReason) === "" ? {} : { holdReason: value.holdReason, holdMessage: wireText(value.holdMessage) }),
  };
}

export function utcNotice(timeZone) {
  return timeZone === "UTC"
    ? {
      timeZoneNotice: "This site's time zone is UTC. Set it with "
        + `${run(`${VERB_SCHEDULE_DEFAULTS} --time-zone <Zone>`)}, such as America/Los_Angeles.`,
    }
    : {};
}

/** Now on the site's clock, as YYYY-MM-DDTHH:mm. */
export function localNow(timeZone, now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(now)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
