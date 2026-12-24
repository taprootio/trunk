// The options of the scheduling commands (TR01623), parsed apart from the shared option loop.
import { CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS } from "./capabilities.js";
import {
  VERB_APPROVE,
  VERB_PAGES_META_SET,
  VERB_PREVIEW_PAGE,
  VERB_SCHEDULE_CANCEL,
  VERB_SCHEDULE_DEFAULTS,
  VERB_SCHEDULE_SET,
} from "./constants.js";
import { hasAsciiControl, SiteAuthoringError } from "./errors.js";

const MAXIMUM_VALUE_BYTES = 2 * 1024;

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
  },
});

const usage = (code, message, field) => new SiteAuthoringError(code, message, { field, exitCode: 2 });

function optionValue(option, spec, value) {
  if (spec.value === undefined) return true;
  const usable = typeof value === "string" && (value !== "" || spec.allowEmpty === true) && !value.startsWith("--")
    && Buffer.byteLength(value, "utf8") <= MAXIMUM_VALUE_BYTES && !hasAsciiControl(value);
  if (!usable) throw usage("cli.option_value", `${option} requires exactly one printable value.`, option.slice(2));
  return value;
}

/** Takes this verb's scheduling options out of the arguments. */
export function takeScheduleOptions(verbName, arguments_) {
  const options = Object.hasOwn(SCHEDULE_VERB_OPTIONS, verbName) ? SCHEDULE_VERB_OPTIONS[verbName] : {};
  const rest = [];
  const values = {};
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (!Object.hasOwn(options, argument)) {
      rest.push(argument);
      continue;
    }
    const spec = options[argument];
    if (Object.hasOwn(values, spec.field)) throw usage("cli.duplicate_option", `${argument} may be supplied only once.`);
    values[spec.field] = optionValue(argument, spec, arguments_[index + 1]);
    if (spec.value !== undefined) index += 1;
  }
  return { rest, values };
}

const CHECKS = Object.freeze({
  [VERB_SCHEDULE_SET]: (values, pages) => {
    if (values.publishAt === undefined) throw usage("schedule.at_required", "schedule set needs --at <date[Ttime]>.", "at");
    requirePages(VERB_SCHEDULE_SET, values, pages);
  },
  [VERB_SCHEDULE_CANCEL]: (values, pages) => requirePages(VERB_SCHEDULE_CANCEL, values, pages),
  [VERB_APPROVE]: (values, pages) => {
    if (values.publishAt !== undefined) requirePages("approve --publish-at", values, pages);
    else if (values.expectedVersion !== undefined || values.dryRun !== undefined) {
      throw usage("approve.publish_at_required", "--expected-version and --dry-run apply only with --publish-at.", "publish-at");
    }
  },
});

function requirePages(command, values, pages) {
  if (pages.length === 0) throw usage("schedule.page_required", `${command} needs at least one page path.`, "pages");
  if (values.expectedVersion !== undefined && pages.length > 1) {
    throw usage("schedule.expected_version_pages", "--expected-version names one version, so name one page.", "expected-version");
  }
}

/** The parsed command with its scheduling options checked and attached. */
export function applyScheduleOptions(verbName, values, parsed) {
  CHECKS[verbName]?.(values, parsed.positionals?.values ?? []);
  const { dryRun, ...scheduleFields } = values;
  return {
    ...parsed,
    ...(dryRun === undefined ? {} : { dryRun }),
    // Approving a page at a time also schedules it, which needs the permission to deploy.
    ...(verbName === VERB_APPROVE && values.publishAt !== undefined
      ? { capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS] }
      : {}),
    scheduleFields,
  };
}

/** The lines `--help` adds for a verb's scheduling options. */
export function scheduleOptionHelp(verbName) {
  return Object.entries(Object.hasOwn(SCHEDULE_VERB_OPTIONS, verbName) ? SCHEDULE_VERB_OPTIONS[verbName] : {})
    .map(([option, { value, help }]) => `\n  ${value === undefined ? option : `${option} ${value}`}\n      ${help}`)
    .join("");
}
