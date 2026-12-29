import { AUTHORING_PREVIEW_REVISIONS, CANONICAL_TIMESTAMP, LIMITS } from "./constants.js";

const DELETE_CODE_POINT = 0x7f;
const C1_LAST_CODE_POINT = 0x9f;
const BIDI_OVERRIDE_FIRST = 0x202a;
const BIDI_OVERRIDE_LAST = 0x202e;
const BIDI_ISOLATE_FIRST = 0x2066;
const BIDI_ISOLATE_LAST = 0x2069;
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

// The character classes are expressed as code-point predicates rather than
// regular-expression escapes so that every module rejects exactly the same
// set, and so a copy-edit cannot silently narrow one of them.

/** C0 controls and DEL — the class that must never reach a path or a filename. */
export function hasAsciiControl(value) {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || codePoint === DELETE_CODE_POINT) return true;
  }
  return false;
}

/** C0, DEL, and C1 — the class that must never reach a header value or a token. */
export function hasControlCharacter(value) {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || (codePoint >= DELETE_CODE_POINT && codePoint <= C1_LAST_CODE_POINT)) return true;
  }
  return false;
}

export function isCanonicalUuid(value) {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}

/** Select the bounded, non-secret fields needed to recover a created preview. */
export function normalizePreviewRecovery(preview) {
  if (
    preview === null
    || typeof preview !== "object"
    || !isCanonicalUuid(preview.siteId)
    || !isCanonicalUuid(preview.pageId)
    || !isCanonicalUuid(preview.snapshotId)
    || typeof preview.expiresAt !== "string"
    || !CANONICAL_TIMESTAMP.test(preview.expiresAt)
  ) return undefined;

  return Object.freeze({
    siteId: preview.siteId,
    pageId: preview.pageId,
    snapshotId: preview.snapshotId,
    expiresAt: preview.expiresAt,
    ...(AUTHORING_PREVIEW_REVISIONS.includes(preview.revision) ? { revision: preview.revision } : {}),
  });
}

/** The recovery ids of every snapshot a batch created, bounded to the most one command can create. */
export function normalizePreviewRecoveries(previews) {
  if (!Array.isArray(previews)) return undefined;
  const recoveries = previews.slice(0, LIMITS.previewPages).map(normalizePreviewRecovery).filter(Boolean);
  return recoveries.length > 0 ? Object.freeze(recoveries) : undefined;
}

/** No renderer messages or content: only stable typed diagnostic tokens. */
export function normalizePreviewDiagnostic(value) {
  if (
    !value || typeof value !== "object" || !isCanonicalUuid(value.pageId)
    || typeof value.errorClass !== "string" || !/^[a-z][a-zA-Z0-9_.-]{0,127}$/u.test(value.errorClass)
  ) return undefined;
  const result = { errorClass: value.errorClass, pageId: value.pageId };
  for (const field of ["nodeType", "attribute"]) {
    if (value[field] === undefined || value[field] === "") continue;
    if (typeof value[field] !== "string" || !/^[a-z][a-zA-Z0-9_-]{0,127}$/u.test(value[field])) return undefined;
    result[field] = value[field];
  }
  return result;
}

function isUnsafeDiagnosticCodePoint(codePoint) {
  return codePoint <= 0x1f
    || (codePoint >= DELETE_CODE_POINT && codePoint <= C1_LAST_CODE_POINT)
    || (codePoint >= BIDI_OVERRIDE_FIRST && codePoint <= BIDI_OVERRIDE_LAST)
    || (codePoint >= BIDI_ISOLATE_FIRST && codePoint <= BIDI_ISOLATE_LAST);
}

/**
 * Bounds and de-fangs any string that reaches a terminal or a machine-readable
 * result: terminal controls, C1, and bidirectional overrides are removed so a
 * hostile diagnostic cannot repaint the operator's screen or reorder the text
 * a reviewer reads.
 */
export function sanitizeDiagnostic(value, fallback = "The operation failed.") {
  if (typeof value !== "string") return fallback;
  const clean = [...value.normalize("NFC")]
    .filter((character) => !isUnsafeDiagnosticCodePoint(character.codePointAt(0)))
    .join("")
    .trim();
  return [...clean].slice(0, LIMITS.diagnosticScalars).join("") || fallback;
}

const MAXIMUM_PROBLEMS = 5_000;

/**
 * The fixed wording every `theme.setting_missing` detail carries. A required
 * key that is absent is exactly that: absence alone says nothing about when
 * the key entered the contract, so the text never claims a later contract
 * introduced it. The remedy names both truthful recoveries — restore the key
 * locally, or refresh a workspace that is stale — without promising that a
 * repeated pull repairs a server projection that already omits the key.
 */
export const MISSING_SETTING_MESSAGE =
  "is required and absent (restore it locally, or run 'taproot-site pull' if this workspace is stale)";

function normalizeMissingSettingDetails(details) {
  return Array.isArray(details)
    ? details.slice(0, 256).filter((item) =>
      item?.code === "theme.setting_missing"
      && typeof item.field === "string" && typeof item.message === "string"
    )
      .map((item) => ({
        code: item.code,
        field: sanitizeDiagnostic(item.field, "").slice(0, 200),
        message: MISSING_SETTING_MESSAGE,
      }))
    : undefined;
}

/**
 * The one error type this package throws. Every failure carries a stable
 * dotted code and an exit code: 2 for a usage fault the caller fixes by
 * changing the command line, 1 for everything else.
 */
