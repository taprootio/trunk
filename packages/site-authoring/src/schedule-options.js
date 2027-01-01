// The options of the scheduling commands (TR01623). src/verb-options.js parses them.
import { CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS } from "./capabilities.js";
import {
  VERB_APPROVE,
  VERB_PAGES_META_SET,
  VERB_PREVIEW_PAGE,
  VERB_SCHEDULE_CANCEL,
  VERB_SCHEDULE_DEFAULTS,
  VERB_SCHEDULE_SET,
} from "./constants.js";
import { SiteAuthoringError } from "./errors.js";

const expectedVersion = {
  field: "expectedVersion",
  value: "<token>",
  help: "Refuse any other version than the one with this versionToken (from --dry-run). One page only.",
};

/** Each verb's extra options: the invocation field, the value placeholder and the help line. */
export const SCHEDULE_VERB_OPTIONS = Object.freeze({
  [VERB_SCHEDULE_SET]: {
    "--at": {
      field: "publishAt",
      value: "<date[Ttime]>",
      help: "Required. YYYY-MM-DD or YYYY-MM-DDTHH:mm on the site's clock; a date alone uses the default publish time.",
    },
    "--expected-version": expectedVersion,
  },
  [VERB_SCHEDULE_DEFAULTS]: {
    "--time": { field: "defaultPublishTime", value: "<HH:mm>", help: "The time a date without one publishes at." },
    "--time-zone": {
      field: "timeZone",
      value: "<Zone>",
      help: "The site's IANA time zone, such as America/Los_Angeles. Waiting schedules keep their local time.",
    },
  },
  [VERB_APPROVE]: {
    "--publish-at": {
      field: "publishAt",
      value: "<date[Ttime]>",
      help: "Approve and schedule each named page for this time on the site's clock, instead of the next release.",
    },
    "--expected-version": { ...expectedVersion, help: `With --publish-at. ${expectedVersion.help}` },
    "--dry-run": {
      field: "dryRun",
      help: "With --publish-at. Report each page's time, versionToken and warnings without changing anything.",
    },
  },
  [VERB_PREVIEW_PAGE]: {
    "--approved": {
      field: "useApprovedVersion",
      help: "Preview the approved version when a newer draft exists; refused for a page with none.",
    },
  },
  [VERB_PAGES_META_SET]: {
    "--publish-at": {
      field: "metaPublishAt",
      value: "<date[Ttime]>",
      allowEmpty: true,
      help: "The page's requested publish time; '' clears it. It never schedules.",
    },
    "--share-image": {
      field: "metaShareImage",
      value: "<imageId>",
      allowEmpty: true,
      help: "Free-form .pm.json pages only: the library image link previews use; '' clears it.",
    },
  },
});

const usage = (code, message, field) => new SiteAuthoringError(code, message, { field, exitCode: 2 });

/** What each verb requires of its options. */
export const SCHEDULE_CHECKS = Object.freeze({
  [VERB_SCHEDULE_SET]: (values, pages) => {
    if (values.publishAt === undefined) throw usage("schedule.at_required", "schedule set needs --at <date[Ttime]>.", "at");
    requirePages(VERB_SCHEDULE_SET, values, pages);
  },
  [VERB_SCHEDULE_CANCEL]: (values, pages) => requirePages(VERB_SCHEDULE_CANCEL, values, pages),
  [VERB_APPROVE]: (values, pages) => {
    if (values.publishAt !== undefined) {
      requirePages("approve --publish-at", values, pages);
      // Approving a page at a time also schedules it, which needs the permission to deploy.
      return { capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS] };
    }
    if (values.expectedVersion !== undefined || values.dryRun !== undefined) {
      throw usage("approve.publish_at_required", "--expected-version and --dry-run apply only with --publish-at.", "publish-at");
    }
    return undefined;
  },
});

function requirePages(command, values, pages) {
  if (pages.length === 0) throw usage("schedule.page_required", `${command} needs at least one page path.`, "pages");
  if (values.expectedVersion !== undefined && pages.length > 1) {
    throw usage("schedule.expected_version_pages", "--expected-version names one version, so name one page.", "expected-version");
  }
}
