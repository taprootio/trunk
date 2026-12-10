import {
  changelogCommandSince,
  CLI_UPGRADE_COMMAND,
  CLI_UPGRADE_REFUSAL_FIELD,
  CLI_VERSION,
  REFUSAL_CLI_OUTDATED,
} from "./constants.js";
import { SiteAuthoringError } from "./errors.js";

/**
 * Whether this CLI is still the release Taproot accepts (TR00703).
 *
 * **The server is the authority, and this is its mirror.** Taproot refuses a
 * CLI that is behind the latest published release at sign-in and at token
 * exchange, so every online verb already gets a definitive answer without any
 * of this. What this file is for is the case where there is no request to be
 * refused: `help`, `validate` (unless `--site`), and `whoami` run entirely offline, and an agent
 * that keeps authoring against a contract that has moved will happily spend a
 * whole session validating documents the site can no longer accept.
 *
 * So the exchange returns the latest version, the CLI records it beside the
 * sign-in, and the offline verbs refuse against that recording. A recording is
 * weaker evidence than a refusal, and the rules here follow from that: nothing
 * recorded means proceed (a clean machine can still validate a fixture), an
 * unreadable or malformed recording means proceed, and only a value this side
 * can actually parse and compare is allowed to stop anything.
 */

// Exactly the shape `release/trunk/public-repo/scripts/npm-release-guard.mjs`
// admits to npm, and exactly the shape the API's `SiteAuthoringCliRelease`
// parses: three numeric components with no leading zeroes, plus optional
// dot-separated prerelease identifiers. Build metadata is deliberately absent —
// no version this project publishes carries any.
const SEMANTIC_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;

// A version string is a handful of characters. Anything longer is not one, and
// bounding it before the regex keeps a hostile response from spending time here.
const MAXIMUM_VERSION_LENGTH = 64;

const NUMERIC_IDENTIFIER = /^\d+$/u;

/**
 * Parses a version into what precedence needs, or returns `undefined`. A
 * leading zero on a numeric prerelease identifier is invalid, exactly as the
 * release guard treats it.
 */
export function parseCliVersion(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAXIMUM_VERSION_LENGTH) {
    return undefined;
  }
  const match = SEMANTIC_VERSION.exec(value);
  if (!match) return undefined;
  const prerelease = match[4] === undefined ? [] : match[4].split(".");
  if (prerelease.some((part) => NUMERIC_IDENTIFIER.test(part) && part.length > 1 && part.startsWith("0"))) {
    return undefined;
  }
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease };
}

function comparePrereleaseIdentifier(left, right) {
  if (left === right) return 0;
  const leftNumeric = NUMERIC_IDENTIFIER.test(left);
  const rightNumeric = NUMERIC_IDENTIFIER.test(right);
  if (leftNumeric && rightNumeric) {
    // Digit-only with no leading zero, so length then lexicographic order is
    // numeric order at any magnitude — the same rule the API applies, where a
    // fixed-width parse would lose precision or overflow.
    if (left.length !== right.length) return left.length < right.length ? -1 : 1;
    return left < right ? -1 : 1;
  }
  // A numeric identifier always has lower precedence than an alphanumeric one.
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  return left < right ? -1 : 1;
}

/**
 * Semantic-version precedence, or `undefined` when either side is unparseable.
 * Not string order: `0.10.0` is above `0.9.0`, and a prerelease is below the
 * release it leads to, so `0.4.0-rc.1` is behind `0.4.0`.
 */
export function compareCliVersions(leftVersion, rightVersion) {
  const left = parseCliVersion(leftVersion);
  const right = parseCliVersion(rightVersion);
  if (left === undefined || right === undefined) return undefined;
  for (let index = 0; index < left.core.length; index += 1) {
    if (left.core[index] !== right.core[index]) return left.core[index] < right.core[index] ? -1 : 1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    if (left.prerelease.length === right.prerelease.length) return 0;
    return left.prerelease.length === 0 ? 1 : -1;
  }
  const shared = Math.min(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < shared; index += 1) {
    const comparison = comparePrereleaseIdentifier(left.prerelease[index], right.prerelease[index]);
    if (comparison !== 0) return comparison;
  }
  if (left.prerelease.length === right.prerelease.length) return 0;
  return left.prerelease.length < right.prerelease.length ? -1 : 1;
}

/**
 * A latest-version value from the wire, kept only if this side can compare it.
 *
 * Read strictly and dropped silently on anything else. The value drives an
 * advisory local gate, so a server that predates the field, or one that sends
 * something this parser does not understand, must leave the CLI working rather
 * than refusing offline work it cannot justify.
 */
export function normalizeLatestCliVersion(value) {
  return parseCliVersion(value) === undefined ? undefined : value;
}

/**
 * Whether {@link CLI_VERSION} is strictly behind a recorded latest. Anything
 * unparseable on either side is not behind: an answer this side cannot compute
 * is not evidence.
 */
export function isBehindLatest(latestVersion, currentVersion = CLI_VERSION) {
  const comparison = compareCliVersions(currentVersion, latestVersion);
  return comparison !== undefined && comparison < 0;
}

