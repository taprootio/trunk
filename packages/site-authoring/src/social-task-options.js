// The options of `social`, `tasks` and `notify` (TR01631, TR01660). src/verb-options.js parses them.
import {
  VERB_NOTIFY,
  VERB_SOCIAL_CANCEL,
  VERB_SOCIAL_LIST,
  VERB_SOCIAL_SHOW,
  VERB_SOCIAL_SUBMIT,
  VERB_SOCIAL_UPDATE,
  VERB_TASKS_ADD,
  VERB_TASKS_COMPLETE,
  VERB_TASKS_DELETE,
  VERB_TASKS_LIST,
  VERB_TASKS_PAUSE,
  VERB_TASKS_POSTPONE,
  VERB_TASKS_RESUME,
  VERB_TASKS_SHOW,
  VERB_TASKS_START,
  VERB_TASKS_UPDATE,
} from "./constants.js";
import { isUuid } from "./content/vocabulary.js";
import { SiteAuthoringError } from "./errors.js";
import { SOCIAL_POST_STATES } from "./social-posts.js";

export const DEFAULT_POST_PAGE_SIZE = 5;
export const DEFAULT_TASK_PAGE_SIZE = 20;
const MAXIMUM_POST_PAGE_SIZE = 50;
const MAXIMUM_TASK_PAGE_SIZE = 100;
const REPEAT_UNITS = Object.freeze(["day", "week", "month"]);
const STATES = Object.keys(SOCIAL_POST_STATES);

// A post, a task's text and a start token can start with a hyphen, so these options take any next argument.
const plain = { anyStart: true };
const longText = { anyStart: true, longText: true };

const at = {
  ...plain,
  field: "at",
  value: "<YYYY-MM-DDTHH:mm>",
  help: "A date and a time. A date alone is refused.",
};
const timeZone = {
  ...plain,
  field: "timeZone",
  value: "<Zone>",
  help: "The IANA time zone of --at, such as America/New_York. The site's time zone when left out.",
};
const id = {
  ...plain,
  field: "createId",
  value: "<uuid>",
  help: "The new id. Left out, the command makes one and prints it. Give the same id to repeat a command whose answer was lost.",
};
const pageToken = {
  ...plain,
  field: "pageToken",
  value: "<token>",
  // The API's token has a line break between the sort value and the id (TR01665).
  lineFeed: true,
  help: "The nextPageToken of the page before, with the same filter. Pass it unchanged, as one argument; it has a line break.",
};
const startToken = {
  ...plain,
  field: "startToken",
  value: "<token>",
  help: "Required. The startToken that 'tasks start' printed.",
};
// The link card of a post (TR01667). Submit and update take the same options.
const linkOptions = {
  "--link": {
    // The API takes 2,048 characters, and one can be three bytes.
    ...plain, maximumBytes: 3 * 2_048, field: "link", value: "<url>",
    help: "The address of the link card. It is sent exactly as given.",
  },
  "--link-title": {
    ...plain, field: "linkTitle", value: "<text>",
    help: "The card's title. Needed for an address that is not a published page of the site.",
  },
  "--link-description": {
    ...longText, allowEmpty: true, field: "linkDescription", value: "<text>",
    help: "The card's description. An empty value gives none.",
  },
  "--link-image": { ...plain, field: "linkImageFile", value: "<path>", help: "Upload this image and put it on the card." },
  "--link-image-alt": {
    ...longText, allowEmpty: true, field: "linkImageAlt", value: "<text>",
    help: "Describe the card's image. An empty value gives no description.",
  },
};
const taskText = {
  "--title": { ...plain, field: "title", value: "<text>", help: "A short name." },
  "--instructions": { ...longText, field: "instructions", value: "<text>", help: "What to do." },
  "--instructions-file": {
    ...plain, field: "instructionsFile", value: "<path>", help: "Read the instructions from a UTF-8 text file instead.",
  },
  "--at": at,
  "--time-zone": timeZone,
  "--every": { ...plain, field: "every", value: "<n>", help: "Repeat the task after this many units. Needs --unit." },
  "--unit": { ...plain, field: "unit", value: "<day|week|month>", help: "The unit of --every." },
};

