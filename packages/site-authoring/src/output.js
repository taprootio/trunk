import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open } from "node:fs/promises";

import {
  changelogCommandSince,
  CLI_BINARY_NAME,
  CLI_NAME,
  CLI_VERSION,
  GITHUB_OUTPUT_KEY_PREFIX,
  GITHUB_OUTPUT_RESULT_KEY,
  LIMITS,
  REFUSAL_CLI_OUTDATED,
  REFUSAL_UNCLASSIFIED,
  RESULT_SCHEMA_VERSION,
} from "./constants.js";
import {
  hasAsciiControl,
  normalizePreviewDiagnostic,
  normalizePreviewRecoveries,
  normalizePreviewRecovery,
  sanitizeDiagnostic,
  SiteAuthoringError,
} from "./errors.js";
import { problemsWithinBudget } from "./problems.js";

const SAFE_SCALAR = /^[a-z][a-z0-9]*(?: [a-z][a-z0-9]*)?$/u;
const MAXIMUM_OUTPUT_PATH_LENGTH = 4_096;

function projectFieldFailure(error, fields) {
  if (error.field) fields.field = error.field;
  if (error.code === "theme.setting_invalid" || error.code === "forms.file_invalid") fields.message = sanitizeDiagnostic(error.message);
}

function projectRecovery(error, fields) {
  if (error.recovery) fields.recovery = error.recovery;
  const previewDiagnostic = normalizePreviewDiagnostic(error.previewDiagnostic);
  if (previewDiagnostic) fields.diagnostic = previewDiagnostic;
  const previewRecovery = normalizePreviewRecovery(error.previewRecovery);
  if (previewRecovery) fields.preview = previewRecovery;
  const previewRecoveries = normalizePreviewRecoveries(error.previewRecoveries);
  if (previewRecoveries) fields.previews = previewRecoveries;
}

/**
 * The machine-readable failure. `refusal` is present only when the API
 * classified the rejection, because "unclassified" tells a caller nothing it
 * could not read from `status`.
 */
export function failureResult(error) {
  const result = {
    schemaVersion: RESULT_SCHEMA_VERSION,
    ok: false,
    cli: { name: CLI_NAME, version: CLI_VERSION },
    error: { code: error.code },
  };
  projectFieldFailure(error, result.error);
  // The site's reason for a refused field, so an agent reading only JSON learns what to change (TR01433).
  if (typeof error.reason === "string" && error.reason !== "") result.error.reason = error.reason;
  if (error.nextStep) result.error.nextStep = error.nextStep;
  if (error.stageAgainReason) result.error.stageAgainReason = error.stageAgainReason;
  if (error.rule) result.error.rule = error.rule;
  if (error.details?.length) result.error.details = error.details;
  if (error.status) result.error.status = error.status;
  if (Array.isArray(error.alternatives) && error.alternatives.length > 0) {
    result.error.alternatives = error.alternatives;
  }
  if (Array.isArray(error.completedWrites) && error.completedWrites.length > 0) {
    result.error.completedWrites = error.completedWrites;
  }
  // Three states, and an agent acts differently on each. Absent: the two
  // documents were never compared, because this workspace kept no copy of the
  // site's previous version. Empty: they were compared and the body is
  // identical, so the change that raised the conflict is in the page's title,
  // path, or description. Non-empty: the JSON paths at which they differ.
  // Suppressing the empty array would collapse the first two into one.
  if (Array.isArray(error.differences)) {
    result.error.differences = error.differences;
  }
  if (Array.isArray(error.problems) && error.problems.length > 0) {
    const problems = problemsWithinBudget(error.problems);
    const count = Math.max(error.problemCount ?? 0, error.problems.length);
    result.error.problems = problems;
    result.error.problemCount = count;
    if (problems.length < count) result.error.problemsTruncated = true;
  }
  projectRecovery(error, result.error);
  const refusal = typeof error.refusalKind === "function" ? error.refusalKind() : undefined;
  if (typeof refusal === "string" && refusal !== REFUSAL_UNCLASSIFIED) result.error.refusal = refusal;
  if (refusal === REFUSAL_CLI_OUTDATED) {
    const latestVersion = typeof error.latestCliVersion === "function" ? error.latestCliVersion() : error.latestVersion;
    if (typeof latestVersion === "string") result.error.latestVersion = latestVersion;
    // What to run once the upgrade is done, so the agent need not diff the help topics.
    result.error.changelogCommand = changelogCommandSince(CLI_VERSION);
  }
  return result;
}

function requireBoundedJson(result, maximumBytes = LIMITS.githubOutputBytes) {
  if (result === null || typeof result !== "object" || Array.isArray(result)) {
    throw new SiteAuthoringError("output.result_invalid", "A verb returned something other than a result object.");
  }
  const json = JSON.stringify(result);
  if (typeof json !== "string") {
    throw new SiteAuthoringError("output.result_invalid", "A verb returned a result that cannot be serialized.");
  }
  if (Buffer.byteLength(json, "utf8") > maximumBytes) {
    throw new SiteAuthoringError("output.too_large", "The machine-readable result exceeded its output bound.");
  }
  return json;
}

function githubDelimiter(json) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const delimiter = `${GITHUB_OUTPUT_KEY_PREFIX}_${randomBytes(16).toString("hex")}`;
    if (!json.includes(delimiter)) return delimiter;
  }
  throw new SiteAuthoringError(
    "output.delimiter",
    "Could not construct a collision-resistant GitHub Actions output delimiter.",
  );
}