export class SiteAuthoringError extends Error {
  constructor(code, message, options = {}) {
    super(sanitizeDiagnostic(message), options.cause ? { cause: options.cause } : undefined);
    this.name = "SiteAuthoringError";
    this.code = typeof code === "string" && /^[a-z0-9_.-]+$/u.test(code)
      ? code
      : "site.failed";
    this.details = normalizeMissingSettingDetails(options.details);
    this.previewDiagnostic = normalizePreviewDiagnostic(options.previewDiagnostic);
    this.field = typeof options.field === "string" ? sanitizeDiagnostic(options.field, "") : undefined;
    this.status = typeof options.status === "string" ? sanitizeDiagnostic(options.status, "") : undefined;
    if (typeof options.reason === "string") this.reason = sanitizeDiagnostic(options.reason, "");
    if (typeof options.nextStep === "string") this.nextStep = sanitizeDiagnostic(options.nextStep, "");
    if (typeof options.stageAgainReason === "string" && /^[a-z][a-z0-9_]{0,63}$/u.test(options.stageAgainReason)
      && !options.stageAgainReason.startsWith("tr_")) {
      this.stageAgainReason = options.stageAgainReason;
    }
    // The site check rule (shared/site-check-rules.json) this refusal comes from, when it comes from one.
    this.rule = typeof options.rule === "string" && /^[a-z0-9_.]+$/u.test(options.rule) ? options.rule : undefined;
    this.alternatives = Array.isArray(options.alternatives)
      ? options.alternatives
        .filter((value) => typeof value === "string")
        .slice(0, 100)
        .map((value) => sanitizeDiagnostic(value, "option"))
      : undefined;
    this.exitCode = Number.isSafeInteger(options.exitCode) && options.exitCode >= 1 && options.exitCode <= 255
      ? options.exitCode
      : 1;
  }

  /** Attach the bounded operation labels that committed before this failure. */
  withCompletedWrites(values) {
    this.completedWrites = Array.isArray(values)
      ? values
        .filter((value) => typeof value === "string")
        .slice(0, 100)
        .map((value) => sanitizeDiagnostic(value, "write"))
      : [];
    return this;
  }

  /**
   * Attach the JSON paths at which two documents differ.
   *
   * Separate from `alternatives`, which is the bounded list of other values or
   * targets a caller can act on — the files in a pull conflict, but equally the
   * help topics, page types, or revisions another failure offers. These name
   * locations inside one document, decide nothing, and exist so a conflict can
   * be triaged without re-fetching both sides by hand.
   *
   * A list and no list are different facts, so anything that is not a list
   * leaves the field unset rather than becoming an empty one: `[]` means the
   * documents were compared and found identical, and absent means there was
   * nothing to compare them against. Collapsing the second into the first would
   * tell an agent the body is unchanged for a comparison that never ran.
   */
  withDifferences(paths) {
    this.differences = Array.isArray(paths)
      ? paths
        .filter((value) => typeof value === "string")
        .slice(0, 100)
        .map((value) => sanitizeDiagnostic(value, "path"))
      : undefined;
    return this;
  }

  /**
   * Attach every problem a whole-workspace check found (TR01002). The JSON
   * result carries a bounded prefix and the count; stderr lists them all.
   */
  withProblems(problems) {
    const list = Array.isArray(problems) ? problems : [];
    this.problems = list
      .slice(0, MAXIMUM_PROBLEMS)
      .filter((problem) => typeof problem?.code === "string")
      .map((problem) => ({
        ...(typeof problem.area === "string" ? { area: sanitizeDiagnostic(problem.area, "") } : {}),
        ...(typeof problem.file === "string" ? { file: sanitizeDiagnostic(problem.file, "") } : {}),
        code: /^[a-z0-9_.-]+$/u.test(problem.code) ? problem.code : "site.failed",
        ...(typeof problem.field === "string" ? { field: sanitizeDiagnostic(problem.field, "") } : {}),
        ...(Number.isSafeInteger(problem.line) && problem.line > 0 ? { line: problem.line } : {}),
        ...(typeof problem.rule === "string" && /^[a-z0-9_.]+$/u.test(problem.rule) ? { rule: problem.rule } : {}),
        message: sanitizeDiagnostic(problem.message),
      }));
    this.problemCount = list.length;
    return this;
  }

  /** Attach what a finished or possibly finished command made, such as the id to look for (TR01631). */
  withRecovery(recovery, nextStep) {
    this.recovery = recovery;
    this.nextStep ??= nextStep;
    return this;
  }

  /** Attach the non-secret identity needed to inspect or revoke a created preview. */
  withPreviewRecovery(preview) {
    const recovery = normalizePreviewRecovery(preview);
    if (recovery) this.previewRecovery = recovery;
    return this;
  }

  /** The batch form of withPreviewRecovery: every snapshot created so far, so an agent can revoke each (TR01477). */
  withPreviewRecoveries(previews) {
    const recoveries = normalizePreviewRecoveries(previews);
    if (recoveries) this.previewRecoveries = recoveries;
    return this;
  }
}

/**
 * Collapses an unknown throw into a bounded failure. The original message is
 * deliberately discarded: an arbitrary error can carry the credential, a
 * presigned URL, or page content, and this value reaches stdout and
 * GITHUB_OUTPUT.
 */
export function asSiteAuthoringError(error) {
  return error instanceof SiteAuthoringError
    ? error
    : new SiteAuthoringError("site.failed", "The Taproot site authoring command failed.");
}

// A send that ended this way may still have written the page or the social post.
const OUTCOME_UNKNOWN_CODES = new Set([
  "transport.mutation_ambiguous",
  "transport.response_read",
  "transport.response_too_large",
  "transport.invalid_json",
  "api.page_contract",
  "api.social_contract",
]);

export function outcomeUnknown(error) {
  // A cancelled retry of a write, and a server error on a write the transport
  // does not replay, leave the same question open.
  return OUTCOME_UNKNOWN_CODES.has(error.code) || error.ambiguousMutation === true || error.httpStatus >= 500;
}