/** Each verb's options: the invocation field, the value placeholder and the help line. */
export const SOCIAL_TASK_VERB_OPTIONS = Object.freeze({
  [VERB_SOCIAL_SUBMIT]: {
    "--network": { ...plain, field: "network", value: "<network>", help: "Required. linkedin." },
    "--at": { ...at, help: `Required. ${at.help} The minutes are 00, 15, 30 or 45.` },
    "--time-zone": timeZone,
    "--text": { ...longText, field: "text", value: "<text>", help: "The post. Give this or --text-file." },
    "--text-file": { ...plain, field: "textFile", value: "<path>", help: "Read the post from a UTF-8 text file." },
    "--image": { ...plain, field: "imageFile", value: "<path>", help: "Upload this image and add it to the post." },
    "--image-alt": { ...longText, field: "imageAlt", value: "<text>", help: "Describe the image for people who cannot see it." },
    ...linkOptions,
    "--id": id,
  },
  [VERB_SOCIAL_UPDATE]: {
    "--text": { ...longText, field: "text", value: "<text>", help: "The new text. Give this or --text-file, not both." },
    "--text-file": { ...plain, field: "textFile", value: "<path>", help: "Read the new text from a UTF-8 text file." },
    "--at": { ...at, help: `The new time. ${at.help} The minutes are 00, 15, 30 or 45.` },
    "--time-zone": { ...timeZone, help: "The IANA time zone of the post's time. The post keeps its own when left out." },
    "--image": {
      ...plain, field: "imageFile", value: "<path>",
      help: "Upload this image, and add it or put it in place of the old one. Another image starts without a description. A dry run "
        + "does not upload it, so the command itself can still find that it is the same image.",
    },
    "--image-alt": {
      ...longText, allowEmpty: true, field: "imageAlt", value: "<text>",
      help: "The new description of the image. An empty value removes it.",
    },
    "--remove-image": { field: "removeImage", help: "Remove the image and its description. Not with --image or --image-alt." },
    ...linkOptions,
    "--remove-link": { field: "removeLink", help: "Remove the link card. Not with another link option." },
    "--remove-link-image": {
      field: "removeLinkImage", help: "Remove the card's image and its description. Not with --link-image or --link-image-alt.",
    },
    "--expected-version": {
      ...plain, field: "expectedVersion", value: "<token>",
      help: "Refuse the change if the post is not this version now, unless it already has the values that you ask for. It is the version that 'social show' prints. Always give it: "
        + "then the same command can be run again when its answer was lost.",
    },
  },
  [VERB_SOCIAL_LIST]: {
    "--state": { ...plain, field: "state", value: "<state>", help: `Only posts in this state: ${STATES.join(", ")}.` },
    "--page-size": {
      ...plain, field: "pageSize", value: "<n>",
      help: `Posts in this page, 1 to ${MAXIMUM_POST_PAGE_SIZE} (default ${DEFAULT_POST_PAGE_SIZE}).`,
    },
    "--page-token": pageToken,
  },
  [VERB_NOTIFY]: {
    "--title": { ...plain, field: "title", value: "<text>", help: "Required. The title, on one line." },
    "--text": { ...longText, field: "text", value: "<text>", help: "The message. Give this or --text-file." },
    "--text-file": { ...plain, field: "textFile", value: "<path>", help: "Read the message from a UTF-8 text file." },
  },
  [VERB_TASKS_LIST]: {
    "--due": { field: "due", help: "Only tasks that can be started now." },
    "--page-size": {
      ...plain, field: "pageSize", value: "<n>",
      help: `Tasks in this page, 1 to ${MAXIMUM_TASK_PAGE_SIZE} (default ${DEFAULT_TASK_PAGE_SIZE}).`,
    },
    "--page-token": pageToken,
  },
  [VERB_TASKS_ADD]: { ...taskText, "--id": id },
  [VERB_TASKS_UPDATE]: {
    ...taskText,
    "--time-zone": { ...timeZone, help: "The IANA time zone of the task's time. The task keeps its own when left out." },
    "--no-repeat": { field: "noRepeat", help: "Make it a one-time task, at its next time or at --at. Not with --every or --unit." },
  },
  [VERB_TASKS_COMPLETE]: {
    "--token": startToken,
    "--failed": {
      field: "failed",
      help: "Say that the task cannot be done. It ends a one-time task for good, and moves a repeating task to its next time. "
        + "When the work can be done later, use 'tasks postpone'.",
    },
  },
  [VERB_TASKS_POSTPONE]: {
    "--token": startToken,
    "--until": {
      ...plain, field: "until", value: at.value,
      help: "When the task is due again, on the clock of the task's timeZone: 15 minutes to 30 days from now. With neither this nor --tomorrow, 15 minutes.",
    },
    "--tomorrow": {
      field: "tomorrow",
      help: "Make it due at the time of day that add or update last set, on the next day, or 15 minutes from now if that is later. "
        + "A repeating task still uses its next normal time if that comes first. Not with --until.",
    },
  },
});