export async function appendInspectedGithubOutput(outputPath, stats, contents) {
  let handle;
  try {
    handle = await open(
      outputPath,
      fsConstants.O_WRONLY
        | fsConstants.O_APPEND
        | (fsConstants.O_NOFOLLOW ?? 0)
        | (fsConstants.O_NONBLOCK ?? 0),
    );
    const openedStats = await handle.stat({ bigint: true });
    if (
      !openedStats.isFile()
      || openedStats.dev !== stats.dev
      || openedStats.ino !== stats.ino
    ) {
      throw new SiteAuthoringError("output.github_changed", "GITHUB_OUTPUT changed while it was being opened.");
    }
    await handle.appendFile(contents, { encoding: "utf8" });
  } catch (error) {
    if (error instanceof SiteAuthoringError) throw error;
    throw new SiteAuthoringError("output.github_write", "Could not append the machine-readable GitHub Actions output.");
  } finally {
    await handle?.close().catch(() => {});
  }
}

function removePrivateAddresses(safeResult) {
  for (const post of [safeResult.post, safeResult.previous]) {
    delete post?.imageUrl;
    delete post?.link?.imageUrl;
  }
  if (safeResult.verb === "preview page") {
    delete safeResult.url;
    for (const preview of safeResult.previews ?? []) delete preview.url;
    if (safeResult.structuredData !== undefined
      && Buffer.byteLength(JSON.stringify(safeResult), "utf8") > LIMITS.githubOutputBytes) {
      delete safeResult.structuredData;
      safeResult.structuredDataAvailableOnStdout = true;
    }
  }
}

export async function writeGithubActionsOutput(outputPath, result) {
  if (
    typeof outputPath !== "string"
    || outputPath.length === 0
    || outputPath.length > MAXIMUM_OUTPUT_PATH_LENGTH
    || hasAsciiControl(outputPath)
  ) {
    throw new SiteAuthoringError("output.github_path", "GITHUB_OUTPUT is not a valid output-file path.");
  }
  let stats;
  try {
    stats = await lstat(outputPath, { bigint: true });
  } catch {
    throw new SiteAuthoringError(
      "output.github_missing",
      "GITHUB_OUTPUT does not name an existing Actions output file.",
    );
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new SiteAuthoringError(
      "output.github_invalid",
      "GITHUB_OUTPUT must be a regular file, not a link or directory.",
    );
  }
  // Browser handoffs are bearer capabilities, never workflow outputs.
  const safeResult = structuredClone(result);
  removePrivateAddresses(safeResult);
  if (safeResult.stagingPreview) delete safeResult.stagingPreview.url;
  if (["media images list", "media images get", "media images describe"].includes(safeResult.verb)) {
    const images = safeResult.image ? [safeResult.image] : safeResult.images?.items ?? [];
    for (const image of images) {
      delete image.previewUrl;
      delete image.responsivePreviewUrls;
    }
  }
  for (const image of safeResult.siteHealth?.imageFindings ?? []) delete image.previewUrl;
  const json = requireBoundedJson(safeResult);
  const delimiter = githubDelimiter(json);
  const lines = [
    `${GITHUB_OUTPUT_RESULT_KEY}<<${delimiter}`,
    json,
    delimiter,
  ];
  // Convenience scalars stay deliberately thin. The verbs own the shape of a
  // success payload, and a scalar whose value came from a response body could
  // inject a line into the workflow's output file, so only values this package
  // controls and re-validates are ever emitted as bare key=value pairs.
  if (result.ok === true && typeof result.verb === "string" && SAFE_SCALAR.test(result.verb)) {
    lines.push(`${GITHUB_OUTPUT_KEY_PREFIX}_verb=${result.verb}`);
  }
  await appendInspectedGithubOutput(outputPath, stats, `${lines.join("\n")}\n`);
}

function problemLocation(problem) {
  if (problem.file === undefined) return problem.field ?? problem.area ?? "-";
  if (problem.field === undefined || problem.field.startsWith(problem.file)) return problem.field ?? problem.file;
  return `${problem.file} ${problem.field}`;
}

export function humanFailure(error) {
  const field = error.field ? ` field=${sanitizeDiagnostic(error.field, "unknown")}` : "";
  const status = error.status ? ` status=${sanitizeDiagnostic(error.status, "unknown")}` : "";
  const kind = typeof error.refusalKind === "function" ? error.refusalKind() : undefined;
  const refusal = typeof kind === "string" && kind !== REFUSAL_UNCLASSIFIED
    ? ` refusal=${sanitizeDiagnostic(kind, "unknown")}`
    : "";
  const details = error.details?.map((item) => `${item.field}: ${item.message}`).join("\n");
  // A lone problem is listed only when it has a source line, since the summary line has no room for the file.
  const problems = error.problems?.length > 1 || error.problems?.[0]?.line !== undefined
    ? error.problems.map((problem) => `  ${problemLocation(problem)} [${problem.code}]: ${problem.message}`).join("\n")
    : undefined;
  return `${CLI_BINARY_NAME} failed [${error.code}]${field}${status}${refusal}: ${sanitizeDiagnostic(error.message)}`
    + (details ? `\n${details}` : "")
    + (problems ? `\n${problems}` : "");
}

/** Reads one page of a list, and says how to read a smaller one when this one is too large to print (TR01631). */
export async function readFittingPage(readPage) {
  try {
    const result = await readPage();
    serializeResult(result);
    return result;
  } catch (error) {
    if (!["output.too_large", "transport.response_too_large"].includes(error?.code)) throw error;
    throw new SiteAuthoringError("output.too_large", "This page of the list is too large to print.", {
      field: "pageSize",
      nextStep: "Run the same command with a smaller --page-size. Keep the same --page-token and filter.",
    });
  }
}

export function serializeResult(result, maximumBytes) {
  return requireBoundedJson(result, maximumBytes);
}