/**
 * The CLI release that publishes the page Person fields (`structuredDataPerson`, a free-form page's
 * `displayAuthor`) and a site author's `sameAs` (TR01465). The API reports it as the latest CLI release once it
 * rolls out (`SiteAuthoringCliRelease.LatestVersion`), so a sign-in exchange that reports an older one came from a
 * Taproot that would accept these requests and ignore the new fields. Never compared with {@link CLI_VERSION}: a
 * later CLI talking to a Taproot that already has the fields must not refuse.
 */
export const PAGE_PERSON_FIELDS_RELEASE = "0.66.0";

/**
 * The CLI release that publishes a folder's `cardContext`, the card colors its pages take (TR01474). Used like
 * {@link PAGE_PERSON_FIELDS_RELEASE}, and not compared with {@link CLI_VERSION} either: the release that ships
 * these fields is cut separately, so a test that asserted it was not ahead of this CLI would fail until then.
 */
export const FOLDER_CARD_CONTEXT_RELEASE = "0.68.0";

/** The release that accepts inline footer link groups and hashes their layout (TR01481). */
export const FOOTER_GROUP_LAYOUT_RELEASE = "0.69.0";

/**
 * Whether the latest release Taproot reported at sign-in predates `release`. Nothing reported (a
 * `TAPROOT_SITE_KEY` run never exchanges) or a value this side cannot compare is not evidence, so the CLI sends as
 * today. The one owner of this comparison.
 */
function taprootLacksRelease(reportedLatestVersion, release) {
  const comparison = compareCliVersions(reportedLatestVersion, release);
  return comparison !== undefined && comparison < 0;
}

/** Whether Taproot has not yet rolled out the release that accepts the page Person fields. */
export function taprootLacksPagePersonFields(reportedLatestVersion) {
  return taprootLacksRelease(reportedLatestVersion, PAGE_PERSON_FIELDS_RELEASE);
}

/** Whether Taproot has not yet rolled out the release that accepts a folder's card colors (TR01474). */
export function taprootLacksFolderCardContext(reportedLatestVersion) {
  return taprootLacksRelease(reportedLatestVersion, FOLDER_CARD_CONTEXT_RELEASE);
}

/** Whether Taproot still uses the footer hash from before link group layouts. */
export function taprootLacksFooterGroupLayout(reportedLatestVersion) {
  return taprootLacksRelease(reportedLatestVersion, FOOTER_GROUP_LAYOUT_RELEASE);
}

/**
 * The refusal for a write that would send a field this Taproot has not rolled out yet. Not `cli.outdated`: that
 * means this CLI is behind and says to upgrade it, while here the CLI is fine and the Taproot is not, so the fix is
 * to retry after the rollout. Raised before the first write, so nothing is half-written.
 *
 * `fields` are the wire names being refused, in order; the first is the error's `field`. `detail` says what the
 * run would have sent. `release` is the first CLI release that goes with these fields.
 */
export function taprootOutdatedError(fields, detail, reportedVersion, release = PAGE_PERSON_FIELDS_RELEASE) {
  return new SiteAuthoringError(
    "cli.taproot_outdated",
    `This Taproot has not yet rolled out the release that accepts ${fields.join(" and ")}: its sign-in exchange `
      + `reported ${reportedVersion} as the latest CLI release, and ${release} is the first that `
      // The recovery comes before `detail`, which can list long page paths and be cut at the diagnostic limit.
      + "goes with these fields, so this CLI does not send them to it. Nothing was sent. Retry after "
      + `the rollout. ${detail}`,
    { field: fields[0] },
  );
}

/**
 * The offline refusal.
 *
 * It classifies as `cli_outdated` and carries the server's own field name
 * rather than CLI-local labels, because an agent branching on `refusal` or
 * `field` should not have to know whether the answer came from Taproot or from
 * the recording of Taproot's last answer — the remedy is identical. The `code`
 * is what says it was raised here: `cli.outdated` rather than
 * `api.request_rejected`.
 */
class CliOutdatedError extends SiteAuthoringError {
  constructor(code, message, options, latestVersion) {
    super(code, message, options);
    this.latestVersion = latestVersion;
  }

  refusalKind() {
    return REFUSAL_CLI_OUTDATED;
  }
}

/**
 * The offline refusal, worded to match what the server says on the wire so an
 * operator meeting it either way reads the same instruction.
 */
export function cliOutdatedError(latestVersion) {
  return new CliOutdatedError(
    "cli.outdated",
    `This CLI is version ${CLI_VERSION}, and the last Taproot sign-in exchange reported ${latestVersion} as the `
      + "latest published release. Taproot accepts only the latest, so every online verb is refused until this "
      + `package is upgraded. Upgrade with: ${CLI_UPGRADE_COMMAND}. If ${latestVersion} was published in the last `
      + "few minutes, npm may not serve it yet — wait a moment and retry the upgrade. Once upgraded, run "
      + `'${changelogCommandSince(CLI_VERSION)}' to see what changed.`,
    { field: CLI_UPGRADE_REFUSAL_FIELD },
    latestVersion,
  );
}