const usage = (code, message, option) => new SiteAuthoringError(code, message, { field: option, exitCode: 2 });

function requireOption(value, option) {
  if (value === undefined) throw usage("cli.option_required", `This command needs --${option}.`, option);
}

function requireOneOf(value, values, option) {
  if (value !== undefined && !values.includes(value)) {
    throw usage("cli.option_value", `--${option} is one of: ${values.join(", ")}.`, option);
  }
}

function requireOneSource(text, file, option, needed) {
  if (text !== undefined && file !== undefined) {
    throw usage("cli.option_conflict", `Give --${option} or --${option}-file, not both.`, option);
  }
  if (needed && text === undefined && file === undefined) {
    throw usage("cli.option_required", `This command needs --${option} or --${option}-file.`, option);
  }
}

function checkTime(value, option) {
  if (value !== undefined && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(value)) {
    throw usage("cli.option_value", `--${option} needs a date and a time, as YYYY-MM-DDTHH:mm.`, option);
  }
}

function checkCreateId(values) {
  if (values.createId === undefined) return;
  values.createId = values.createId.toLowerCase();
  if (!isUuid(values.createId)) throw usage("cli.option_value", "--id needs a UUID.", "id");
}

function toNumber(values, field, option, maximum) {
  if (values[field] === undefined) return;
  const number = /^[1-9]\d{0,8}$/u.test(values[field]) ? Number(values[field]) : 0;
  if (number < 1 || number > maximum) {
    const range = maximum === undefined ? "a whole number, 1 or more" : `a number from 1 to ${maximum}`;
    throw usage("cli.option_value", `--${option} needs ${range}.`, option);
  }
  values[field] = number;
}

function checkRepeat(values) {
  if ((values.every === undefined) !== (values.unit === undefined)) {
    throw usage("cli.option_required", "Give --every and --unit together.", values.every === undefined ? "every" : "unit");
  }
  requireOneOf(values.unit, REPEAT_UNITS, "unit");
  // The API owns the largest number.
  toNumber(values, "every", "every");
}

const requireId = (_values, ids) => {
  if (ids.length !== 1 || !isUuid(ids[0])) throw usage("cli.id_invalid", "Name exactly one id, a UUID in lower case.", "id");
};

