// The options that belong to one group of commands, parsed apart from the shared option loop (TR01623, TR01631).
import { hasAsciiControl, SiteAuthoringError } from "./errors.js";
import { MAXIMUM_TEXT_FILE_BYTES } from "./option-files.js";
import { SCHEDULE_CHECKS, SCHEDULE_VERB_OPTIONS } from "./schedule-options.js";
import { SOCIAL_TASK_CHECKS, SOCIAL_TASK_VERB_OPTIONS } from "./social-task-options.js";

const MAXIMUM_VALUE_BYTES = 2 * 1024;
const SHARED_FLAGS = Object.freeze(["--dry-run", "--quiet", "--help", "--version", "--config"]);

const VERB_OPTIONS = Object.freeze({ ...SCHEDULE_VERB_OPTIONS, ...SOCIAL_TASK_VERB_OPTIONS });
const VERB_CHECKS = Object.freeze({ ...SCHEDULE_CHECKS, ...SOCIAL_TASK_CHECKS });

const optionsOf = (verbName) => Object.hasOwn(VERB_OPTIONS, verbName) ? VERB_OPTIONS[verbName] : {};
const usage = (code, message, field) => new SiteAuthoringError(code, message, { field, exitCode: 2 });

/** Whether the next argument is another option, which means that this one's value is missing. */
const isOption = (value, spec, options) =>
  spec.anyStart ? Object.hasOwn(options, value) || SHARED_FLAGS.includes(value) : value.startsWith("--");

const fits = (value, spec) => spec.longText
  ? Buffer.byteLength(value, "utf8") <= MAXIMUM_TEXT_FILE_BYTES
  : Buffer.byteLength(value, "utf8") <= (spec.maximumBytes ?? MAXIMUM_VALUE_BYTES)
    // An option with lineFeed may have line feeds, but no other control character (TR01665).
    && !hasAsciiControl(spec.lineFeed ? value.replaceAll("\n", "") : value);

function optionValue(option, spec, value, options) {
  if (spec.value === undefined) return true;
  const usable = typeof value === "string" && (value !== "" || spec.allowEmpty === true) && !isOption(value, spec, options)
    && fits(value, spec);
  if (!usable) throw usage("cli.option_value", `${option} requires exactly one printable value.`, option.slice(2));
  return value;
}

/** Takes this verb's own options out of the arguments. */
export function takeVerbOptions(verbName, arguments_) {
  const options = optionsOf(verbName);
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
    values[spec.field] = optionValue(argument, spec, arguments_[index + 1], options);
    if (spec.value !== undefined) index += 1;
  }
  return { rest, values };
}

/** The parsed command with its own options checked and attached. A check may return fields that replace parsed ones. */
export function applyVerbOptions(verbName, values, parsed) {
  const replaced = VERB_CHECKS[verbName]?.(values, parsed.positionals?.values ?? []);
  const { dryRun, ...optionFields } = values;
  return { ...parsed, ...(dryRun === undefined ? {} : { dryRun }), ...replaced, optionFields };
}

/** The lines `--help` adds for a verb's own options. */
export function verbOptionHelp(verbName) {
  return Object.entries(optionsOf(verbName))
    .map(([option, { value, help }]) => `\n  ${value === undefined ? option : `${option} ${value}`}\n      ${help}`)
    .join("");
}