const LINK_DETAILS = ["linkTitle", "linkDescription", "linkImageFile", "linkImageAlt"];
const POST_CHANGES = [
  "text", "textFile", "at", "timeZone", "imageFile", "imageAlt", "removeImage", "link", ...LINK_DETAILS, "removeLink", "removeLinkImage",
];
/** A removal, the options that contradict it, and what to say. */
const REMOVALS = [
  ["removeImage", "remove-image", ["imageFile", "imageAlt"], "Give --remove-image, or --image and --image-alt, not both."],
  ["removeLink", "remove-link", ["link", ...LINK_DETAILS, "removeLinkImage"], "Give --remove-link without any other link option."],
  [
    "removeLinkImage", "remove-link-image", ["linkImageFile", "linkImageAlt"],
    "Give --remove-link-image, or --link-image and --link-image-alt, not both.",
  ],
];

function checkRemovals(values) {
  for (const [removal, option, others, message] of REMOVALS) {
    if (values[removal] && others.some((field) => values[field] !== undefined)) throw usage("cli.option_conflict", message, option);
  }
}

function checkPostChange(values, ids) {
  requireId(values, ids);
  if (POST_CHANGES.every((field) => values[field] === undefined)) {
    throw usage("cli.option_required", "Say what to change. See 'social update --help'.");
  }
  checkTime(values.at, "at");
  requireOneSource(values.text, values.textFile, "text", false);
  checkRemovals(values);
}

/** What each verb requires of its options, before any request. */
export const SOCIAL_TASK_CHECKS = Object.freeze({
  [VERB_SOCIAL_SUBMIT]: (values) => {
    requireOption(values.network, "network");
    requireOption(values.at, "at");
    checkTime(values.at, "at");
    requireOneSource(values.text, values.textFile, "text", true);
    if (values.imageAlt !== undefined) requireOption(values.imageFile, "image");
    if (LINK_DETAILS.some((field) => values[field] !== undefined)) requireOption(values.link, "link");
    checkCreateId(values);
  },
  [VERB_SOCIAL_UPDATE]: checkPostChange,
  [VERB_NOTIFY]: (values) => {
    requireOption(values.title, "title");
    requireOneSource(values.text, values.textFile, "text", true);
  },
  [VERB_SOCIAL_LIST]: (values) => {
    requireOneOf(values.state, STATES, "state");
    toNumber(values, "pageSize", "page-size", MAXIMUM_POST_PAGE_SIZE);
  },
  [VERB_TASKS_LIST]: (values) => toNumber(values, "pageSize", "page-size", MAXIMUM_TASK_PAGE_SIZE),
  [VERB_TASKS_ADD]: (values) => {
    requireOption(values.title, "title");
    requireOption(values.at, "at");
    checkTime(values.at, "at");
    requireOneSource(values.instructions, values.instructionsFile, "instructions", true);
    checkRepeat(values);
    checkCreateId(values);
  },
  [VERB_TASKS_UPDATE]: (values, ids) => {
    requireId(values, ids);
    if (Object.keys(values).length === 0) throw usage("cli.option_required", "Say what to change. See 'tasks update --help'.");
    checkTime(values.at, "at");
    requireOneSource(values.instructions, values.instructionsFile, "instructions", false);
    if (values.noRepeat && (values.every !== undefined || values.unit !== undefined)) {
      throw usage("cli.option_conflict", "Give --no-repeat, or --every with --unit, not both.", "no-repeat");
    }
    checkRepeat(values);
  },
  [VERB_TASKS_COMPLETE]: (values, ids) => {
    requireId(values, ids);
    requireOption(values.startToken, "token");
  },
  [VERB_TASKS_POSTPONE]: (values, ids) => {
    requireId(values, ids);
    requireOption(values.startToken, "token");
    if (values.tomorrow && values.until !== undefined) {
      throw usage("cli.option_conflict", "Give --until or --tomorrow, not both.", "tomorrow");
    }
    checkTime(values.until, "until");
  },
  ...Object.fromEntries(
    [VERB_SOCIAL_SHOW, VERB_SOCIAL_CANCEL, VERB_TASKS_SHOW, VERB_TASKS_START, VERB_TASKS_PAUSE, VERB_TASKS_RESUME, VERB_TASKS_DELETE]
      .map((verb) => [verb, requireId]),
  ),
});
