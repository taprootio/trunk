import { normalizeScheduleSummary } from "./page-schedules.js";
import { normalizeSiteAuthoringLicense, normalizeSitePrivacyFacts } from "./legal-privacy-facts.js";
import { validateAuthoredTagNames } from "./_shared/authored-tag-names.js";
import { normalizeNavigationReadiness } from "./navigation-readiness.js";
import { isNavigationRevision } from "./navigation-workspace.js";
import { normalizeLatestCliVersion } from "./cli-release.js";
import { imageDescriptionRevision, isImageId, safeImagePreviewUrl } from "./image-description-contract.js";
import {
  BANDWIDTH_ALLOWANCE_REFUSAL_REASON,
  CANONICAL_TIMESTAMP,
  CAPABILITY_REFUSAL_FIELD,
  changelogCommandSince,
  CLI_BINARY_NAME,
  CLI_UPGRADE_COMMAND,
  CLI_UPGRADE_REFUSAL_FIELD,
  CLI_VERSION,
  EXTERNAL_WRITES_SETTING_KEY,
  EXTERNAL_WRITES_SETTING_LOCATION,
  GRPC_NOT_FOUND,
  HEX_DIGEST,
  AUTHORING_PREVIEW_REVISIONS,
  HTTP_NOT_FOUND,
  LEGAL_MAP_DEPLOYMENT,
  LIMITS,
  REFUSAL_CAPABILITY_MISSING,
  REFUSAL_CLI_OUTDATED,
  REFUSAL_CREDENTIAL_REJECTED,
  REFUSAL_PLAN_LIMIT,
  REFUSAL_PLATFORM_PAUSED,
  REFUSAL_THROTTLED,
  REFUSAL_UNCLASSIFIED,
} from "./constants.js";
// The display-prefix shape lives with the store because acceptance on claim
// must equal acceptance on save — a prefix admitted here but refused there
// would turn a successful mint into an orphaned key.
import { KEY_PREFIX } from "./credentials.js";
import { CAPABILITY_MANAGED_STRUCTURED_DATA, legalGrantCapabilities, SITE_AUTHORING_CAPABILITIES } from "./capabilities.js";
import { isCanonicalUuid, normalizePreviewDiagnostic, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";
import { normalizeAuthorHandle, normalizeAuthorListing, parseAuthorReference } from "./authors-contract.js";
import { docsPublicationModeFromWire, siteKindFromWire, surfaceFromWire } from "./surface.js";
import {
  DEFAULT_REDIRECT_STATUS,
  GONE_STATUS,
  REDIRECT_KIND_GONE,
  REDIRECT_KIND_REDIRECT,
  REDIRECT_ORIGIN_AUTHORED,
  REDIRECT_ORIGIN_PATH_HISTORY,
} from "./redirects-contract.js";
import { CANDIDATE_SELECTABLE_SETTINGS_TYPES } from "./settings-catalog.js";
import { ApiError, isWellFormedCredential } from "./transport.js";
// The revision's shape lives with the manifest that records it: a value this
// module admitted but the registry then dropped would be recorded on a push
// and unreadable on the next pull, which reads as "never reconciled" forever.
import { normalizeAuthoredTagRevision, normalizePageBodyRevision } from "./workspace.js";

/**
 * The proto enum spellings the redirect map travels as. The CLI's own
 * vocabulary is the lowercase word the workspace file uses; these are the wire
 * identities it is translated from, kept beside the translation.
 */
const REDIRECT_KIND_REDIRECT_WIRE = "SITE_REDIRECT_KIND_REDIRECT";
const REDIRECT_KIND_GONE_WIRE = "SITE_REDIRECT_KIND_GONE";
const REDIRECT_ORIGIN_AUTHORED_WIRE = "SITE_REDIRECT_ORIGIN_AUTHORED";

/**
 * The wire vocabulary and the read helpers every verb shares.
 *
 * Two facts shape everything here. First, proto3 omits zero-valued enums and
 * scalars, so an absent `status` is not missing data — it is the zero member,
 * and a reader that treats absence as "unknown" will mis-report a queued
 * deployment or a pending image. Second, ordinary authoring mutations carry
 * no idempotency key, so the transport will not replay them; the helpers below
 * issue exactly one mutation per intent and let an ambiguous outcome surface
 * as ambiguous. The sole exception is handoff minting, whose transactional
 * contract replaces the prior unconsumed handoff and therefore permits replay.
 */

export const PAGE_STATUS_UNKNOWN = "PAGE_STATUS_UNKNOWN";
export const PAGE_STATUS_DRAFT = "PAGE_STATUS_DRAFT";
export const PAGE_STATUS_APPROVED = "PAGE_STATUS_APPROVED";
export const PAGE_STATUS_PUBLISHED = "PAGE_STATUS_PUBLISHED";
export const PAGE_STATUS_DELETED = "PAGE_STATUS_DELETED";
export const PAGE_STATUSES = Object.freeze([
  PAGE_STATUS_UNKNOWN,
  PAGE_STATUS_DRAFT,
  PAGE_STATUS_APPROVED,
  PAGE_STATUS_PUBLISHED,
  PAGE_STATUS_DELETED,
]);

export const TEMPLATE_TYPE_FREE_FORM = "TEMPLATE_TYPE_FREE_FORM";
export const FREE_FORM_TEMPLATE_VERSION = "1.0";

export const NAV_ITEM_KIND_PAGE = "NAV_ITEM_KIND_PAGE";
export const NAV_ITEM_KIND_EXTERNAL_URL = "NAV_ITEM_KIND_EXTERNAL_URL";
export const NAV_ITEM_KIND_GROUP_HEADER = "NAV_ITEM_KIND_GROUP_HEADER";
export const NAV_ITEM_KINDS = Object.freeze([
  NAV_ITEM_KIND_PAGE,
  NAV_ITEM_KIND_EXTERNAL_URL,
  NAV_ITEM_KIND_GROUP_HEADER,
]);
export const NAV_ITEM_POSITION_UNSPECIFIED = "NAV_ITEM_POSITION_UNSPECIFIED";
export const NAV_ITEM_POSITION_MENU = "NAV_ITEM_POSITION_MENU";
export const NAV_ITEM_POSITION_HEADER_END = "NAV_ITEM_POSITION_HEADER_END";
export const NAV_ITEM_POSITIONS = Object.freeze([
  NAV_ITEM_POSITION_UNSPECIFIED,
  NAV_ITEM_POSITION_MENU,
  NAV_ITEM_POSITION_HEADER_END,
]);
export const NAV_ITEM_APPEARANCE_UNSPECIFIED = "NAV_ITEM_APPEARANCE_UNSPECIFIED";
export const NAV_ITEM_APPEARANCE_LINK = "NAV_ITEM_APPEARANCE_LINK";
export const NAV_ITEM_APPEARANCE_BUTTON = "NAV_ITEM_APPEARANCE_BUTTON";
export const NAV_ITEM_APPEARANCES = Object.freeze([
  NAV_ITEM_APPEARANCE_UNSPECIFIED,
  NAV_ITEM_APPEARANCE_LINK,
  NAV_ITEM_APPEARANCE_BUTTON,
]);
export const NAVIGATION_MAXIMUM_DEPTH = 3;

export const DEPLOYMENT_ENVIRONMENT_STAGING = "DEPLOYMENT_ENVIRONMENT_STAGING";
export const DEPLOYMENT_ENVIRONMENT_PRODUCTION = "DEPLOYMENT_ENVIRONMENT_PRODUCTION";
export const DEPLOYMENT_STATUS_QUEUED = "DEPLOYMENT_STATUS_QUEUED";
export const DEPLOYMENT_STATUS_COMPLETED = "DEPLOYMENT_STATUS_COMPLETED";
export const DEPLOYMENT_STATUS_FAILED = "DEPLOYMENT_STATUS_FAILED";
export const DEPLOYMENT_PENDING_STATUSES = Object.freeze([
  DEPLOYMENT_STATUS_QUEUED,
  "DEPLOYMENT_STATUS_GENERATING",
  "DEPLOYMENT_STATUS_DEPLOYING",
]);
export const DEPLOYMENT_STATUSES = Object.freeze([
  ...DEPLOYMENT_PENDING_STATUSES,
  DEPLOYMENT_STATUS_COMPLETED,
  DEPLOYMENT_STATUS_FAILED,
]);

// DeploySite's admission outcome (TR00839): whether this request created the
// deployment or coalesced into an already-anchored one.
export const DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED = "DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED";
export const DEPLOYMENT_REQUEST_OUTCOME_COALESCED = "DEPLOYMENT_REQUEST_OUTCOME_COALESCED";
export const DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED = "DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED";
export const DEPLOYMENT_REQUEST_OUTCOMES = Object.freeze([
  DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED,
  DEPLOYMENT_REQUEST_OUTCOME_COALESCED,
  DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED,
]);

export const IMAGE_TYPE_PNG = "IMAGE_TYPE_PNG";
export const IMAGE_TYPE_WEBP = "IMAGE_TYPE_WEBP";

export const IMAGE_PROCESSING_STATE_UNKNOWN = "IMAGE_PROCESSING_STATE_UNKNOWN";
export const IMAGE_PROCESSING_STATE_COMPLETE = "IMAGE_PROCESSING_STATE_COMPLETE";
export const IMAGE_PROCESSING_STATE_FAILED = "IMAGE_PROCESSING_STATE_FAILED";
export const IMAGE_PROCESSING_STATES = Object.freeze([
  IMAGE_PROCESSING_STATE_UNKNOWN,
  "IMAGE_PROCESSING_STATE_PENDING",
  IMAGE_PROCESSING_STATE_COMPLETE,
  "IMAGE_PROCESSING_STATE_IN_PROGRESS",
  "IMAGE_PROCESSING_STATE_RETRYING",
  IMAGE_PROCESSING_STATE_FAILED,
]);

export const IMAGE_OWNERSHIP_SCOPE_SITE = "IMAGE_OWNERSHIP_SCOPE_SITE";

// The environment every read in this CLI names explicitly. `SITE_ENVIRONMENT_UNKNOWN`
// is the zero member, and the navigation and settings handlers both refuse it
// outright rather than treating it as a default — so an omitted `environment`
// is a 400, not a fallback.
export const SITE_ENVIRONMENT_PRODUCTION = "SITE_ENVIRONMENT_PRODUCTION";
export const SITE_ENVIRONMENT_DRAFT = "SITE_ENVIRONMENT_DRAFT";

export const AUTHORING_PREVIEW_STATUS_QUEUED = "AUTHORING_PREVIEW_STATUS_QUEUED";
export const AUTHORING_PREVIEW_STATUS_RENDERING = "AUTHORING_PREVIEW_STATUS_RENDERING";
export const AUTHORING_PREVIEW_STATUS_READY = "AUTHORING_PREVIEW_STATUS_READY";
export const AUTHORING_PREVIEW_STATUS_FAILED = "AUTHORING_PREVIEW_STATUS_FAILED";
export const AUTHORING_PREVIEW_STATUS_REVOKED = "AUTHORING_PREVIEW_STATUS_REVOKED";
export const AUTHORING_PREVIEW_STATUS_EXPIRED = "AUTHORING_PREVIEW_STATUS_EXPIRED";
export const AUTHORING_PREVIEW_STATUSES = Object.freeze([
  AUTHORING_PREVIEW_STATUS_QUEUED,
  AUTHORING_PREVIEW_STATUS_RENDERING,
  AUTHORING_PREVIEW_STATUS_READY,
  AUTHORING_PREVIEW_STATUS_FAILED,
  AUTHORING_PREVIEW_STATUS_REVOKED,
  AUTHORING_PREVIEW_STATUS_EXPIRED,
]);

const AUTHORING_PREVIEW_FAILURE_RENDER_FAILED = "preview.render_failed";
const AUTHORING_PREVIEW_FAILURE_RENDER_UNCLAIMED = "preview.render_unclaimed";
const AUTHORING_PREVIEW_FAILURE_ARTIFACT_MISSING = "preview.artifact_missing";
const AUTHORING_PREVIEW_FAILURE_EXPIRED = "preview.expired";
const AUTHORING_PREVIEW_FAILURE_REVOKED = "preview.revoked";
const AUTHORING_PREVIEW_FAILURES = new Set([
  "",
  AUTHORING_PREVIEW_FAILURE_RENDER_FAILED,
  AUTHORING_PREVIEW_FAILURE_RENDER_UNCLAIMED,
  AUTHORING_PREVIEW_FAILURE_ARTIFACT_MISSING,
  AUTHORING_PREVIEW_FAILURE_EXPIRED,
  AUTHORING_PREVIEW_FAILURE_REVOKED,
]);
const AUTHORING_PREVIEW_FIELDS = Object.freeze({
  draft: "AuthoringPreviewDraft",
  staging: "AuthoringPreviewStaging",
  hosting: "Hosting",
  expiry: "AuthoringPreviewExpiry",
  readiness: "AuthoringPreviewReadiness",
  rollout: "AuthoringPreviewRollout",
  siteCapacity: "AuthoringPreviewCapacity",
  authorityCapacity: "AuthoringPreviewAuthorityCapacity",
  manifest: "AuthoringPreviewManifest",
  snapshot: "AuthoringPreview",
});
const AUTHORING_PREVIEW_FIELD_ERRORS = Object.freeze({
  [AUTHORING_PREVIEW_FIELDS.draft]: [
    "preview.no_draft",
    "The requested page has no draft, approved or published revision to preview.",
  ],
  [AUTHORING_PREVIEW_FIELDS.staging]: [
    "preview.staging_unavailable",
    "The site's staging address is not ready for previews. If the site has never deployed to staging, run "
      + "'deploy --staging' once; otherwise check its staging host with 'taproot-site status'.",
  ],
  [AUTHORING_PREVIEW_FIELDS.hosting]: [
    "preview.hosting_unavailable",
    "Graph inspection needs an owned production domain. Check the site's Hosting settings.",
  ],
  [AUTHORING_PREVIEW_FIELDS.expiry]: ["preview.expired", "The authoring preview has expired."],
  [AUTHORING_PREVIEW_FIELDS.readiness]: ["preview.not_ready", "The authoring preview is not ready for a handoff."],
  [AUTHORING_PREVIEW_FIELDS.rollout]: [
    "preview.temporarily_unavailable",
    "Authoring previews are temporarily unavailable while Taproot completes a deployment rollover.",
  ],
  [AUTHORING_PREVIEW_FIELDS.siteCapacity]: [
    "preview.site_capacity",
    "This site already has the maximum number of queued or rendering authoring previews. "
    + "Wait for one to finish rendering, or revoke a preview that is still queued or rendering.",
  ],
  [AUTHORING_PREVIEW_FIELDS.authorityCapacity]: [
    "preview.authority_capacity",
    "This authoring key has reached its active preview limit. Use preview revoke on an older preview or wait for it to expire.",
  ],
  [AUTHORING_PREVIEW_FIELDS.manifest]: [
    "preview.snapshot_too_large",
    "The site is too large to capture as an authoring preview.",
  ],
});
const CANONICAL_SHA256 = /^sha256:[0-9a-f]{64}$/u;
const CANONICAL_HOST =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const CANONICAL_HANDOFF = /^[A-Za-z0-9_-]{43}$/u;
const AUTHORING_PREVIEW_PATH_PREFIX = "/_taproot/preview/pages";
const AUTHORING_PREVIEW_LIFETIME_MILLISECONDS = 60 * 60_000;
export const AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS = 2 * 60_000;
const AUTHORING_PREVIEW_CLOCK_SKEW_MILLISECONDS = 5 * 60_000;

const MAXIMUM_LIST_REQUESTS = 200;
const MAXIMUM_PAGES = 5_000;
const MAXIMUM_IMAGES = 5_000;
const LIST_PAGE_SIZE = 100;
const DEPLOYMENT_PAGE_SIZE = 50;
// Enough to observe a deployment that has not appeared in the list yet without
// spending the whole deadline on a deployment that never will.
const MAXIMUM_DEPLOYMENT_MISSES = 5;
const MAXIMUM_DIAGNOSTIC_LENGTH = 400;

export function requireObject(value, code, description) {
  if (value === null || Array.isArray(value) || typeof value !== "object") {
    throw new SiteAuthoringError(code, `Taproot returned an invalid ${description} response.`);
  }
  return value;
}

function requireIdentifier(value, code, field) {
  if (typeof value !== "string" || value.length === 0 || value.length > 100 || !/^[\w-]+$/u.test(value)) {
    throw new SiteAuthoringError(code, `Taproot returned an invalid ${field}.`, { field });
  }
  return value;
}

/** A Google place id as Taproot stores it: the server's characters and its 256-character column. */
export function isGooglePlaceId(value) {
  return typeof value === "string" && value.length <= 256 && /^[A-Za-z0-9_-]+$/u.test(value);
}

function requireCanonicalUuid(value, code, field) {
  if (!isCanonicalUuid(value)) {
    throw new SiteAuthoringError(code, `Taproot returned an invalid ${field}.`, { field });
  }
  return value;
}

function requireCanonicalTimestamp(value, code, field) {
  const milliseconds = typeof value === "string" && CANONICAL_TIMESTAMP.test(value) ? Date.parse(value) : Number.NaN;
  const wholeSecond = typeof value === "string" ? `${value.slice(0, 19)}Z` : "";
  const canonicalWholeSecond = Number.isFinite(milliseconds)
    ? `${new Date(milliseconds).toISOString().slice(0, 19)}Z`
    : "";
  if (!Number.isFinite(milliseconds) || canonicalWholeSecond !== wholeSecond) {
    throw new SiteAuthoringError(code, `Taproot returned an invalid ${field}.`, { field });
  }
  return { value, milliseconds };
}

function requireCanonicalStagingHost(value) {
  if (
    typeof value !== "string"
    || !CANONICAL_HOST.test(value)
  ) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an invalid authoring-preview staging host.",
      { field: "stagingHost" },
    );
  }
  let canonical;
  try {
    canonical = new URL(`https://${value}/`).hostname;
  } catch {
    canonical = "";
  }
  if (canonical !== value) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned a non-canonical authoring-preview staging host.",
      { field: "stagingHost" },
    );
  }
  return value;
}

function equalPreviewIdentity(actual, expected) {
  return actual.siteId === expected.siteId
    && actual.pageId === expected.pageId
    && actual.snapshotId === expected.snapshotId
    // PostgreSQL persists timestamps at microsecond precision while JS dates
    // observe milliseconds. Compare the represented instants, not whether two
    // protobuf serializers chose the same permitted fractional spelling.
    && actual.capturedAtMilliseconds === expected.capturedAtMilliseconds
    && actual.expiresAtMilliseconds === expected.expiresAtMilliseconds
    && actual.draftRevision === expected.draftRevision
    && actual.revision === expected.revision
    && actual.stagingHost === expected.stagingHost
    && actual.graphOnly === expected.graphOnly;
}

/** proto3 omits a zero-valued enum, so absence resolves to the zero member. */
function enumValue(value, allowed, zero, code, field) {
  if (value === undefined || value === null || value === "") return zero;
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new SiteAuthoringError(code, `Taproot returned an unsupported ${field}.`, { status: value });
  }
  return value;
}

// TR01420: an absent count is null, never 0, so a caller can tell "not reported" from "none".
function optionalCount(value) {
  const numeric = typeof value === "string" && value !== "" ? Number(value) : value;
  return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
}

function safeCount(value) {
  const numeric = typeof value === "string" ? Number(value) : value;
  return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : 0;
}

/** A server string that exists to be *read* — bounded hard, because it is only ever displayed. */
function text(value) {
  return typeof value === "string" ? sanitizeDiagnostic(value, "").slice(0, MAXIMUM_DIAGNOSTIC_LENGTH) : "";
}

/**
 * A server string that travels back to the server unchanged: a page title,
 * which `pull` writes into the manifest and `pages push` sends straight back.
 *
 * Control characters are still stripped — that is terminal and result safety,
 * not fidelity. What is deliberately *not* applied is the diagnostic length
 * cap. `Page.Title` is citext with no maximum, so capping it at 400 renamed
 * every long-titled page on its next push: silently, permanently, and in the
 * one direction nobody inspects. The response byte cap already bounds what can
 * arrive at all, and `sanitizeDiagnostic`'s own outer bound slices whole code
 * points rather than UTF-16 units, so nothing here can cut a surrogate pair in
 * half and hand the server a lone half-character.
 */
function roundTrippedText(value) {
  return typeof value === "string" ? sanitizeDiagnostic(value, "") : "";
}

export function query(parameters) {
  const search = new URLSearchParams();
  for (const [name, value] of parameters) {
    if (value === undefined || value === "") continue;
    if (Array.isArray(value)) {
      for (const entry of value) search.append(name, String(entry));
      continue;
    }
    search.set(name, String(value));
  }
  const serialized = search.toString();
  return serialized === "" ? "" : `?${serialized}`;
}

export function sitePath(siteId, suffix) {
  return `v1/sites/${encodeURIComponent(siteId)}/${suffix}`;
}

/**
 * The one thing an agent should do next, per refusal kind. These are different
 * behaviors — retry later, stop and re-issue, upgrade, back off — and a caller
 * that collapses them retries a revoked credential forever or treats a
 * commercial ceiling as an outage.
 */
const REFUSAL_GUIDANCE = Object.freeze({
  [REFUSAL_PLATFORM_PAUSED]:
    "Taproot has paused external site authoring platform-wide. The credential and the request are both fine; "
    + "retry later, or ask a Taproot administrator to re-enable the platform setting "
    + `'${EXTERNAL_WRITES_SETTING_KEY}' (${EXTERNAL_WRITES_SETTING_LOCATION}).`,
  [REFUSAL_CREDENTIAL_REJECTED]:
    "The site authoring credential was rejected: it is invalid, revoked, or bound to a different site. "
    + "Stop and re-issue it; retrying cannot succeed.",
  // Covers both the per-key request-budget throttle and the durable
  // per-site/per-account deployment request limit (TR00839): both surface as
  // gRPC ResourceExhausted / HTTP 429, and the remedy is identical either way.
  [REFUSAL_THROTTLED]:
    "Too many deployment requests for this site or account. Back off and retry after the delay the server reported.",
});

/**
 * Says out loud, on the human channel, what a classified refusal means.
 *
 * The plan limit gets the loudest treatment because it is the one refusal an
 * agent cannot resolve by retrying, waiting, or fixing its input: the site has
 * reached a commercial ceiling. It is raised at deploy — no pre-flight read of
 * the published-page quota exists anywhere on the contract — and also by the
 * image-upload handlers, so `action` names the operation that was actually
 * refused rather than telling someone whose upload was rejected to "run the
 * deploy again". The CLI never invents the numeric limit it was not told.
 */
export function announceRefusal(error, onProgress, action = "request") {
  if (!(error instanceof ApiError)) return;
  const kind = error.refusalKind();
  if (kind === REFUSAL_CLI_OUTDATED) {
    onProgress("");
    onProgress(`CLI UPGRADE REQUIRED (refusal=${REFUSAL_CLI_OUTDATED}, field=${CLI_UPGRADE_REFUSAL_FIELD})`);
    onProgress(
      `  Taproot supports only the latest published release of this package, and refused this ${action} because `
        + `this CLI (${CLI_VERSION}) is behind it. Nothing about the credential, the request, or the site is wrong, `
        + "and no retry of this version can succeed.",
    );
    onProgress(`  Upgrade with: ${CLI_UPGRADE_COMMAND}`);
    onProgress(`  Then see what changed: ${changelogCommandSince(CLI_VERSION)}`);
    // The server names both versions and says when waiting is the right move
    // (a deploy that landed ahead of its npm publish). Surface it verbatim
    // rather than restating a policy this side does not own; the bounded
    // ApiError message stays the fallback for a server that sent no
    // description.
    const serverDescription = error.descriptionFor?.(CLI_UPGRADE_REFUSAL_FIELD);
    onProgress(
      `  Taproot's own detail: ${sanitizeDiagnostic(serverDescription ?? error.message, "the request was rejected.")}`,
    );
    onProgress("");
    return;
  }
  if (kind === REFUSAL_CAPABILITY_MISSING) {
    const { permission, granted, required } = error.capability;
    onProgress("");
    onProgress(`CAPABILITY MISSING (refusal=${REFUSAL_CAPABILITY_MISSING}, field=${CAPABILITY_REFUSAL_FIELD})`);
    onProgress(
      `  Taproot refused this ${action} because the credential it runs on was not exchanged for a capability `
        + `that grants '${permission}'.`,
    );
    onProgress(`  Granted: ${granted.length > 0 ? granted.join(", ") : "(none)"}.`);
    onProgress(
      required.length > 0
        ? `  Carried by: ${required.join(", ")}.`
        : "  Carried by: no site-authoring capability — this permission is not reachable by any credential.",
    );
    // The credential is exactly what was asked for, so re-issuing it changes
    // nothing. What is wrong is the verb's declared capability set, and saying
    // so is the whole point of the named refusal: the first agent to meet this
    // had to read the package source to find out.
    onProgress(
      `  The credential is not the problem: the exchange minted precisely what the ${action} asked for. `
        + "The verb's declared capability set in the CLI's verb table is short of the requests it makes; "
        + "report it rather than minting a wider key.",
    );
    onProgress("");
    return;
  }
  if (kind === REFUSAL_PLAN_LIMIT) {
    onProgress("");
    if (error.planLimit !== undefined) {
      // The allowance and bandwidth refusals ride an ErrorInfo detail, not the
      // UpgradePrompt field, and name when they can next lift on their own.
      const bandwidth = error.planLimit.reason === BANDWIDTH_ALLOWANCE_REFUSAL_REASON;
      onProgress(`PLAN LIMIT (refusal=plan_limit, reason=${error.planLimit.reason})`);
      onProgress(
        bandwidth
          ? `  Taproot paused this ${action}: the site's measured bandwidth was over its monthly allowance for two `
            + "months in a row. The published site keeps serving; only new deployments wait."
          : error.planLimit.requestedPages === undefined
          ? `  Taproot refused this ${action}: it generates more pages than the site's allowance for this billing period has left.`
          : `  Taproot refused this ${action}: it generates ${pagesLabel(error.planLimit.requestedPages)} and the site has ${
            (error.planLimit.remainingPages ?? 0).toLocaleString("en-US")
          } left for this billing period.`,
      );
      // The bandwidth pause is not an unconditional reset: it lifts only after
      // a month ends under the allowance (or on upgrade), so the instant is
      // the earliest that can happen.
      onProgress(
        error.planLimit.resetsAt === undefined
          ? "  Upgrade the site's plan, then run the request again."
          : bandwidth
          ? `  Upgrade the site's plan, or deployments resume after a month ends under the allowance (no earlier than ${error.planLimit.resetsAt}).`
          : `  Resets at: ${error.planLimit.resetsAt}. Upgrade the site's plan to continue sooner.`,
      );
      onProgress("");
      return;
    }
    onProgress("PLAN LIMIT (refusal=plan_limit, field=UpgradePrompt)");
    onProgress(
      `  Taproot refused this ${action} against a plan ceiling rather than a content problem.`,
    );
    onProgress(
      `  Upgrade the site's plan, or reduce what this site is using, then run the ${action} again.`,
    );
    // The server's own violation description names the remedy; surface it
    // verbatim (sanitized) rather than paraphrasing policy the CLI does not
    // own. The bounded ApiError message remains as the fallback.
    const serverDescription = error.descriptionFor?.("UpgradePrompt");
    onProgress(
      `  Taproot's own detail: ${sanitizeDiagnostic(serverDescription ?? error.message, "the request was rejected.")}`,
    );
    onProgress("");
    return;
  }
  const guidance = REFUSAL_GUIDANCE[kind];
  if (guidance) onProgress(guidance);
  // The retry-after trailer (TR00839) is the exact delay the server measured;
  // surface it when the transport captured it rather than leaving the agent
  // to guess a backoff.
  if (kind === REFUSAL_THROTTLED && typeof error.retryAfterSeconds === "number") {
    onProgress(`  Retry after: ${error.retryAfterSeconds}s.`);
  }
}

/**
 * Wraps wire work so a classified refusal explains itself before it propagates.
 * `action` is the verb's own short noun for what it was doing — it reaches the
 * plan-limit announcement, which otherwise names the wrong operation.
 */
export async function withRefusalGuidance(onProgress, action, work) {
  try {
    return await work();
  } catch (error) {
    announceRefusal(error, onProgress, action);
    throw error;
  }
}

/** A page the author no longer has: deleted, or deleted and waiting for a deployment to take it off the live site. */
export function isGonePage(summary) {
  return summary.status === PAGE_STATUS_DELETED || summary.removalStaged === true;
}

/**
 * The one inbound conversion of the wire's `omitStructuredDataPerson` to the workspace's positive
 * `structuredDataPerson` (TR01465). An older replica can omit the field, so preserve the stored setting and
 * skip its conflict check when the field is absent.
 */
export function structuredDataPersonOf(wire) {
  return typeof wire?.omitStructuredDataPerson === "boolean" ? { structuredDataPerson: !wire.omitStructuredDataPerson } : {};
}

function articleEndOf(wire) {
  return typeof wire.suppressArticleEnd === "boolean" ? { articleEnd: !wire.suppressArticleEnd } : {};
}

function displayAuthorOf(summary) {
  return typeof summary.displayAuthor === "string" ? normalizeAuthorHandle(summary.displayAuthor) ?? "" : "";
}

function pageBylineResolutionOf(value) {
  if (value === undefined || value === null) return {};
  const receipt = requireObject(value, "api.page_contract", "page byline resolution");
  return {
    bylineResolution: {
      handle: normalizeAuthorHandle(receipt.handle) ?? "",
      usedMemberFallback: receipt.usedMemberFallback === true,
      created: receipt.created === true,
    },
  };
}

// The saved publish time ("" for none), the open schedule, and the time of a schedule an edit canceled (TR01623).
function scheduleFieldsOf(summary) {
  const schedule = normalizeScheduleSummary(summary.schedule);
  return {
    publishAt: typeof summary.requestedPublishAt === "string" ? summary.requestedPublishAt : "",
    ...(schedule === undefined ? {} : { schedule }),
    ...(summary.canceledPublishAt ? { canceledPublishAt: text(summary.canceledPublishAt) } : {}),
  };
}

// What a scheduled release holds and who scheduled each page. Absent for every other deployment.
function scheduledReleaseOf(deployment) {
  if (deployment.releaseReason !== "scheduled") return {};
  return {
    releaseReason: "scheduled",
    scheduledPages: (Array.isArray(deployment.scheduledPages) ? deployment.scheduledPages : []).map((page) => ({
      pageId: text(page?.pageId),
      title: text(page?.title),
      localTime: text(page?.localTime),
      timeZone: text(page?.timeZone),
      scheduledBy: text(page?.scheduledByName),
      scheduledAt: text(page?.scheduledAt),
    })),
  };
}

export function normalizePageSummary(value) {
  const summary = requireObject(value, "api.page_contract", "page summary");
  const hasAuthor = typeof summary.authorDisplayName === "string" && summary.authorDisplayName.trim() !== "";
  return {
    pageId: requireIdentifier(summary.pageId, "api.page_contract", "page.pageId"),
    resourceId: typeof summary.resourceId === "string" ? summary.resourceId : "",
    path: typeof summary.path === "string" ? summary.path : "",
    // Not `text()`: a title round-trips to the server, so truncating it here
    // renames the page on the next push.
    title: roundTrippedText(summary.title),
    templateType: typeof summary.templateType === "string" ? summary.templateType : "TEMPLATE_TYPE_UNKNOWN",
    status: enumValue(summary.status, PAGE_STATUSES, PAGE_STATUS_UNKNOWN, "api.page_status", "page status"),
    hasDraft: summary.hasDraft === true,
    // The first publication, which outlives the status: a published page being edited reports a draft status.
    datePublished: typeof summary.datePublished === "string" ? summary.datePublished : "",
    isGenerated: summary.isGenerated === true,
    // A published page whose deletion waits for a deployment: it is still live, and the author has deleted it.
    removalStaged: summary.removalStaged === true,
    // Absent against a Taproot that predates the revision contract, and absent
    // on the listings that never resolve stored body state. Both mean the same
    // thing to a caller — "this read cannot say what version you are looking
    // at" — and both are carried as `undefined` rather than as a sentinel that
    // would compare unequal to every recorded baseline and refuse every push.
    bodyRevision: normalizePageBodyRevision(summary.bodyRevision),
    // The page's calendar date, empty when it has none. It is not part of
    // `bodyRevision`, so a typed page's push guard compares it separately.
    displayDate: typeof summary.displayDate === "string" ? summary.displayDate : "",
    // The saved site author's handle, empty if no display author is selected.
    // Like the date it is not part of `bodyRevision`. A site-authoring credential can read it.
    displayAuthor: displayAuthorOf(summary),
    ...scheduleFieldsOf(summary),
    ...pageBylineResolutionOf(summary.bylineResolution),
    ...structuredDataPersonOf(summary),
    ...(typeof summary.structuredDataPatchJson === "string" ? { structuredDataPatchJson: summary.structuredDataPatchJson } : {}),
    ...(typeof summary.hasBoundPlaceStructuredData === "boolean" ? { hasBoundPlaceStructuredData: summary.hasBoundPlaceStructuredData } : {}),
    ...articleEndOf(summary),
    // The name the page's author goes by in a write: a site author's handle or
    // a member's email address, folded. Empty for a page with no author, for a
    // former member's page, and against a Taproot that predates authors
    // (TR01196). Never the author's display name, which is not a reference.
    authorRef: typeof summary.authorRef === "string" ? parseAuthorReference(summary.authorRef)?.value ?? "" : "",
    // Whether the page credits anyone at all, which an empty authorRef cannot
    // say: it is also empty for an author this credential may not name.
    hasAuthor,
    ...(summary.templateType === "TEMPLATE_TYPE_PLACE_REVIEW" ? {
      reviewAuthorMissing: !hasAuthor && displayAuthorOf(summary) === ""
        && summary.memberAccess !== "PAGE_MEMBER_ACCESS_MEMBER_ONLY",
    } : {}),
  };
}

export async function listSitePages(client, siteId, { onProgress = () => {} } = {}) {
  const pages = [];
  let pageToken = "";
  for (let request = 0; request < MAXIMUM_LIST_REQUESTS; request += 1) {
    const search = query([["pageSize", LIST_PAGE_SIZE], ["pageToken", pageToken]]);
    const response = requireObject(
      await client.request(`v1/pages/by_site/${encodeURIComponent(siteId)}${search}`),
      "api.page_contract",
      "site pages",
    );
    const batch = Array.isArray(response.pages) ? response.pages : [];
    for (const summary of batch) pages.push(normalizePageSummary(summary));
    pageToken = typeof response.nextPageToken === "string" ? response.nextPageToken : "";
    if (pageToken === "" || batch.length === 0) return { pages, truncated: false };
    if (pages.length >= MAXIMUM_PAGES) break;
    onProgress(`Listed ${pages.length} pages.`);
  }
  return { pages, truncated: true };
}

/**
 * A bare 404 is the compatibility path for a server from before the capability
 * route existed. A classified refusal or a bad response still fails the read.
 */
function optionalSiteLicense(response) {
  return response.siteLicense === undefined ? {} : { siteLicense: normalizeSiteAuthoringLicense(response.siteLicense) };
}

const OPTIONAL_AUTHORING_WRITE_CAPABILITIES = [
  "articleEndOptOutWritesEnabled",
  "formPlacementPresentationWritesEnabled",
  "authoringV3WritesEnabled",
];

export async function getSiteAuthoringCapabilities(client, siteId) {
  let value;
  try {
    value = await client.request(sitePath(siteId, "authoring-capabilities"));
  } catch (error) {
    if (
      error instanceof ApiError && error.httpStatus === HTTP_NOT_FOUND && error.grpcCode === undefined
      && error.refusalKind() === REFUSAL_UNCLASSIFIED && error.fields.length === 0
    ) return undefined;
    throw error;
  }

  const code = "api.authoring_capabilities_contract";
  const response = requireObject(value, code, "site authoring capabilities");
  for (const field of ["authoredTagWritesEnabled", "authoredTagWritesPermitted"]) {
    if (typeof response[field] !== "boolean") {
      throw new SiteAuthoringError(code, `Taproot did not return a valid ${field} capability.`, { field });
    }
  }
  return {
    authoredTagWritesEnabled: response.authoredTagWritesEnabled,
    authoredTagWritesPermitted: response.authoredTagWritesPermitted,
    ...optionalSiteLicense(response),
    ...Object.fromEntries(OPTIONAL_AUTHORING_WRITE_CAPABILITIES
      .filter(field => typeof response[field] === "boolean").map(field => [field, response[field]])),
  };
}

export async function getSitePrivacyFacts(client, siteId) {
  const response = await client.request(sitePath(siteId, "privacy-facts"));
  return normalizeSitePrivacyFacts(response);
}

/** The snapshot for the exact page version returned by the selected read. */
export function requireAuthoredTagSnapshot(page) {
  const code = "api.authored_tag_snapshot_contract";
  const field = "authoredTagSnapshot";
  const snapshot = page?.[field];
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new SiteAuthoringError(code, "Taproot did not return a valid authored tag snapshot for this page.", { field });
  }
  const revision = normalizeAuthoredTagRevision(snapshot.revision);
  if (revision === undefined) {
    throw new SiteAuthoringError(code, "Taproot did not return a valid authored tag snapshot revision.", {
      field: `${field}.revision`,
    });
  }
  if (snapshot.entries !== undefined && !Array.isArray(snapshot.entries)) {
    throw new SiteAuthoringError(code, "Taproot did not return a valid list of authored tags.", {
      field: `${field}.entries`,
    });
  }
  const identifiers = new Set();
  const entries = (snapshot.entries ?? []).map((entry, index) => {
    const id = typeof entry?.id === "string" ? entry.id.toLowerCase() : "";
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(id)
      || identifiers.has(id) || typeof entry.name !== "string" || typeof entry.slug !== "string"
    ) {
      throw new SiteAuthoringError(code, "Taproot returned an invalid authored tag entry.", {
        field: `${field}.entries[${index}]`,
      });
    }
    identifiers.add(id);
    return { id, name: entry.name, slug: entry.slug };
  });
  return { entries, revision };
}

/**
 * Keep wrapper presence independent of the repeated field inside it. A clear
 * carries a wrapper with no names, whereas an ordinary write omits the wrapper.
 */
export function wireAuthoredTagFields(tags, { expectedAuthoredTagRevision, expectedBodyRevision } = {}) {
  if (tags === undefined) return {};
  const names = requireAuthoredTagNames(tags);
  return {
    authoredTags: { names },
    ...(expectedAuthoredTagRevision === undefined ? {} : { expectedAuthoredTagRevision }),
    ...(expectedBodyRevision === undefined ? {} : { expectedBodyRevision }),
  };
}

function requireAuthoredTagNames(tags) {
  const result = validateAuthoredTagNames(tags);
  if ("reason" in result) throw new SiteAuthoringError("pages.tags_invalid", result.reason, { field: result.field });
  return result.names;
}

function withWirePageFlags(source) {
  const { articleEnd, structuredDataPerson, ...body } = source;
  if (articleEnd !== undefined) body.suppressArticleEnd = !articleEnd;
  if (structuredDataPerson !== undefined) body.omitStructuredDataPerson = !structuredDataPerson;
  return body;
}

function pageMutationBody(source, updating) {
  const body = withWirePageFlags(source);
  if (updating && body.formPlacementPresentationEdit === true && normalizePageBodyRevision(body.expectedBodyRevision) === undefined) {
    throw new SiteAuthoringError("pages.form_presentation_pull_required",
      "Pull this page before editing its Form presentation so the update can check the editable body revision.",
      { field: "expectedBodyRevision" });
  }
  if (body.authoredTags === undefined) return body;
  const wrapper = body.authoredTags;
  if (wrapper === null || typeof wrapper !== "object" || Array.isArray(wrapper)) {
    throw new SiteAuthoringError("pages.tags_invalid", "Send authored tags as a tag-name list.", { field: "tags" });
  }

  const authoredTags = wrapper.names === undefined ? {} : { names: requireAuthoredTagNames(wrapper.names) };
  if (updating) {
    for (const [field, revision] of [
      ["expectedAuthoredTagRevision", normalizeAuthoredTagRevision(body.expectedAuthoredTagRevision)],
      ["expectedBodyRevision", normalizePageBodyRevision(body.expectedBodyRevision)],
    ]) {
      if (revision === undefined) {
        throw new SiteAuthoringError(
          "pages.tag_revision_required",
          "Pull this page before replacing its authored tags so the update can check both revisions.",
          { field },
        );
      }
    }
  }
  return { ...body, authoredTags };
}

function normalizePageMutation(value, tagged) {
  const summary = normalizePageSummary(value);
  if (!tagged) return summary;
  const authoredTagRevision = normalizeAuthoredTagRevision(value.authoredTagRevision);
  if (authoredTagRevision === undefined) {
    throw new SiteAuthoringError(
      "api.page_contract",
      "Taproot did not confirm the authored tag revision. Pull this page to see whether the write succeeded.",
      { field: "authoredTagRevision" },
    );
  }
  return { ...summary, authoredTagRevision };
}

/**
 * Reads one page's editable body. `GetPageById` refuses an unspecified status,
 * so the caller must name which version it wants: the draft when the summary
 * says one exists, otherwise the version the summary reports.
 */
export async function getPage(client, pageId, status) {
  const page = requireObject(
    await client.request(`v1/pages/${encodeURIComponent(pageId)}${query([["status", status]])}`),
    "api.page_contract",
    "page",
  );
  return { ...page, ...structuredDataPersonOf(page), ...articleEndOf(page) };
}

const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_NOT_IMPLEMENTED = 501;

async function writePage(client, path, method, body) {
  const explicit = typeof body.articleEnd === "boolean";
  let response;
  try {
    response = await client.request(explicit ? `${path}/with-article-end-preference` : path, {
      method,
      body: pageMutationBody(body, method === "PATCH"),
    });
  } catch (error) {
    // Older replicas match the create route's suffix as a page ID, but have no POST for that path.
    if (explicit && error instanceof ApiError && error.grpcCode === undefined &&
      [HTTP_NOT_FOUND, HTTP_METHOD_NOT_ALLOWED, HTTP_NOT_IMPLEMENTED].includes(error.httpStatus)) {
      throw new SiteAuthoringError(
        "pages.article_end_unsupported",
        "This Taproot instance cannot save the article-end preference yet. Retry after the site upgrades.",
        { field: "articleEnd" },
      );
    }
    throw error;
  }
  const summary = normalizePageMutation(response, body.authoredTags !== undefined);
  if (body.formPlacementPresentationEdit === true && summary.bodyRevision === undefined) {
    throw new SiteAuthoringError("api.page_contract",
      "Taproot did not confirm the editable body revision. Pull the page to check the Form presentation write.",
      { field: "bodyRevision" });
  }
  if (explicit && summary.articleEnd !== body.articleEnd) {
    throw new SiteAuthoringError(
      "api.page_contract",
      "Taproot did not confirm the article-end preference. Pull the page to check the write.",
      { field: "articleEnd" },
    );
  }
  return summary;
}

export async function createPage(client, body, authoringV3 = false) {
  return await writePage(client, authoringV3Path("v1/pages", authoringV3), "POST", body);
}

/**
 * Deletes one page. A page the live site does not serve is removed at once (a path it published stays reserved);
 * one it serves is staged for removal and stays live until a deployment takes it off (TR01278). The answer says
 * which: `removalStaged`.
 */
export async function deletePage(client, pageId) {
  return normalizePageSummary(await client.request(`v1/pages/${encodeURIComponent(pageId)}`, { method: "DELETE" }));
}

export async function updatePage(client, pageId, body, authoringV3 = false) {
  return await writePage(client, authoringV3Path(`v1/pages/${encodeURIComponent(pageId)}`, authoringV3), "PATCH", body);
}

function authoringV3Path(path, enabled) {
  return enabled ? `${path}/authoring-v3` : path;
}

/**
 * Gives the site's author refusals, and the display author's (TR01402), the
 * stable codes the CLI documents (TR01196). The site answers an unknown name and one that cannot be named with
 * the same field and wording on purpose; this keeps them one code too.
 */
export function translateAuthorRefusal(error, file) {
  if (!(error instanceof ApiError)) return error;
  for (const [field, code, fallback] of [
    ["AuthorUnknown", "pages.author_unknown", "No site author or member who can create pages has that name."],
    ["AuthorConflict", "pages.author_conflict", "The page already has a different author, which is never replaced."],
    ["DisplayAuthorUnknown", "pages.display_author_unknown", "That handle is not a site author of this site."],
  ]) {
    if (error.hasField(field)) {
      const detail = sanitizeDiagnostic(error.descriptionFor(field) ?? fallback, fallback);
      // The workspace only learns who the site credits from a pull, and a
      // conflict means someone gave the page an author after the last one.
      const hint = field === "AuthorConflict"
        ? " Run 'taproot-site pull' to learn who the site credits, then match it with 'pages meta set <path> --author "
          + "<author>' (a .pm.json page) or the author: front matter line (Markdown)."
        : "";
      return new SiteAuthoringError(code, `'${file}': ${detail}${hint}`, { field: file });
    }
  }
  return error;
}

/**
 * Gives the site's refusal of a folder's card colors the stable code a stale workspace meets (TR01474): the themes it
 * was pushed against may have lost the context since the workspace read them. The site's own wording stays.
 */
export function translateCardContextRefusal(error, file) {
  if (!(error instanceof ApiError) || !error.hasField("CardContext")) return error;
  const fallback = "The card colors must be a color context declared in both theme schemes.";
  const detail = sanitizeDiagnostic(error.descriptionFor("CardContext") ?? fallback, fallback);
  return new SiteAuthoringError(
    "settings.context_unknown",
    `'${file}': ${detail} Run 'taproot-site pull' to read the site's themes, then name a context both declare or set cardContext to an empty string.`,
    { field: file },
  );
}

/**
 * Reads who a page can be credited to: the site's authors without an account
 * and the members who can create pages (TR01196).
 */
export async function listSiteAuthors(client, siteId) {
  return normalizeAuthorListing(
    requireObject(
      // Every author's profile links ride the listing, so it can pass the ordinary response bound (TR01465).
      await client.request(sitePath(siteId, "authors"), { maximumResponseBytes: LIMITS.authorListingResponseBytes }),
      "api.authors_contract",
      "site authors",
    ),
  );
}

/** Reads one author the site returned, refusing a response this CLI cannot use. */
function readSiteAuthor(value) {
  const listing = normalizeAuthorListing({
    authors: [requireObject(value, "api.authors_contract", "site author")],
    members: [],
  });
  if (listing.authors.length !== 1) {
    throw new SiteAuthoringError(
      "api.authors_contract",
      "Taproot returned a site author this CLI could not read.",
      { field: "handle" },
    );
  }
  return listing.authors[0];
}

/**
 * Creates a site author. The site folds the handle and the address. The byline
 * link (one of linkPageResourceId or linkUrl), the image and the profile links
 * (`sameAs`, a list of addresses) are sent only when given (TR01401, TR01465).
 */
export async function createSiteAuthor(
  client,
  siteId,
  { handle, displayName, email, linkPageResourceId, linkUrl, imageId, sameAs },
) {
  return readSiteAuthor(
    await client.request(sitePath(siteId, "authors"), {
      method: "POST",
      body: {
        handle,
        displayName,
        ...(email === undefined ? {} : { email }),
        ...(linkPageResourceId === undefined ? {} : { linkPageResourceId }),
        ...(linkUrl === undefined ? {} : { linkUrl }),
        ...(imageId === undefined ? {} : { imageId }),
        ...(sameAs === undefined ? {} : { sameAs }),
      },
    }),
  );
}

/**
 * Changes a site author. `changes` holds only what the caller wants changed: a
 * field left out keeps its stored value and an empty string clears it. The
 * profile links are a whole list that replaces the stored one, an empty list
 * clearing it, so they travel as the wrapper message the site tells absent
 * from empty by (`SiteAuthorSameAs`, TR01465).
 */
export async function updateSiteAuthor(client, siteId, handle, { sameAs, ...changes }) {
  return readSiteAuthor(
    await client.request(sitePath(siteId, `authors/${encodeURIComponent(handle)}`), {
      method: "PATCH",
      body: { ...changes, ...(sameAs === undefined ? {} : { sameAs: { urls: sameAs } }) },
    }),
  );
}

export async function deleteSiteAuthor(client, siteId, handle) {
  const response = requireObject(
    await client.request(sitePath(siteId, `authors/${encodeURIComponent(handle)}`), { method: "DELETE" }),
    "api.authors_contract",
    "deleted site author",
  );
  if (response.handle !== handle) {
    throw new SiteAuthoringError("api.authors_contract", "Taproot did not confirm which author was deleted.", {
      field: "handle",
    });
  }
  return handle;
}

/** `refuseCanceledSchedules` is for a caller that took every draft instead of naming pages. */
export async function publishDrafts(client, pageIds, { refuseCanceledSchedules = false } = {}) {
  const response = requireObject(
    await client.request("v1/pages/publish_drafts", {
      method: "POST",
      body: { pageIds, ...(refuseCanceledSchedules ? { refuseCanceledSchedules } : {}) },
    }),
    "api.page_contract",
    "publish drafts",
  );
  return (Array.isArray(response.pages) ? response.pages : []).map(normalizePageSummary);
}

/**
 * Reads the site's *draft* navigation tree — the one the editor and this CLI
 * both work against.
 *
 * The environment is explicit and must be. `SITE_ENVIRONMENT_UNKNOWN` is the
 * proto3 zero, so omitting the parameter does not mean "the default": the
 * handler's `MapSiteNavigationEnvironment` throws `InvalidArgument` on it
 * before it reads anything or checks anything. Draft is also the only branch
 * that authorizes through `SiteThemeManage`, which is the permission a
 * site-authoring key actually holds; production resolves against a published
 * deployment instead.
 */
export async function getNavigation(client, siteId, { requireEvidence = false } = {}) {
  const search = query([["environment", SITE_ENVIRONMENT_DRAFT]]);
  return requireNavigation(await client.request(sitePath(siteId, `navigation${search}`), {
    maximumResponseBytes: LIMITS.navigationResponseBytes,
  }), requireEvidence);
}

/**
 * Replaces the draft tree. `expectedRevision` is the revision the tree was read
 * at; the site refuses the write rather than erasing an item added since.
 */
export async function saveNavigation(client, siteId, navItems, expectedRevision) {
  return requireNavigation(
    await client.request(sitePath(siteId, "navigation"), {
      method: "PUT",
      body: { siteId, navItems, expectedRevision },
      maximumResponseBytes: LIMITS.navigationResponseBytes,
    }),
  );
}

/** Validates against the same revision fence as a draft replacement. */
export async function validateNavigation(client, siteId, navItems, expectedRevision) {
  const response = requireObject(await client.request(sitePath(siteId, "navigation:validate"), {
    method: "POST",
    body: { siteId, navItems, expectedRevision },
  }), "api.navigation_contract", "navigation validation");
  if (!isNavigationRevision(response.revision) || response.revision !== expectedRevision
    || (response.changed !== undefined && typeof response.changed !== "boolean")) {
    throw new SiteAuthoringError("api.navigation_contract", "Taproot returned incomplete navigation validation.");
  }
  return { revision: response.revision, changed: response.changed === true };
}

/** A navigation answer: the tree and the revision a later save must present. */
function requireNavigation(value, requireEvidence = false) {
  const response = requireObject(value, "api.navigation_contract", "site navigation");
  // ProtoJSON may omit an empty repeated field. A revision proves this is the tree response.
  if (requireEvidence && (!isNavigationRevision(response.revision)
    || (Object.hasOwn(response, "navItems") && !Array.isArray(response.navItems)))) {
    throw new SiteAuthoringError("api.navigation_contract", "Taproot returned incomplete navigation evidence.");
  }
  return {
    navItems: Array.isArray(response.navItems) ? response.navItems : [],
    revision: typeof response.revision === "string" ? response.revision : "",
  };
}

/**
 * Reads the site's whole redirect map with the revision a replace must carry
 * (TR00702).
 */
export async function getSiteRedirectMap(client, siteId) {
  return requireRedirectMap(
    await client.request(sitePath(siteId, "redirects"), {
      maximumResponseBytes: LIMITS.redirectMapResponseBytes,
    }),
    siteId,
  );
}

/** Reads the redirects frozen into the currently acknowledged staging release. */
export async function getStagedSiteRedirectMap(client, siteId) {
  const response = await client.request(sitePath(siteId, "redirects?staging=true"), {
    maximumResponseBytes: LIMITS.redirectMapResponseBytes,
  });
  const map = requireRedirectMap(response, siteId);
  const paths = response.pathsWaitingForMove ?? [];
  if (!isCanonicalUuid(response.stagingDeploymentId) || !isCanonicalUuid(response.outputReleaseId)
    || !Array.isArray(paths) || paths.some((path) => typeof path !== "string")) {
    throw new SiteAuthoringError("api.redirects_contract", "Taproot did not return an acknowledged staging redirect map.");
  }
  return {
    ...map, deploymentId: response.stagingDeploymentId, outputReleaseId: response.outputReleaseId, pathsWaitingForMove: paths,
  };
}

/**
 * Replaces the whole map. `expectedRevision` is the revision the map was read
 * at; the site refuses the write rather than dropping an entry a rename
 * recorded since.
 */
export async function replaceSiteRedirectMap(client, siteId, expectedRevision, entries) {
  return requireRedirectMap(
    await client.request(sitePath(siteId, "redirects"), {
      method: "PUT",
      body: { siteId, expectedRevision, entries: entries.map(toWireRedirectEntry) },
      // The reply is the whole replaced map, as large as the read.
      maximumResponseBytes: LIMITS.redirectMapResponseBytes,
    }),
    siteId,
  );
}

/**
 * The wire shape of one entry. `origin` is deliberately not sent: it is what
 * the site decided about a stored row, and echoing a pulled value back would
 * be asking to relabel a rename-recorded entry as one this workspace authored.
 */
function toWireRedirectEntry(entry) {
  return entry.kind === REDIRECT_KIND_GONE
    ? { path: entry.path, kind: REDIRECT_KIND_GONE_WIRE, status: GONE_STATUS }
    : {
      path: entry.path,
      kind: REDIRECT_KIND_REDIRECT_WIRE,
      target: entry.target,
      status: entry.status,
    };
}

function requireRedirectMap(value, siteId) {
  const response = requireObject(value, "api.redirects_contract", "site redirects");
  if (typeof response.revision !== "string" || response.revision === "") {
    throw new SiteAuthoringError(
      "api.redirects_contract",
      "Taproot returned a redirect map with no revision, so a later push could not be fenced against it.",
      { field: "revision" },
    );
  }
  if (typeof response.siteId === "string" && response.siteId !== "" && response.siteId !== siteId) {
    throw new SiteAuthoringError(
      "api.redirects_contract",
      "Taproot returned a redirect map for a different site.",
      { field: "siteId" },
    );
  }
  if (response.entries !== undefined && !Array.isArray(response.entries)) {
    throw new SiteAuthoringError("api.redirects_contract", "Taproot returned an invalid redirect entries list.");
  }
  const entries = response.entries ?? [];
  return {
    revision: response.revision,
    entries: entries.map((entry) => normalizeRedirectMapEntry(entry)),
  };
}

/**
 * Reads one entry off the wire. Transcoding omits proto default values, so an
 * absent `kind`, `status`, or `origin` is the enum's zero — which the contract
 * reads as a redirect, the default status, and path history respectively.
 */
function normalizeRedirectMapEntry(entry) {
  const source = requireObject(entry, "api.redirects_contract", "site redirect entry");
  const kind = source.kind === REDIRECT_KIND_GONE_WIRE ? REDIRECT_KIND_GONE : REDIRECT_KIND_REDIRECT;
  return {
    path: typeof source.path === "string" ? source.path : "",
    kind,
    target: kind === REDIRECT_KIND_GONE || typeof source.target !== "string" ? "" : source.target,
    status: Number.isSafeInteger(source.status) && source.status > 0
      ? source.status
      : kind === REDIRECT_KIND_GONE
      ? GONE_STATUS
      : DEFAULT_REDIRECT_STATUS,
    origin: source.origin === REDIRECT_ORIGIN_AUTHORED_WIRE
      ? REDIRECT_ORIGIN_AUTHORED
      : REDIRECT_ORIGIN_PATH_HISTORY,
  };
}

/**
 * GetSettings requires an explicit environment. Authenticated reads default
 * to draft here. Legal map comparisons also request production.
 */
export async function getSettingsGroup(client, siteId, settingsType, environment = SITE_ENVIRONMENT_DRAFT) {
  const search = query([["entityId", siteId], ["environment", environment]]);
  return requireObject(
    await client.request(`v1/settings/${encodeURIComponent(settingsType)}${search}`),
    "api.settings_contract",
    "settings",
  );
}

export async function setSetting(client, siteId, settingsType, setting, value) {
  await client.request("v1/setting", {
    method: "POST",
    body: { entityId: siteId, settingsType, setting, value },
  });
}

export async function saveSiteFooterSettings(client, siteId, footerSettings, expectedFooterDraftHash, authoringV3 = false) {
  const path = authoringV3 ? "authoring-v3/footer-settings" : "footer-settings";
  return requireObject(
    await client.request(sitePath(siteId, path), {
      method: "POST",
      body: { siteId, footerSettings, expectedFooterDraftHash },
    }),
    "api.footer_settings_contract",
    "footer settings",
  );
}

/**
 * The shape of a presentation revision as the site reports it (TR00807): the
 * server's SHA-256 over the presentation change set, lowercase hex. The CLI
 * never derives one — it records what it was told and sends it back — so this
 * is a containment check on a server string that reaches the manifest, not a
 * claim about how the value is computed.
 */
export const PRESENTATION_REVISION = HEX_DIGEST;

/**
 * Reads the site's draft presentation — the four theme-gated settings groups
 * as `GetSettings` projects them — with the revision a save must carry
 * (TR00807).
 */
export async function getSitePresentation(client, siteId) {
  return requireSitePresentation(await client.request(sitePath(siteId, "presentation")), siteId);
}

/**
 * Applies a presentation change set atomically (TR00807). `expectedRevision`
 * is the revision the workspace was pulled at. Surface contexts are saved
 * with the themes that declare them, independently of footer content. The
 * replayable POST answers a lost response as already current when the save
 * committed, and applies it when it did not.
 */
export async function saveSitePresentation(client, siteId, body, authoringV3 = false) {
  // Older servers accept unknown JSON fields on the scalar save. A structured
  // change needs its own binding so an older server refuses the whole request.
  const legacyPath = body.reusableBlockDefinitions !== undefined || body.articleEnd !== undefined
    ? "structured-presentation"
    : "presentation";
  const path = authoringV3 ? "authoring-v3/presentation" : legacyPath;
  const response = requireObject(
    await client.replaceablePost(sitePath(siteId, path), { body: { siteId, ...body } }),
    "api.presentation_contract",
    "presentation save",
  );
  return {
    applied: response.applied === true,
    presentation: requireSitePresentation(response.presentation, siteId),
  };
}

function requireSitePresentation(value, siteId) {
  const presentation = requireObject(value, "api.presentation_contract", "site presentation");
  if (!PRESENTATION_REVISION.test(presentation.revision ?? "")) {
    throw new SiteAuthoringError(
      "api.presentation_contract",
      "Taproot returned a presentation with no revision, so a later push could not be fenced against it.",
      { field: "revision" },
    );
  }
  if (typeof presentation.siteId === "string" && presentation.siteId !== "" && presentation.siteId !== siteId) {
    throw new SiteAuthoringError(
      "api.presentation_contract",
      "Taproot returned a presentation for a different site.",
      { field: "siteId" },
    );
  }
  return presentation;
}

export async function requestImageUpload(client, body) {
  return requireObject(
    await client.request("v1/images/request-upload", { method: "POST", body }),
    "api.image_contract",
    "image upload request",
  );
}

export async function confirmImageUpload(client, uploadId) {
  return requireObject(
    await client.request("v1/images/confirm-upload", { method: "POST", body: { uploadId } }),
    "api.image_contract",
    "image upload confirmation",
  );
}

export function normalizeImage(value) {
  const image = requireObject(value, "api.image_contract", "image");
  return {
    imageId: requireIdentifier(image.imageId, "api.image_contract", "image.imageId"),
    url: roundTrippedText(image.url),
    responsiveUrls: (Array.isArray(image.responsiveUrls) ? image.responsiveUrls : []).map((value) => {
      const responsive = requireObject(value, "api.image_contract", "image.responsiveUrls[]");
      return { minWidth: safeCount(responsive.minWidth), url: roundTrippedText(responsive.url) };
    }).filter((value) => value.url !== ""),
    width: safeCount(image.width),
    height: safeCount(image.height),
    processingState: enumValue(
      image.processingState,
      IMAGE_PROCESSING_STATES,
      IMAGE_PROCESSING_STATE_UNKNOWN,
      "api.image_state",
      "image processing state",
    ),
    uploadedName: text(image.uploadedName),
    // Empty when the read does not report it, so a caller refuses only a type it knows is wrong.
    imageType: text(image.imageType),
  };
}

export async function requestVideoUpload(client, siteId, body) {
  return requireObject(
    await client.request(sitePath(siteId, "videos/request-upload"), { method: "POST", body }),
    "api.video_contract",
    "video upload request",
  );
}

export async function confirmVideoUpload(client, siteId, uploadId) {
  return normalizeVideo(
    await client.request(sitePath(siteId, "videos/confirm-upload"), { method: "POST", body: { uploadId } }),
  );
}

/**
 * Copies a YouTube or Vimeo thumbnail into the site's images and returns that image,
 * which is still being processed (TR01109). `posterFromImage` shapes it for a component.
 */
export async function importVideoEmbedPoster(client, siteId, provider, videoId) {
  const response = requireObject(
    await client.request(sitePath(siteId, "videos/import-embed-poster"), {
      method: "POST",
      body: { provider, videoId },
    }),
    "api.video_contract",
    "video embed poster",
  );
  return normalizeImage(response.image);
}

/** The object a component's poster field holds, from an image whose processing is complete. */
export function posterFromImage(image) {
  return { imageId: image.imageId, src: image.url, urls: image.responsiveUrls, width: image.width, height: image.height, alt: "" };
}

export function normalizeVideo(value) {
  const video = requireObject(value, "api.video_contract", "video");
  return {
    videoId: requireCanonicalUuid(video.videoId, "api.video_contract", "video.videoId"),
    title: text(video.title),
    caption: text(video.caption),
    fileName: text(video.fileName),
    bytes: safeCount(video.bytes),
    durationMilliseconds: safeCount(video.durationMs),
    width: safeCount(video.width),
    height: safeCount(video.height),
    sourceUrl: text(video.sourceUrl),
  };
}

/**
 * The site's videos through `ListVideos`, paged like the image library and
 * bounded the same way. A video is ready the moment it is listed.
 */
export async function listVideos(client, siteId, requestOptions = {}) {
  const videos = [];
  let pageToken = "";
  for (let request = 0; request < MAXIMUM_LIST_REQUESTS; request += 1) {
    const search = query([["pageSize", LIST_PAGE_SIZE], ["pageToken", pageToken]]);
    const response = requireObject(
      await client.request(sitePath(siteId, `videos${search}`), requestOptions),
      "api.video_contract",
      "site videos",
    );
    const batch = Array.isArray(response.videos) ? response.videos : [];
    for (const entry of batch) videos.push(normalizeVideo(entry));
    pageToken = typeof response.nextPageToken === "string" ? response.nextPageToken : "";
    if (pageToken === "" || batch.length === 0) return { videos, truncated: false };
    if (videos.length >= MAXIMUM_IMAGES) break;
  }
  return { videos, truncated: true };
}

/**
 * Google Places autocomplete for a place review (TR01003). A key searches for
 * the site it was issued for; every search and the select that follows share
 * `sessionToken`, which is what groups them into one billed session.
 */
export async function searchPlaces(client, siteId, { text: searchText, sessionToken }) {
  const search = query([["query", searchText], ["siteId", siteId], ["sessionToken", sessionToken]]);
  const response = requireObject(
    await client.request(`v1/places/search${search}`),
    "api.place_contract",
    "place search",
  );
  return (Array.isArray(response.predictions) ? response.predictions : []).map((value) => {
    const prediction = requireObject(value, "api.place_contract", "place prediction");
    return {
      googlePlaceId: requireGooglePlaceId(prediction.googlePlaceId),
      name: text(prediction.name),
      formattedAddress: text(prediction.formattedAddress),
    };
  });
}

function requireGooglePlaceId(value) {
  if (!isGooglePlaceId(value)) {
    throw new SiteAuthoringError("api.place_contract", "Taproot returned an invalid googlePlaceId.", { field: "googlePlaceId" });
  }
  return value;
}

/** Records a prediction as a Taproot place, ending the search's billed session, and returns its id. */
export async function selectPlace(client, siteId, { googlePlaceId, sessionToken }) {
  const place = requireObject(
    await client.request("v1/places/select", {
      method: "POST",
      body: { siteId, googlePlaceId, sessionToken },
    }),
    "api.place_contract",
    "selected place",
  );
  return {
    // Any UUID version: the server mints place ids.
    placeId: requireIdentifier(place.id, "api.place_contract", "id"),
    name: text(place.name),
    category: text(place.category),
    address: text(place.address),
    city: text(place.city),
    region: text(place.region),
    country: text(place.country),
  };
}

function normalizeSiteCategory(value) {
  const state = requireObject(value, "api.place_contract", "site place category");
  return {
    placeId: requireIdentifier(state.placeId, "api.place_contract", "placeId"),
    category: text(state.category),
    placeCategory: text(state.placeCategory),
    isOverride: state.isOverride === true,
  };
}

/** Sets this site's own category for a place; the place itself and other sites are unchanged. */
export async function setPlaceCategory(client, siteId, { placeId, category }) {
  return normalizeSiteCategory(
    await client.request(sitePath(siteId, `places/${encodeURIComponent(placeId)}/category`), {
      method: "PUT",
      body: { siteId, placeId, category },
    }),
  );
}

/** Removes this site's category for a place, so the place's own category applies again. */
export async function clearPlaceCategory(client, siteId, { placeId }) {
  return normalizeSiteCategory(
    await client.request(sitePath(siteId, `places/${encodeURIComponent(placeId)}/category`), { method: "DELETE" }),
  );
}

/** The closed list of place categories, in Taproot's order. */
export async function listPlaceCategories(client) {
  const response = requireObject(
    await client.request(`v1/standard-types${query([["typeGroup", "place_category"], ["maxResults", 1000]])}`),
    "api.place_contract",
    "place categories",
  );
  return (Array.isArray(response.standardTypes) ? response.standardTypes : [])
    .map((type) => text(requireObject(type, "api.place_contract", "place category").name))
    .filter((name) => name !== "");
}

function imageListQuery(imageIds, libraryOnly, pageToken) {
  // Asking by id reads exactly those images, whatever their purpose. The library lists the
  // owner's own images only, so a copied embed poster is never in it.
  return imageIds.length > 0
    ? query([["imageIds", imageIds], ["libraryOnly", libraryOnly || undefined]])
    : query([["pageSize", LIST_PAGE_SIZE], ["pageToken", pageToken]]);
}

/**
 * Processing is observed through `ListSiteImages`; `GetImageById` is
 * session-only under TR00602's read list, so a key-authorized client watches
 * the library rather than one image.
 *
 * `imageIds` (at most 100) reads exactly those images instead of the library, in any
 * purpose: the way to watch an image the library never lists, such as the embed
 * poster the server copied for a push. `libraryOnly` narrows that read to the library's own images, so a poster
 * is absent (TR01479).
 *
 * `requestOptions` carries a poller's `{ deadline, now }` into *every* page of
 * the listing. Without it a single read of a large library could spend far more
 * than the caller's whole budget — the page bound alone permits hundreds of
 * requests, each with its own request timeout and retry budget — and the
 * deadline would only be noticed once the read finally returned.
 */
export async function listSiteImages(client, siteId, requestOptions = {}, { imageIds = [], libraryOnly = false } = {}) {
  const images = [];
  let pageToken = "";
  let summary = { totalImages: 0, processingImages: 0 };
  for (let request = 0; request < MAXIMUM_LIST_REQUESTS; request += 1) {
    const search = imageListQuery(imageIds, libraryOnly, pageToken);
    const response = requireObject(
      await client.request(sitePath(siteId, `images${search}`), requestOptions),
      "api.image_contract",
      "site images",
    );
    summary = {
      totalImages: safeCount(response.totalImages),
      processingImages: safeCount(response.processingImages),
    };
    const batch = Array.isArray(response.images) ? response.images : [];
    for (const entry of batch) {
      const record = requireObject(entry, "api.image_contract", "image library entry");
      const image = normalizeImage(record.image);
      images.push({
        ...image,
        // The entry-level state is the library's authority; the embedded image
        // carries the same value and is the fallback when the entry omits it.
        processingState: enumValue(
          record.processingState,
          IMAGE_PROCESSING_STATES,
          image.processingState,
          "api.image_state",
          "image processing state",
        ),
        processingFailureReason: text(record.processingFailureReason),
      });
    }
    pageToken = typeof response.nextPageToken === "string" ? response.nextPageToken : "";
    if (pageToken === "" || batch.length === 0) return { images, summary, truncated: false };
    if (images.length >= MAXIMUM_IMAGES) break;
  }
  return { images, summary, truncated: true };
}

function normalizeDescriptionImage(value, siteId, expectedImageId) {
  const code = "api.image_description_contract";
  const record = requireObject(value, code, "image library entry");
  const wire = requireObject(record.image, code, "image");
  const image = normalizeImage(wire);
  if (!isImageId(image.imageId) || wire.siteId !== siteId
    || wire.ownershipScope !== IMAGE_OWNERSHIP_SCOPE_SITE
    || (expectedImageId !== undefined && image.imageId !== expectedImageId)) {
    throw new SiteAuthoringError(code, "Taproot returned an image outside the requested site library.");
  }
  const descriptionRevision = imageDescriptionRevision(wire.descriptionRevision ?? "0");
  const defaultDescription = wire.defaultDescription === undefined || wire.defaultDescription === null || wire.defaultDescription === ""
    ? null : wire.defaultDescription;
  if (descriptionRevision === undefined || (defaultDescription !== null
    && (typeof defaultDescription !== "string" || !defaultDescription.isWellFormed()))) {
    throw new SiteAuthoringError(code, "Taproot returned invalid image description metadata.");
  }
  return {
    imageId: image.imageId,
    uploadedName: image.uploadedName,
    defaultDescription,
    descriptionRevision,
    width: image.width,
    height: image.height,
    processingState: image.processingState,
    previewUrl: safeImagePreviewUrl(image.url),
    responsivePreviewUrls: image.responsiveUrls.slice(0, 8)
      .map((url) => ({ minWidth: url.minWidth, url: safeImagePreviewUrl(url.url) }))
      .filter((url) => url.url !== ""),
  };
}

/** One bounded page, filtered by the server before its cursor is applied. */
export async function listSiteImageDescriptions(client, siteId, { pageSize, pageToken, missingDescription, descriptionQuery }) {
  const response = requireObject(await client.request(sitePath(siteId, `images${query([
    ["pageSize", pageSize], ["pageToken", pageToken], ["missingDescription", missingDescription || undefined],
    ["descriptionQuery", descriptionQuery],
  ])}`)), "api.image_description_contract", "site images");
  if (response.images !== undefined && !Array.isArray(response.images))
    throw new SiteAuthoringError("api.image_description_contract", "Taproot returned an invalid image list.");
  if (response.nextPageToken !== undefined && typeof response.nextPageToken !== "string")
    throw new SiteAuthoringError("api.image_description_contract", "Taproot returned an invalid image cursor.");
  return {
    items: (response.images ?? []).map((entry) => normalizeDescriptionImage(entry, siteId)),
    nextPageToken: response.nextPageToken ?? "",
    totalImages: safeCount(response.totalImages),
  };
}

const IMAGE_IDS_PER_REQUEST = 100;

/**
 * Reads this site's own images by id, for the description and revision a Site Health fix needs (TR01363).
 *
 * Each batch of 100 succeeds or fails on its own: a failed or denied batch puts its ids in `failedIds` and never
 * throws, so one bad batch does not hide the rest. `refusalKinds` lists the distinct `ApiError.refusalKind()` values
 * seen, and `refusalError` is the first `credential_rejected` or `cli_outdated` refusal, for a caller that must
 * fail with its server description. A cancelled run is rethrown. The server returns only this site's own images,
 * so an id in a successful batch that is not returned (deleted, owned by another site, or owned media such as a
 * copied video poster, which `libraryOnly` leaves out because no description can be set on it) is simply absent from
 * `images`. A default that is empty or `null` on the wire is absent here.
 */
export async function listSiteImagesByIds(client, siteId, imageIds) {
  const ids = [...new Set(imageIds)];
  const images = [];
  const failedIds = [];
  const refusalKinds = [];
  let refusalError;
  for (let start = 0; start < ids.length; start += IMAGE_IDS_PER_REQUEST) {
    const batch = ids.slice(start, start + IMAGE_IDS_PER_REQUEST);
    try {
      const response = requireObject(
        await client.request(sitePath(siteId, `images${query([["imageIds", batch], ["libraryOnly", true]])}`)),
        "api.image_description_contract",
        "site images",
      );
      if (response.images !== undefined && !Array.isArray(response.images)) {
        throw new SiteAuthoringError("api.image_description_contract", "Taproot returned an invalid image list.");
      }
      const read = (response.images ?? []).map((entry) => normalizeDescriptionImage(entry, siteId));
      for (const image of read) {
        if (!batch.includes(image.imageId)) continue;
        images.push({
          imageId: image.imageId,
          name: image.uploadedName,
          descriptionRevision: image.descriptionRevision,
          ...(image.defaultDescription === null ? {} : { defaultDescription: image.defaultDescription }),
        });
      }
    } catch (error) {
      if (!(error instanceof SiteAuthoringError) || error.code === "site.cancelled") throw error;
      failedIds.push(...batch);
      if (error instanceof ApiError) {
        const kind = error.refusalKind();
        if (!refusalKinds.includes(kind)) refusalKinds.push(kind);
        if (refusalError === undefined && (kind === REFUSAL_CREDENTIAL_REJECTED || kind === REFUSAL_CLI_OUTDATED)) {
          refusalError = error;
        }
      }
    }
  }
  return { images, failedIds, refusalKinds, ...(refusalError === undefined ? {} : { refusalError }) };
}

export async function getSiteImageDescription(client, siteId, imageId) {
  return normalizeDescriptionImage(
    await client.request(sitePath(siteId, `images/${encodeURIComponent(imageId)}`)), siteId, imageId);
}

export async function updateSiteImageDescription(client, siteId, imageId, body) {
  return normalizeDescriptionImage(await client.request(sitePath(siteId, `images/${encodeURIComponent(imageId)}/description`), {
    method: "PATCH", body,
  }), siteId, imageId);
}

/**
 * One release's stored Site Health report, authorized by Content (`site.pages.edit_any`). It reads what the release
 * stored when it was generated and never recomputes it, so it does not reflect edits made since. With no
 * `deploymentId` it is the acknowledged production release; with one, that staged release.
 */
function healthLegalGroups(links, code, text) {
  return (links?.groups ?? []).map((group) => ({
    ruleId: text(group.ruleId), subject: text(group.subject), severity: "warning",
    affectedPages: (group.affectedPages ?? []).map((page) => ({
      pageId: requireCanonicalUuid(page.pageId, code, "pageId"), path: text(page.path), title: text(page.title),
    })),
  }));
}

export async function getSiteHealth(client, siteId, { deploymentId: requestedDeploymentId, includeImagePageResourceIds = false } = {}) {
  const code = "api.site_health_contract";
  const healthQuery = query([
    ["deploymentId", requestedDeploymentId],
    ["includeImagePageResourceIds", includeImagePageResourceIds || undefined],
  ]);
  const response = requireObject(
    await client.request(
      sitePath(siteId, `health${healthQuery}`),
      includeImagePageResourceIds ? { maximumResponseBytes: LIMITS.siteHealthComparisonResponseBytes } : undefined,
    ),
    code,
    "site-health report",
  );
  // Proto3 omits empty repeated fields and zero counts. A present non-array is a
  // bad report, not evidence that the site is healthy.
  if (response.findings !== undefined && !Array.isArray(response.findings)) {
    throw new SiteAuthoringError(code, "Taproot returned an invalid findings list.", { field: "findings" });
  }
  const count = (value, field) => {
    if (value === undefined) return 0;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new SiteAuthoringError(code, `Taproot returned an invalid ${field}.`, { field });
    }
    return value;
  };
  const severities = {
    SITE_FINDING_SEVERITY_ERROR: "error",
    SITE_FINDING_SEVERITY_WARNING: "warning",
  };
  const findings = (response.findings ?? []).map((entry) => {
    const finding = requireObject(entry, code, "finding");
    const severity = severities[finding.severity];
    if (typeof finding.ruleId !== "string" || severity === undefined) {
      throw new SiteAuthoringError(code, "Taproot returned a finding with no rule or severity.", { field: "findings" });
    }
    return {
      ruleId: finding.ruleId,
      severity,
      ...(finding.pageId === undefined || finding.pageId === "" ? {} : {
        pageId: requireCanonicalUuid(finding.pageId, code, "pageId"),
        pageTitle: text(finding.pageTitle),
        pagePath: text(finding.pagePath),
      }),
      subject: text(finding.subject),
      detail: text(finding.detail),
    };
  });
  // Compared across two reports, so built from the wire values themselves: `subject` above is cut for display, and
  // two long subjects that differ only after the cut must not compare equal (TR01363).
  const findingKeys = (response.findings ?? []).map((entry) =>
    [entry.ruleId, entry.pageId ?? "", typeof entry.subject === "string" ? entry.subject : ""].join("\u0000"));
  const statuses = new Set(["not_checked", "complete", "incomplete", "unsupported"]);
  const status = statuses.has(response.status) ? response.status : "unknown";
  const optionalId = (value, field) => value === undefined || value === "" ? undefined : requireCanonicalUuid(value, code, field);
  const deploymentId = optionalId(response.deploymentId, "deploymentId");
  const outputReleaseId = optionalId(response.outputReleaseId, "outputReleaseId");
  const claimsAssessment = status === "complete" || status === "incomplete" && Boolean(deploymentId || outputReleaseId);
  if (claimsAssessment && (!deploymentId || !outputReleaseId || !CANONICAL_TIMESTAMP.test(response.checkedAt ?? "")
    || typeof response.inputHash !== "string" || !/^[0-9a-f]{64}$/u.test(response.inputHash)
    || typeof response.ruleVersion !== "string" || response.ruleVersion === ""
    || !Array.isArray(response.coverage) || response.coverage.length === 0)) {
    throw new SiteAuthoringError(code, "Taproot returned an assessed report without its immutable deployment identity.");
  }
  if (response.coverage !== undefined && (!Array.isArray(response.coverage) || response.coverage.some(area => typeof area !== "string"))) {
    throw new SiteAuthoringError(code, "Taproot returned invalid health coverage.", { field: "coverage" });
  }
  if (response.images !== undefined && !Array.isArray(response.images)) {
    throw new SiteAuthoringError(code, "Taproot returned invalid image findings.", { field: "images" });
  }
  const images = (response.images ?? []).map(value => {
    const image = requireObject(value, code, "image finding");
    if (!Array.isArray(image.affectedPages) || image.affectedPages.length === 0) {
      throw new SiteAuthoringError(code, "Taproot returned an image finding without affected pages.");
    }
    return {
      imageId: requireCanonicalUuid(image.imageId, code, "imageId"), name: text(image.name),
      previewUrl: safeImagePreviewUrl(image.previewUrl),
      affectedPages: image.affectedPages.map(page => ({
        pageId: requireCanonicalUuid(page?.pageId, code, "affectedPages.pageId"),
        title: text(page?.title), path: text(page?.path),
        ...(page?.resourceId === undefined ? {} : {
          resourceId: requireCanonicalUuid(page.resourceId, code, "affectedPages.resourceId"),
        }),
      })),
    };
  });
  const errors = count(response.errorCount, "errorCount");
  const warnings = count(response.warningCount, "warningCount");
  const keptErrors = findings.filter(finding => finding.severity === "error").length;
  const legalLinks = healthLegalGroups(response.legalLinks, code, text);
  const keptWarnings = findings.length - keptErrors + images.length + legalLinks.length;
  if (claimsAssessment && (errors < keptErrors || warnings < keptWarnings ||
      response.truncated !== true && (errors !== keptErrors || warnings !== keptWarnings))) {
    throw new SiteAuthoringError(code, "Taproot returned health totals that disagree with the stored findings.");
  }
  return {
    findings, findingKeys, images, legalLinks, status, assessmentKnown: status !== "unknown",
    currentPrivacy: text(response.currentPrivacy),
    ...(deploymentId ? { deploymentId } : {}), ...(outputReleaseId ? { outputReleaseId } : {}),
    inputHash: text(response.inputHash), checkedAt: text(response.checkedAt), ruleVersion: text(response.ruleVersion),
    coverage: response.coverage ?? [], assessedPageCount: count(response.assessedPageCount, "assessedPageCount"),
    environment: response.environment === "staging" ? "staging" : "production",
    stagedDeploymentId: optionalId(response.stagedDeploymentId, "stagedDeploymentId"),
    errorCount: errors,
    warningCount: warnings,
    pageCount: count(response.pageCount, "pageCount"),
    truncated: response.truncated === true,
  };
}

/** Use the same changed release set the Deployments page selects. */
export async function getDeploySelection(client, siteId) {
  const code = "api.deploy_review_contract";
  const review = requireObject(await client.request(sitePath(siteId, "deploy/review")), code, "deploy review");
  const repeated = (value, field) => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new SiteAuthoringError(code, `Taproot returned an invalid ${field}.`, { field });
    return value;
  };
  const stagedPageIds = repeated(review.stagedPages, "stagedPages").map((page) =>
    requireCanonicalUuid(page?.pageId, code, "stagedPages.pageId")
  );
  const changed = repeated(review.settingsChanges, "settingsChanges").filter((group) => {
    requireObject(group, code, "settings change");
    if (!CANDIDATE_SELECTABLE_SETTINGS_TYPES.includes(group.settingsType)) {
      throw new SiteAuthoringError(code, "Taproot returned an unsupported candidate settings group.");
    }
    const settings = repeated(group.changes, "settings changes");
    const reusableBlocks = repeated(group.reusableBlockChanges, "reusable block changes");
    const articleEnd = group.articleEndChange === undefined
      ? undefined : requireObject(group.articleEndChange, code, "article-end change");
    return settings.length > 0 || reusableBlocks.length > 0 || articleEnd !== undefined;
  });
  if (review.navigationChanged !== undefined && typeof review.navigationChanged !== "boolean") {
    throw new SiteAuthoringError(code, "Taproot returned an invalid navigation change flag.");
  }
  return {
    stagedPageIds: [...new Set(stagedPageIds)],
    selectedSettingsTypes: CANDIDATE_SELECTABLE_SETTINGS_TYPES.filter((type) =>
      changed.some((group) => group.settingsType === type)
    ),
    includeNavigation: review.navigationChanged === true,
    ...scheduledPagesOf(repeated(review.scheduledPages, "scheduledPages")),
  };
}

// Approved pages the review leaves out because a schedule will publish them.
function scheduledPagesOf(pages) {
  if (pages.length === 0) return {};
  return {
    scheduledPages: pages.map((page) => ({
      pageId: text(page?.pageId),
      path: text(page?.path) || "/",
      ...normalizeScheduleSummary(page?.schedule),
    })),
  };
}

export async function getPublishingReadiness(client, siteId, selection = {}) {
  // A body, not a query: the exact selection can run past a URL's limit, and the
  // estimate must plan the pages the deploy will stage (TR01201).
  const response = requireObject(
    await client.request(sitePath(siteId, "publishing/readiness"), {
      method: "POST",
      body: {
        stagedPageIds: selection.stagedPageIds,
        selectedSettingsTypes: selection.selectedSettingsTypes,
        includeNavigation: selection.includeNavigation,
        useExactPageSelection: selection.useExactPageSelection,
        includePageEstimate: selection.includePageEstimate,
        allowFailedPreview: selection.allowFailedPreview,
      },
    }),
    "api.readiness_contract",
    "publishing readiness",
  );
  const blockers = (Array.isArray(response.blockers) ? response.blockers : []).map((blocker) => ({
    imageId: typeof blocker?.imageId === "string" ? blocker.imageId : "",
    uploadedName: text(blocker?.uploadedName),
    state: typeof blocker?.state === "string" ? blocker.state : "PAGE_PUBLISHING_READINESS_STATE_UNKNOWN",
    message: text(blocker?.message),
  }));
  return {
    state: typeof response.state === "string" ? response.state : "PAGE_PUBLISHING_READINESS_STATE_UNKNOWN",
    navigationReadiness: normalizeNavigationReadiness(response.navigationReadiness),
    approvedPageCount: safeCount(response.approvedPageCount),
    selectedPageCount: safeCount(response.selectedPageCount),
    blockedPageCount: safeCount(response.blockedPageCount),
    protectedCarryCount: safeCount(response.protectedCarryCount),
    hasCandidateChanges: response.hasCandidateChanges === true,
    hasSuccessfulStagingDeployment: response.hasSuccessfulStagingDeployment === true,
    productionDomainVerified: typeof response.productionDomainVerified === "boolean" ? response.productionDomainVerified : undefined,
    stagedReleaseUpdateState: text(response.stagedReleaseUpdateState),
    stagedReleaseUpdateMessage: text(response.stagedReleaseUpdateMessage),
    // Site-wide inputs frozen with every release that differ from production's.
    redirectsChanged: response.redirectsChanged === true,
    formsChanged: response.formsChanged === true,
    videosChanged: response.videosChanged === true,
    // The pages staging this candidate would generate, which is the number charged (TR01201).
    // Absent unless asked for and the candidate could be planned.
    pageEstimate: pageEstimate(response),
    blockers,
  };
}

/**
 * The server's plan for a candidate: the pages staging it generates, the
 * allowance left this period and when it resets. The CLI never computes any of
 * it; limit, remaining and period end are null for an unlimited license.
 */
function pageEstimate(response) {
  if (!Number.isSafeInteger(response.plannedPageCount) || response.plannedPageCount < 0) return null;
  const periodEnd = typeof response.pagesGeneratedPeriodEnd === "string"
    ? new Date(response.pagesGeneratedPeriodEnd)
    : undefined;
  return {
    plannedPageCount: response.plannedPageCount,
    pagesGeneratedLimit: Number.isSafeInteger(response.pagesGeneratedLimit) ? response.pagesGeneratedLimit : null,
    pagesGeneratedRemaining: Number.isSafeInteger(response.pagesGeneratedRemaining)
      ? response.pagesGeneratedRemaining
      : null,
    periodEnd: periodEnd !== undefined && !Number.isNaN(periodEnd.getTime()) ? periodEnd.toISOString() : null,
    exceedsAllowance: response.plannedPagesExceedAllowance === true,
  };
}

const pagesLabel = (count) => `${count.toLocaleString("en-US")} ${count === 1 ? "page" : "pages"}`;

/**
 * The one line that states a candidate's plan in pages (TR01201), shared by the
 * progress output and the refusal so the two never word it differently.
 */
export function describePageEstimate(estimate) {
  const generates = `This will generate ${pagesLabel(estimate.plannedPageCount)}`;
  if (estimate.pagesGeneratedLimit === null || estimate.pagesGeneratedRemaining === null) return generates;
  const left = `${estimate.pagesGeneratedRemaining.toLocaleString("en-US")} of ${
    estimate.pagesGeneratedLimit.toLocaleString("en-US")
  } left this period`;
  const resets = estimate.periodEnd === null ? "" : ` (resets ${estimate.periodEnd})`;
  return `${generates} · ${left}${resets}`;
}

const STAGING_UNAVAILABLE_MESSAGE = "Staging is not available here yet.";
export const STAGING_HOSTING_UNAVAILABLE = `${STAGING_UNAVAILABLE_MESSAGE} `
  + "On a local Taproot stack, check its user-content domain configuration.";

function normalizeStagingPreviewUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SiteAuthoringError(
      "api.staging_preview_contract",
      "Taproot returned an invalid staging preview URL.",
      { field: "stagingUrl" },
    );
  }
  if (
    url.protocol !== "https:"
    || !CANONICAL_HOST.test(url.hostname)
    || url.port !== ""
    || url.username !== ""
    || url.password !== ""
    || url.pathname !== "/"
    || url.search !== ""
    || url.hash !== ""
  ) {
    throw new SiteAuthoringError(
      "api.staging_preview_contract",
      "Taproot returned an invalid staging preview URL.",
      { field: "stagingUrl" },
    );
  }
  return `https://${url.hostname}/`;
}

export async function getStagingPreviewStatus(client, siteId) {
  const response = requireObject(
    await client.request(sitePath(siteId, "staging-preview/status")),
    "api.staging_preview_contract",
    "staging preview status",
  );
  const ready = response.ready === undefined ? false : response.ready;
  const deploymentId = response.currentAcknowledgedStagingDeploymentId ?? "";
  if (
    response.siteId !== siteId || typeof ready !== "boolean"
    || (response.hasStagedRelease !== undefined && typeof response.hasStagedRelease !== "boolean")
    || (deploymentId !== "" && !isCanonicalUuid(deploymentId))
    || (response.suggestAuthoringPromotionRetry !== undefined && typeof response.suggestAuthoringPromotionRetry !== "boolean")
    || (response.stagingPointerPending !== undefined && typeof response.stagingPointerPending !== "boolean")
  ) {
    throw new SiteAuthoringError(
      "api.staging_preview_contract",
      "Taproot returned an invalid staging preview status response.",
    );
  }
  // Both fields are absent from an older server, and the acknowledgement time is also absent while a pointer is
  // pending or none was ever acknowledged (TR01485 F11).
  const acknowledgedAt = response.currentAcknowledgedStagingAt === undefined
    ? undefined
    : requireCanonicalTimestamp(response.currentAcknowledgedStagingAt, "api.staging_preview_contract", "currentAcknowledgedStagingAt");
  const releaseStatus = {
    ...(response.hasStagedRelease === undefined ? {} : { hasStagedRelease: response.hasStagedRelease }),
    ...(deploymentId === "" ? {} : { currentAcknowledgedStagingDeploymentId: deploymentId }),
    ...(acknowledgedAt === undefined ? {} : { currentAcknowledgedStagingAt: acknowledgedAt.value }),
    ...(response.stagingPointerPending === undefined ? {} : { stagingPointerPending: response.stagingPointerPending }),
    ...(response.suggestAuthoringPromotionRetry === true ? { suggestAuthoringPromotionRetry: true } : {}),
  };
  if (!ready) return { ready: false, stagingUrl: "", ...releaseStatus };

  return { ready: true, stagingUrl: normalizeStagingPreviewUrl(response.stagingUrl), ...releaseStatus };
}

// The server accepts 2048, but the edge appends a check parameter before its own 2048 test.
const STAGING_RETURN_PATH_MAXIMUM = 2_000;
const STAGING_HANDOFF_PARAMETER = "__taproot_preview_handoff";
// Transport-owned query keys the server refuses in a return path (StagingPreviewProtocol).
const STAGING_RESERVED_QUERY_KEYS = new Set([
  STAGING_HANDOFF_PARAMETER,
  "__taproot_preview_check",
  "__taproot_preview_denied",
]);

/**
 * A page path for `staging review --path`, as the same-origin return path the
 * server accepts (TR01230). `about`, `/about` and `posts/one?draft=true` all
 * work; the rules mirror `StagingPreviewProtocol.TryValidateReturnPath`, so a
 * path the server would refuse is refused here before any request.
 */
export function normalizeStagingReviewPath(value) {
  const invalid = (reason) =>
    new SiteAuthoringError(
      "staging.review_path_invalid",
      `A review path must be a page path on this site, such as 'about' or '/posts/one'; ${reason}.`,
      { field: "reviewPath", exitCode: 2 },
    );
  if (typeof value !== "string" || value.length === 0) throw invalid("it is empty");
  // URL parsing drops edge whitespace, so the server's URL would no longer match the path asked for.
  if (value !== value.trim()) throw invalid("it must not start or end with whitespace");
  const path = value.startsWith("/") ? value : `/${value}`;
  if (path.length > STAGING_RETURN_PATH_MAXIMUM) throw invalid("it is too long");
  // Checked before URL parsing, which would throw on some of these (such as '/\\') instead of naming the problem.
  if (path.includes("#") || path.includes("\\") || /[\u0000-\u001f\u007f-\u009f]/u.test(path)) {
    throw invalid("it must not contain a fragment, a backslash or control characters");
  }
  if (path.startsWith("//")) throw invalid("it must not start with two slashes");
  const queryStart = path.indexOf("?");
  if (queryStart >= 0) {
    for (const pair of path.slice(queryStart + 1).split("&")) {
      const separator = pair.indexOf("=");
      const rawName = separator < 0 ? pair : pair.slice(0, separator);
      let name = rawName;
      try {
        name = decodeURIComponent(rawName.replaceAll("+", " "));
      } catch {
        // A malformed escape cannot spell a reserved key once decoded; compare the raw text.
      }
      if (STAGING_RESERVED_QUERY_KEYS.has(name.toLowerCase())) throw invalid("it names a reserved preview parameter");
    }
  }
  let resolved;
  try {
    resolved = new URL(path, "https://staging.invalid");
  } catch {
    throw invalid("it is not a valid path");
  }
  // Dot segments can resolve to '//x'; the edge refuses that after spending the single-use handoff.
  if (resolved.pathname.startsWith("//")) {
    throw invalid("it must not resolve to a path starting with two slashes");
  }
  // The edge re-encodes the path and query and adds its own check parameter before its length test.
  resolved.searchParams.set("__taproot_preview_check", "1");
  if (resolved.pathname.length + resolved.search.length > 2_048) throw invalid("it is too long once encoded");
  return path;
}

/**
 * Mint a site-bound handoff; its URL is emitted only in final operational JSON.
 * `returnPath` is the page the browser lands on after the handoff is consumed;
 * `deadline` lets a bounded wait (the served-release poller) cap the mint too.
 */
export async function mintStagingPreviewHandoff(client, siteId, { now = Date.now, returnPath = "/", deadline } = {}) {
  const code = "api.staging_handoff_contract";
  const result = requireObject(
    await client.request(sitePath(siteId, "staging-preview:mint-handoff"), {
      method: "POST",
      body: { siteId, ...(returnPath === "/" ? {} : { returnPath }) },
      // A poller's budget reaches the mint, so a slow API cannot stretch a bounded wait.
      ...(deadline === undefined ? {} : { deadline, now }),
    }),
    code,
    "staging handoff",
  );
  let origin;
  let url;
  try {
    origin = new URL(result.stagingUrl);
    url = new URL(result.url);
  } catch {
    throw new SiteAuthoringError(code, "Taproot returned an invalid staging handoff URL.");
  }
  const expires = requireCanonicalTimestamp(result.handoffExpiresAt, code, "handoffExpiresAt");
  const current = now();
  // The URL is the requested path plus the handoff token as the last query parameter.
  const expectedUrl = new URL(returnPath, "https://staging.invalid");
  const expectedQuery = expectedUrl.search.replace(/^\?/u, "").replace(/&$/u, "");
  const tokenQuery = new RegExp(`^\\?(?:(.*)&)?${STAGING_HANDOFF_PARAMETER}=([A-Za-z0-9_-]{43})$`, "u")
    .exec(url.search);
  if (
    result.siteId !== siteId || origin.protocol !== "https:" || !CANONICAL_HOST.test(origin.hostname)
    || origin.port || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash
    || url.origin !== origin.origin || url.username || url.password || url.pathname !== expectedUrl.pathname
    || url.hash || tokenQuery === null || (tokenQuery[1] ?? "") !== expectedQuery
    || expires.milliseconds <= current - AUTHORING_PREVIEW_CLOCK_SKEW_MILLISECONDS
    || expires.milliseconds > current + AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS
        + AUTHORING_PREVIEW_CLOCK_SKEW_MILLISECONDS
  ) {
    throw new SiteAuthoringError(
      code,
      "Taproot returned a staging handoff outside its site, host or lifetime contract.",
    );
  }
  return { stagingUrl: origin.href, url: url.href, handoffExpiresAt: expires.value };
}

function normalizePhaseTimings(history) {
  if (history === undefined || history === null) return { known: false };
  const code = "api.deployment_phase_contract";
  requireObject(history, code, "deployment phase history");
  if (
    !Array.isArray(history.phases) || history.phases.length === 0 || history.phases.length > 32
    || (history.truncated !== undefined && typeof history.truncated !== "boolean")
  ) {
    throw new SiteAuthoringError(code, "Taproot returned an invalid deployment phase history.");
  }
  const phases = history.phases.map((phase) => {
    requireObject(phase, code, "deployment phase");
    return {
      status: enumValue(phase.status, DEPLOYMENT_STATUSES, DEPLOYMENT_STATUS_QUEUED, code, "phase status"),
      at: requireCanonicalTimestamp(phase.enteredAt, code, "phase.enteredAt"),
    };
  });
  return {
    known: true,
    truncated: history.truncated === true,
    phases: phases.map((phase, index) => {
      const next = phases[index + 1];
      if (next && (next.at.milliseconds < phase.at.milliseconds || next.status === phase.status)) {
        throw new SiteAuthoringError(code, "Taproot returned unordered or duplicate deployment phase evidence.");
      }
      return {
        status: phase.status,
        enteredAt: phase.at.value,
        ...(next ? { endedAt: next.at.value, durationMilliseconds: next.at.milliseconds - phase.at.milliseconds } : {}),
      };
    }),
  };
}

export function normalizeDeployment(value) {
  const deployment = requireObject(value, "api.deployment_contract", "deployment");
  return {
    id: requireIdentifier(deployment.id, "api.deployment_contract", "deployment.id"),
    siteId: typeof deployment.siteId === "string" ? deployment.siteId : "",
    // `DEPLOYMENT_STATUS_QUEUED` is the zero member, so an omitted status is a
    // queued deployment rather than an unknown one.
    status: enumValue(
      deployment.status,
      DEPLOYMENT_STATUSES,
      DEPLOYMENT_STATUS_QUEUED,
      "api.deployment_status",
      "deployment status",
    ),
    environment: typeof deployment.environment === "string"
      ? deployment.environment
      : "DEPLOYMENT_ENVIRONMENT_UNKNOWN",
    startedAt: text(deployment.startedAt),
    completedAt: text(deployment.completedAt),
    errorMessage: text(deployment.errorMessage),
    ...(deployment.stagingReset === true ? { stagingReset: true } : {}),
    ...scheduledReleaseOf(deployment),
    pageCount: safeCount(deployment.pageCount),
    pagesGenerated: optionalCount(deployment.pagesGenerated),
    phaseTimings: normalizePhaseTimings(deployment.phaseHistory),
    // Identical requests coalesced into this deployment inside its settling
    // window (TR00839). Zero for a deployment that never anchored one.
    coalescedRequestCount: safeCount(deployment.coalescedRequestCount),
  };
}

/**
 * Reads one page of the deployment log. Unlike the page and image listings this
 * deliberately does *not* paginate — a deployment history is unbounded and only
 * its recent end is interesting — so it reports `truncated` and lets the caller
 * say so rather than presenting one page's size as the site's total.
 */
export async function listDeployments(
  client,
  siteId,
  { environment, pageSize = DEPLOYMENT_PAGE_SIZE, pageToken } = {},
  requestOptions = {},
) {
  const response = requireObject(
    await client.request(
      sitePath(
        siteId,
        `deployments${
          query([
            ["pageSize", pageSize],
            ["environment", environment],
            ["pageToken", pageToken],
          ])
        }`,
      ),
      requestOptions,
    ),
    "api.deployment_contract",
    "site deployments",
  );
  return {
    deployments: (Array.isArray(response.deployments) ? response.deployments : []).map(normalizeDeployment),
    truncated: typeof response.nextPageToken === "string" && response.nextPageToken !== "",
    nextPageToken: typeof response.nextPageToken === "string" ? response.nextPageToken : "",
  };
}

export async function deploySite(client, siteId, body) {
  return await requestDeployment(client, siteId, "deploy", body);
}

export async function resetSiteStaging(client, siteId) {
  return await requestDeployment(client, siteId, "deployments/staging/reset", { siteId });
}

function deploymentCandidateRefusal(error) {
  if (error.hasField("LegalMapUndeployed")) {
    const nextStep = LEGAL_MAP_DEPLOYMENT;
    return new SiteAuthoringError(
      "legal.map_undeployed",
      `This staging selection includes undeployed legal document assignments. ${nextStep}`,
      { field: "legalDocuments", status: error.status, nextStep },
    );
  }
  if (error.hasField("AuthoringPreviewFailed")) {
    return new SiteAuthoringError(
      "deploy.preview_failed",
      (error.descriptionFor("AuthoringPreviewFailed") ?? "A retained preview of a selected page failed.")
        + " Use --allow-failed-preview only to explicitly override this refusal.",
      { field: "AuthoringPreviewFailed", status: error.status },
    );
  }
  if (error.refusalKind() === REFUSAL_UNCLASSIFIED && error.hasField("Hosting")) {
    const detail = error.descriptionFor("Hosting") ?? "Taproot could not use the site's hosting configuration.";
    return new SiteAuthoringError(
      "deploy.hosting_unavailable",
      detail === STAGING_UNAVAILABLE_MESSAGE ? STAGING_HOSTING_UNAVAILABLE : detail,
      { field: "Hosting", status: error.status },
    );
  }
}

async function requestDeployment(client, siteId, path, body) {
  let response;
  try {
    response = requireObject(
      await client.request(sitePath(siteId, path), { method: "POST", body }),
      "api.deployment_contract",
      "deploy",
    );
  } catch (error) {
    if (error instanceof ApiError && error.stagingResetRefusal !== undefined) {
      const reason = error.field === undefined ? undefined : error.readableReasonFor(error.field);
      throw new SiteAuthoringError(error.stagingResetRefusal, reason || error.message, {
        field: error.field, status: error.status, reason,
      });
    }
    if (error instanceof ApiError && error.stagedReleasePromotion) {
      const field = "StagingDeploymentId";
      const { stageAgain, stageAgainReason } = error.stagedReleasePromotion;
      const reason = error.readableReasonFor(field) || (stageAgain
        ? "Taproot could not stage your changes again."
        : "Taproot is updating your staged changes.");
      const stageAndPromote = `Run '${CLI_BINARY_NAME} deploy --staging', review the staged changes, then run '${CLI_BINARY_NAME} deploy --production'.`;
      const nextStep = stageAgain
        ? stageAndPromote
        : `Run '${CLI_BINARY_NAME} status' to check whether the update has finished. Review the current acknowledged stage before using the production command status reports. `
          + `If there is no command after the update finishes, stage again. ${stageAndPromote}`;
      throw new SiteAuthoringError(
        stageAgain ? "deploy.stage_again" : "deploy.stage_updating",
        `${reason} ${nextStep}`,
        { field, status: error.status, reason, nextStep, stageAgainReason },
      );
    }
    const candidateRefusal = error instanceof ApiError ? deploymentCandidateRefusal(error) : undefined;
    if (candidateRefusal !== undefined) throw candidateRefusal;
    if (error instanceof ApiError && error.hasField("ExpectedPageCount")) {
      throw new SiteAuthoringError(
        "deploy.page_estimate_changed",
        `${error.descriptionFor("ExpectedPageCount") ?? "The pages this publish generates have grown since the estimate."} `
          + "Nothing was staged; run the command again to confirm the new count.",
        { field: "ExpectedPageCount", status: error.status },
      );
    }
    if (error instanceof ApiError && error.hasField("StagedPageIds")) {
      // The server names the page and says why it cannot be staged (TR01430); the bare field name did not.
      const fallback = "Taproot cannot stage a page in this release. Nothing was staged.";
      throw new SiteAuthoringError(
        "deploy.page_not_stageable",
        sanitizeDiagnostic(error.descriptionFor("StagedPageIds") ?? fallback, fallback),
        { field: "StagedPageIds", status: error.status },
      );
    }
    throw error;
  }
  const deployment = normalizeDeployment(response.deployment);
  // `DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED` is the zero-adjacent default: an
  // older server that omits the field, or the immutable Standard/Docs
  // branches that never run through the admission seam, both read as this
  // request creating its own deployment (TR00839).
  const outcome = enumValue(
    response.outcome,
    DEPLOYMENT_REQUEST_OUTCOMES,
    DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED,
    "api.deployment_contract",
    "deployment request outcome",
  );
  return { ...deployment, outcome };
}

function pollCadence(previousInterval, { intervalMilliseconds = previousInterval, minimumDelayMilliseconds = 0 }) {
  return { intervalMilliseconds, delay: Math.max(intervalMilliseconds, minimumDelayMilliseconds) };
}

/**
 * Bounded polling, shaped after the Docs publisher's: a hard wall-clock
 * deadline, a read budget derived from it, and a terminal state or a stable
 * timeout code — never an unbounded wait. The SSE deployment stream is
 * user-session-scoped and therefore unreachable from a key-authorized CLI, so
 * polling is the only observation the contract offers here; the repo's
 * no-polling rule governs UX surfaces and does not reach this one.
 */
export async function poll({
  client,
  timeoutMilliseconds,
  // The cadence is a parameter because one caller does not own it: the CLI
  // authorization exchange polls at the interval the *server* published with
  // the authorization, clamped by its own bounds. The read budget is derived
  // from whatever interval is in force, so a slower cadence cannot turn into
  // more reads than the deadline can pay for.
  intervalMilliseconds = LIMITS.pollIntervalMilliseconds,
  read,
  evaluate,
  timeoutCode,
  timeoutError,
  onProgress,
  now,
}) {
  const deadline = now() + timeoutMilliseconds;
  const maximumReads = Math.ceil(timeoutMilliseconds / intervalMilliseconds) + 2;
  let currentInterval = intervalMilliseconds;
  for (let readCount = 0; readCount < maximumReads; readCount += 1) {
    if (now() >= deadline) break;
    let value;
    try {
      value = await read({ deadline, now });
    } catch (error) {
      if (error instanceof SiteAuthoringError && error.code === "transport.deadline") break;
      throw error;
    }
    // A value in hand is evaluated even when the read finished at or past the
    // deadline: discarding an answer that already arrived would report a
    // timeout over a state the server has actually reached — for the claim
    // poll, that would silently orphan a minted credential.
    const result = evaluate(value, currentInterval);
    if (result.done) return result.value;
    // A tick with nothing new to report stays silent. The CLI-authorization
    // poll runs every few seconds for up to fifteen minutes, and a line per
    // tick scrolls the one thing the operator still needs — the code — off the
    // top of the terminal.
    if (result.progress !== undefined) onProgress(result.progress, result.event);
    if (now() >= deadline) break;
    const cadence = pollCadence(currentInterval, result);
    currentInterval = cadence.intervalMilliseconds;
    await client.sleep(Math.min(cadence.delay, Math.max(1, deadline - now())), client.signal);
  }
  throw typeof timeoutError === "function"
    ? timeoutError()
    : new SiteAuthoringError(
      timeoutCode,
      "Taproot did not reach a terminal state before the bounded deadline.",
    );
}

export async function waitForDeployment(client, { siteId, deploymentId, environment, onProgress, now }) {
  try {
    return await awaitDeployment(client, { siteId, deploymentId, environment, onProgress, now });
  } finally {
    // The wait is over whether the deployment finished or failed; the verb's later
    // output (staging checks, the failure text) must not sit beside a spinner.
    onProgress?.endWait?.();
  }
}

async function awaitDeployment(client, { siteId, deploymentId, environment, onProgress, now }) {
  let misses = 0;
  let lastEvidence;
  let truncatedReported = false;
  const reportedPhases = new Set();
  return await poll({
    client,
    now,
    onProgress,
    timeoutMilliseconds: LIMITS.deploymentMilliseconds,
    read: async (requestOptions) =>
      (await listDeployments(client, siteId, { environment }, requestOptions))
        .deployments.find((deployment) => deployment.id === deploymentId),
    evaluate: (deployment) => {
      if (deployment === undefined) {
        misses += 1;
        if (misses > MAXIMUM_DEPLOYMENT_MISSES) {
          throw new SiteAuthoringError(
            "deploy.not_observable",
            "Taproot accepted the deployment but never listed it, so its outcome cannot be observed.",
            { field: "deploymentId" },
          );
        }
        return { done: false, progress: "Waiting for the deployment to appear in the deployment log." };
      }
      misses = 0;
      const evidence = JSON.stringify(deployment.phaseTimings);
      if (evidence !== lastEvidence) {
        lastEvidence = evidence;
        if (deployment.phaseTimings.known) {
          for (const phase of deployment.phaseTimings.phases) {
            // Each phase is reported when it is entered and again when it ends,
            // never re-listed on every later change.
            const key = `${phase.status}|${phase.enteredAt}|${phase.durationMilliseconds ?? ""}`;
            if (reportedPhases.has(key)) continue;
            reportedPhases.add(key);
            onProgress(
              `Deployment phase ${phase.status} entered ${phase.enteredAt}`
                + (phase.durationMilliseconds === undefined
                  ? "."
                  : `; ${phase.durationMilliseconds}ms until ${phase.endedAt}.`),
            );
          }
          if (deployment.phaseTimings.truncated && !truncatedReported) {
            truncatedReported = true;
            onProgress("Earlier deployment phase evidence was truncated by the server.");
          }
        } else onProgress("Deployment phase timings are unknown for this legacy deployment.");
      }
      if (deployment.status === DEPLOYMENT_STATUS_COMPLETED) return { done: true, value: deployment };
      if (deployment.status === DEPLOYMENT_STATUS_FAILED) {
        throw new SiteAuthoringError(
          "deploy.failed",
          deployment.errorMessage
            ? `The deployment failed: ${deployment.errorMessage}`
            : "The deployment failed.",
          { status: deployment.status, reason: deployment.errorMessage },
        );
      }
      // The phase a reader sees is the latest one the server recorded, or the
      // deployment's own status when it recorded none.
      const phases = deployment.phaseTimings.known ? deployment.phaseTimings.phases : [];
      const phase = phases.length > 0 ? phases[phases.length - 1].status : deployment.status;
      return { done: false, progress: `Waiting for the deployment (${phase}).`, event: { phase } };
    },
    timeoutCode: "deploy.timeout",
  });
}

function normalizeAuthoringPreviewRevision(value) {
  // proto3 omits an empty string, and every snapshot made before TR01477 was draft-backed.
  const revision = (value ?? "") === "" ? "draft" : value;
  if (!AUTHORING_PREVIEW_REVISIONS.includes(revision)) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an unsupported authoring-preview revision.",
      { field: "revision" },
    );
  }
  return revision;
}

/**
 * The preview API is capability-adjacent: every identity and lifetime returned
 * by it is checked before the CLI will mint or emit a browser URL. In
 * particular, this does not use the permissive identifier helper used for
 * ordinary resources. A preview is bound to three canonical UUIDs and one
 * immutable draft digest, and a response that changes any of them is a
 * contract failure rather than a new source of authority.
 */
export function normalizeAuthoringPreview(value, expected = {}) {
  const preview = requireObject(value, "preview.status_contract", "authoring preview");
  const capturedAt = requireCanonicalTimestamp(
    preview.capturedAt,
    "preview.status_contract",
    "capturedAt",
  );
  const expiresAt = requireCanonicalTimestamp(
    preview.expiresAt,
    "preview.status_contract",
    "expiresAt",
  );
  if (
    expiresAt.milliseconds <= capturedAt.milliseconds
    || expiresAt.milliseconds - capturedAt.milliseconds !== AUTHORING_PREVIEW_LIFETIME_MILLISECONDS
  ) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an invalid authoring-preview lifetime.",
      { field: "expiresAt" },
    );
  }
  if (typeof preview.draftRevision !== "string" || !CANONICAL_SHA256.test(preview.draftRevision)) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an invalid captured draft revision.",
      { field: "draftRevision" },
    );
  }
  const status = enumValue(
    preview.status,
    AUTHORING_PREVIEW_STATUSES,
    "AUTHORING_PREVIEW_STATUS_UNSPECIFIED",
    "preview.status_contract",
    "authoring preview status",
  );
  if (status === "AUTHORING_PREVIEW_STATUS_UNSPECIFIED") {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an unspecified authoring-preview status.",
      { field: "status", status },
    );
  }
  const failureCode = preview.failureCode === undefined || preview.failureCode === null
    ? ""
    : preview.failureCode;
  if (typeof failureCode !== "string" || !AUTHORING_PREVIEW_FAILURES.has(failureCode)) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an unsupported authoring-preview failure code.",
      { field: "failureCode" },
    );
  }
  const terminalFailureMatches = (
    status === AUTHORING_PREVIEW_STATUS_FAILED
    && (
      failureCode === AUTHORING_PREVIEW_FAILURE_RENDER_FAILED
      || failureCode === AUTHORING_PREVIEW_FAILURE_RENDER_UNCLAIMED
      || failureCode === AUTHORING_PREVIEW_FAILURE_ARTIFACT_MISSING
    )
  ) || (
    status === AUTHORING_PREVIEW_STATUS_EXPIRED
    && (failureCode === "" || failureCode === AUTHORING_PREVIEW_FAILURE_EXPIRED)
  ) || (
    status === AUTHORING_PREVIEW_STATUS_REVOKED
    && (failureCode === "" || failureCode === AUTHORING_PREVIEW_FAILURE_REVOKED)
  );
  const nonTerminalWithoutFailure = (
    status === AUTHORING_PREVIEW_STATUS_QUEUED
    || status === AUTHORING_PREVIEW_STATUS_RENDERING
    || status === AUTHORING_PREVIEW_STATUS_READY
  ) && failureCode === "";
  if (!terminalFailureMatches && !nonTerminalWithoutFailure) {
    throw new SiteAuthoringError(
      "preview.status_contract",
      "Taproot returned an authoring-preview status inconsistent with its failure code.",
      { field: "failureCode", status },
    );
  }
  const revision = normalizeAuthoringPreviewRevision(preview.revision);
  const graphOnly = preview.graphOnly === true;
  if (expected.graphOnly !== undefined && graphOnly !== expected.graphOnly) {
    throw new SiteAuthoringError("preview.status_contract", "Taproot returned a different authoring preview mode.", { field: "graphOnly" });
  }
  let structuredData;
  if (graphOnly && status === AUTHORING_PREVIEW_STATUS_READY) {
    try {
      if (typeof preview.structuredDataJson !== "string"
        || Buffer.byteLength(preview.structuredDataJson, "utf8") > LIMITS.graphPreviewBytes) {
        throw new Error("Graph response is missing or too large.");
      }
      structuredData = JSON.parse(preview.structuredDataJson);
      if (structuredData === null || typeof structuredData !== "object" || Array.isArray(structuredData)) {
        throw new Error("Graph response is not an object.");
      }
    } catch {
      throw new SiteAuthoringError("preview.status_contract", "Taproot returned an invalid rendered graph.", { field: "structuredDataJson" });
    }
  }
  const structuredDataDiagnostics = Array.isArray(preview.structuredDataDiagnostics)
    ? preview.structuredDataDiagnostics.filter((diagnostic) => typeof diagnostic === "string"
      && /^structured_data\.[a-z_]+:[\w.\[\]@?-]{1,160}$/u.test(diagnostic))
    : [];
  const normalized = {
    siteId: requireCanonicalUuid(preview.siteId, "preview.status_contract", "siteId"),
    pageId: requireCanonicalUuid(preview.pageId, "preview.status_contract", "pageId"),
    snapshotId: requireCanonicalUuid(preview.snapshotId, "preview.status_contract", "snapshotId"),
    status,
    capturedAt: capturedAt.value,
    capturedAtMilliseconds: capturedAt.milliseconds,
    expiresAt: expiresAt.value,
    expiresAtMilliseconds: expiresAt.milliseconds,
    draftRevision: preview.draftRevision,
    revision,
    failureCode,
    ...(graphOnly
      ? { graphOnly: true, ...(structuredData === undefined ? {} : { structuredData, structuredDataDiagnostics }) }
      : { stagingHost: requireCanonicalStagingHost(preview.stagingHost) }),
    failureDiagnostic: normalizePreviewDiagnostic(preview.failureDiagnostic),
  };
  if (
    preview.failureDiagnostic !== undefined && preview.failureDiagnostic !== null
    && (!normalized.failureDiagnostic || normalized.failureDiagnostic.pageId !== normalized.pageId)
  ) {
    throw new SiteAuthoringError("preview.status_contract", "Taproot returned an invalid preview failure diagnostic.");
  }
  for (const field of ["siteId", "pageId", "snapshotId"]) {
    if (expected[field] !== undefined && normalized[field] !== expected[field]) {
      throw new SiteAuthoringError(
        "preview.status_contract",
        `Taproot returned an authoring preview bound to a different ${field}.`,
        { field },
      );
    }
  }
  return normalized;
}

export function normalizeAuthoringPreviewCreate(value, expected) {
  const created = requireObject(value, "preview.create_contract", "authoring-preview create result");
  // Protobuf JSON omits an empty repeated field. A cap reduction can also
  // require evicting more snapshots than the newly configured cap, so the
  // eviction list is bounded independently from the resulting budget.
  const evictionValues = created.evictedPreviews ?? [];
  let preview;
  try {
    preview = normalizeAuthoringPreview(created.preview, expected);
  } catch (error) {
    if (error instanceof SiteAuthoringError && error.code === "preview.status_contract") {
      throw new SiteAuthoringError(
        "preview.create_contract",
        "Taproot returned an invalid created authoring preview.",
        { field: "preview" },
      );
    }
    throw error;
  }
  if (
    !Number.isSafeInteger(created.storedPreviewCap)
    || created.storedPreviewCap < 1
    || !Number.isSafeInteger(created.storedPreviewCount)
    || created.storedPreviewCount < 1
    || created.storedPreviewCount > created.storedPreviewCap
    || !Array.isArray(evictionValues)
    || evictionValues.length > 100
  ) {
    throw new SiteAuthoringError(
      "preview.create_contract",
      "Taproot returned an invalid stored-preview budget.",
      { field: "storedPreviewCount" },
    );
  }
  const evictedPreviews = evictionValues.map((candidate) => {
    const eviction = requireObject(candidate, "preview.create_contract", "evicted authoring preview");
    return {
      pageId: requireCanonicalUuid(eviction.pageId, "preview.create_contract", "evictedPreviews.pageId"),
      snapshotId: requireCanonicalUuid(
        eviction.snapshotId,
        "preview.create_contract",
        "evictedPreviews.snapshotId",
      ),
      capturedAt: requireCanonicalTimestamp(
        eviction.capturedAt,
        "preview.create_contract",
        "evictedPreviews.capturedAt",
      ).value,
    };
  });
  if (
    new Set(evictedPreviews.map((candidate) => candidate.snapshotId)).size !== evictedPreviews.length
    || evictedPreviews.some((candidate) => candidate.snapshotId === preview.snapshotId)
  ) {
    throw new SiteAuthoringError(
      "preview.create_contract",
      "Taproot returned duplicate or self-referential authoring-preview evictions.",
      { field: "evictedPreviews" },
    );
  }
  return {
    ...preview,
    storedPreviewCap: created.storedPreviewCap,
    storedPreviewCount: created.storedPreviewCount,
    evictedPreviews,
  };
}

export async function createAuthoringPreview(client, siteId, pageId, { graphOnly = false, useApprovedVersion = false } = {}) {
  return normalizeAuthoringPreviewCreate(
    await client.request(sitePath(siteId, `authoring-previews/pages/${encodeURIComponent(pageId)}`), {
      method: "POST",
      body: {
        siteId, pageId, ...(graphOnly ? { graphOnly: true } : {}),
        ...(useApprovedVersion ? { useApprovedVersion: true } : {}),
      },
    }),
    { siteId, pageId, graphOnly },
  );
}

export async function getAuthoringPreview(client, expected, requestOptions = {}) {
  return normalizeAuthoringPreview(
    await client.request(
      sitePath(
        expected.siteId,
        `authoring-previews/pages/${encodeURIComponent(expected.pageId)}/${encodeURIComponent(expected.snapshotId)}`,
      ),
      requestOptions,
    ),
    expected,
  );
}

export async function revokeAuthoringPreview(client, expected) {
  return normalizeAuthoringPreview(
    await client.request(
      sitePath(
        expected.siteId,
        `authoring-previews/pages/${encodeURIComponent(expected.pageId)}/${encodeURIComponent(expected.snapshotId)}`,
      ),
      { method: "DELETE" },
    ),
    expected,
  );
}

function assertAuthoringPreviewState(preview, now) {
  if (now() >= preview.expiresAtMilliseconds || preview.status === AUTHORING_PREVIEW_STATUS_EXPIRED) {
    throw new SiteAuthoringError("preview.expired", "The authoring preview has expired.", {
      status: preview.status,
    });
  }
  if (preview.status === AUTHORING_PREVIEW_STATUS_REVOKED) {
    throw new SiteAuthoringError("preview.revoked", "The authoring preview was revoked.", {
      status: preview.status,
    });
  }
  if (preview.status === AUTHORING_PREVIEW_STATUS_FAILED) {
    if (preview.failureCode === AUTHORING_PREVIEW_FAILURE_RENDER_UNCLAIMED) {
      throw new SiteAuthoringError(
        "preview.render_unclaimed",
        "The render service did not claim the authoring preview before its queue deadline.",
        { status: preview.status },
      );
    }
    throw new SiteAuthoringError(
      "preview.render_failed",
      "Taproot could not render the authoring preview."
        + (preview.failureDiagnostic
          ? ` Class ${preview.failureDiagnostic.errorClass}; page ${preview.pageId}`
            + (preview.failureDiagnostic.nodeType ? `; node ${preview.failureDiagnostic.nodeType}` : "")
            + (preview.failureDiagnostic.attribute ? `; attribute ${preview.failureDiagnostic.attribute}` : "") + "."
          : ""),
      {
        status: preview.status,
        previewDiagnostic: preview.failureDiagnostic,
      },
    );
  }
}

export async function waitForAuthoringPreview(client, { created, onProgress, now, credentialScope }) {
  const revoke = `taproot-site ${credentialScope ? `${credentialScope} ` : ""}preview revoke ${created.pageId} ${created.snapshotId}`;
  let lastStatus = created.status;
  return await poll({
    client,
    now,
    onProgress,
    timeoutMilliseconds: LIMITS.previewMilliseconds,
    // Always perform the status read, even if the create response happened to
    // say READY. Status is the side-effect-free authority for render completion.
    read: async (requestOptions) => await getAuthoringPreview(client, created, requestOptions),
    evaluate: (preview) => {
      lastStatus = preview.status;
      if (!equalPreviewIdentity(preview, created)) {
        throw new SiteAuthoringError(
          "preview.status_contract",
          "Taproot changed immutable authoring-preview metadata while it was rendering.",
        );
      }
      assertAuthoringPreviewState(preview, now);
      if (preview.status === AUTHORING_PREVIEW_STATUS_READY) return { done: true, value: preview };
      return { done: false, progress: `Waiting for the authoring preview (${preview.status}).` };
    },
    timeoutCode: "preview.timeout",
    timeoutError: () =>
      lastStatus === AUTHORING_PREVIEW_STATUS_QUEUED
        ? new SiteAuthoringError(
          "preview.timeout",
          `The render service has not claimed this job before the bounded deadline. Revoke it with: ${revoke}`,
          { status: lastStatus },
        )
        : new SiteAuthoringError(
          "preview.timeout",
          `The render service claimed this job but did not finish before the bounded deadline. Revoke it with: ${revoke}`,
          { status: lastStatus },
        ),
  });
}

function canonicalHandoffToken(value) {
  if (typeof value !== "string" || !CANONICAL_HANDOFF.test(value)) return false;
  try {
    const decoded = Buffer.from(value, "base64url");
    return decoded.byteLength === 32 && decoded.toString("base64url") === value;
  } catch {
    return false;
  }
}

export function normalizeAuthoringPreviewHandoff(value, ready, now) {
  const handoff = requireObject(value, "preview.handoff_contract", "authoring-preview handoff");
  const identity = {
    siteId: requireCanonicalUuid(handoff.siteId, "preview.handoff_contract", "siteId"),
    pageId: requireCanonicalUuid(handoff.pageId, "preview.handoff_contract", "pageId"),
    snapshotId: requireCanonicalUuid(handoff.snapshotId, "preview.handoff_contract", "snapshotId"),
  };
  if (
    identity.siteId !== ready.siteId
    || identity.pageId !== ready.pageId
    || identity.snapshotId !== ready.snapshotId
  ) {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned a handoff bound to a different authoring preview.",
      { field: "snapshotId" },
    );
  }
  let nested;
  try {
    nested = normalizeAuthoringPreview(handoff.preview, identity);
  } catch (error) {
    if (error instanceof SiteAuthoringError && error.code === "preview.status_contract") {
      throw new SiteAuthoringError(
        "preview.handoff_contract",
        "Taproot returned an invalid nested authoring-preview handoff binding.",
        { field: "preview" },
      );
    }
    throw error;
  }
  if (!equalPreviewIdentity(nested, ready) || nested.status !== AUTHORING_PREVIEW_STATUS_READY) {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned a handoff whose preview binding does not match the ready snapshot.",
      { field: "preview" },
    );
  }
  const handoffExpiresAt = requireCanonicalTimestamp(
    handoff.handoffExpiresAt,
    "preview.handoff_contract",
    "handoffExpiresAt",
  );
  const previewExpiresAt = requireCanonicalTimestamp(
    handoff.previewExpiresAt,
    "preview.handoff_contract",
    "previewExpiresAt",
  );
  const currentTime = now();
  if (
    previewExpiresAt.milliseconds !== ready.expiresAtMilliseconds
    || handoffExpiresAt.milliseconds <= currentTime - AUTHORING_PREVIEW_CLOCK_SKEW_MILLISECONDS
    || handoffExpiresAt.milliseconds - currentTime
      > AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS + AUTHORING_PREVIEW_CLOCK_SKEW_MILLISECONDS
    || handoffExpiresAt.milliseconds > previewExpiresAt.milliseconds
  ) {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned an invalid authoring-preview handoff lifetime.",
      { field: "handoffExpiresAt" },
    );
  }
  if (typeof handoff.url !== "string" || handoff.url.length > 2_048) {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned an invalid authoring-preview handoff URL.",
      { field: "url" },
    );
  }
  let url;
  try {
    url = new URL(handoff.url);
  } catch {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned an invalid authoring-preview handoff URL.",
      { field: "url" },
    );
  }
  const handoffValues = url.searchParams.getAll("handoff");
  const token = handoffValues.length === 1 ? handoffValues[0] : "";
  const expectedPath = `${AUTHORING_PREVIEW_PATH_PREFIX}/${ready.pageId}/${ready.snapshotId}`;
  const expectedUrl = canonicalHandoffToken(token)
    ? `https://${ready.stagingHost}${expectedPath}?handoff=${token}`
    : "";
  if (
    url.protocol !== "https:"
    || url.hostname !== ready.stagingHost
    || url.port !== ""
    || url.username !== ""
    || url.password !== ""
    || url.hash !== ""
    || url.pathname !== expectedPath
    || [...url.searchParams].length !== 1
    || handoff.url !== expectedUrl
  ) {
    throw new SiteAuthoringError(
      "preview.handoff_contract",
      "Taproot returned an authoring-preview URL outside the bound staging capability.",
      { field: "url" },
    );
  }
  return {
    siteId: identity.siteId,
    pageId: identity.pageId,
    snapshotId: identity.snapshotId,
    url: handoff.url,
    handoffExpiresAt: handoffExpiresAt.value,
    previewExpiresAt: previewExpiresAt.value,
    preview: nested,
  };
}

export async function mintAuthoringPreviewHandoff(client, ready, { now }) {
  let response;
  try {
    response = await client.replaceablePost(
      sitePath(
        ready.siteId,
        `authoring-previews/pages/${encodeURIComponent(ready.pageId)}/${
          encodeURIComponent(ready.snapshotId)
        }:mint-handoff`,
      ),
      {
        body: { siteId: ready.siteId, pageId: ready.pageId, snapshotId: ready.snapshotId },
        deadline: ready.expiresAtMilliseconds,
        now,
      },
    );
  } catch (error) {
    if (error instanceof SiteAuthoringError && error.code === "transport.deadline") {
      throw new SiteAuthoringError("preview.expired", "The authoring preview expired before a handoff was minted.");
    }
    throw error;
  }
  return normalizeAuthoringPreviewHandoff(response, ready, now);
}

// ---------------------------------------------------------------------------
// CLI authorization (TR00634)
// ---------------------------------------------------------------------------

/**
 * The device-authorization exchange `login` drives. Both endpoints are
 * unauthenticated and IP-rate-limited, so they are reached through an anonymous
 * client that can never hold a bearer.
 *
 * The claim status is the whole protocol. `CLI_AUTHORIZATION_CLAIM_STATUS_UNKNOWN`
 * is the proto3 zero and is therefore *omitted* from a JSON response — which is
 * exactly why an absent status is a contract violation here rather than
 * "still pending". The classification survives not because it aborts (it no
 * longer does — see `claimCliAuthorization`: an unreadable answer may follow
 * a committed mint, so `login` keeps polling) but because it stays
 * distinguishable from PENDING: it announces itself as a lost answer and, if
 * the deadline arrives first, ends in the MAY-have-been-issued guidance
 * instead of a plain not-approved timeout.
 */
export const CLI_AUTHORIZATION_CLAIM_STATUS_PENDING = "CLI_AUTHORIZATION_CLAIM_STATUS_PENDING";
export const CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED = "CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED";
export const CLI_AUTHORIZATION_CLAIM_STATUS_DENIED = "CLI_AUTHORIZATION_CLAIM_STATUS_DENIED";
export const CLI_AUTHORIZATION_CLAIM_STATUS_EXPIRED = "CLI_AUTHORIZATION_CLAIM_STATUS_EXPIRED";
export const CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED = "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED";
export const CLI_AUTHORIZATION_CLAIM_STATUSES = Object.freeze([
  CLI_AUTHORIZATION_CLAIM_STATUS_PENDING,
  CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED,
  CLI_AUTHORIZATION_CLAIM_STATUS_DENIED,
  CLI_AUTHORIZATION_CLAIM_STATUS_EXPIRED,
  CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED,
]);

const CLI_AUTHORIZATION_PATH = "v1/site-authoring/cli-authorizations";
const AUTHORABLE_SITES_PATH = "v1/site-authoring/authorable-sites";
const TOKEN_EXCHANGE_PATH = "v1/site-authoring/tokens:exchange";
const CLI_AUTHORIZATION_DEVICE_CODE = /^[A-Za-z0-9_-]{43}$/u;
const CLI_AUTHORIZATION_USER_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/u;
const CLI_AUTHORIZATION_MAXIMUM_EXPIRY_SECONDS = 60 * 60;
const CLI_AUTHORIZATION_MAXIMUM_INTERVAL_SECONDS = 5 * 60;

function requireBoundedSeconds(value, minimum, maximum, field) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new SiteAuthoringError("login.start_contract", `Taproot returned an invalid ${field}.`, { field });
  }
  return value;
}

/**
 * Opens an authorization. Nothing durable is authorized yet, and no credential
 * exists — the response carries only the device code this process polls with
 * and the user code the owner will see in the browser.
 *
 * Deliberately *not* returned: any URL. The approval URL is composed by the
 * caller from the already-allowlisted API origin, so a compromised or
 * misconfigured server cannot steer the owner somewhere else to approve.
 */
export async function startCliAuthorization(client, { keyName, legalDraftSiteId, managedStructuredDataSiteId }, requestOptions = {}) {
  const response = requireObject(
    // No site: TR00645 made the account-level sign-in the front door, so the
    // CLI no longer has to know a site id before it can authorize at all.
    // `cliVersion` is sent on both calls every online verb passes through
    // (TR00703). Sign-in is the earlier of the two, so an outdated CLI is told
    // to upgrade before an owner is asked to approve anything.
    await client.request(CLI_AUTHORIZATION_PATH, {
      ...requestOptions,
      method: "POST",
      body: {
        keyName,
        cliVersion: CLI_VERSION,
        ...(legalDraftSiteId === undefined ? {} : { legalDraftSiteId }),
        ...(managedStructuredDataSiteId === undefined ? {} : { managedStructuredDataSiteId }),
      },
    }),
    "login.start_contract",
    "CLI authorization",
  );
  if (typeof response.deviceCode !== "string" || !CLI_AUTHORIZATION_DEVICE_CODE.test(response.deviceCode)) {
    throw new SiteAuthoringError("login.start_contract", "Taproot returned an invalid device code.", {
      field: "deviceCode",
    });
  }
  if (typeof response.userCode !== "string" || !CLI_AUTHORIZATION_USER_CODE.test(response.userCode)) {
    throw new SiteAuthoringError("login.start_contract", "Taproot returned an invalid user code.", {
      field: "userCode",
    });
  }
  if (legalDraftSiteId !== undefined && response.legalDraftSiteId !== legalDraftSiteId) {
    throw new SiteAuthoringError("login.start_contract", "Taproot did not confirm the selected legal draft site. Update the server and try again.", { field: "legalDraftSiteId" });
  }
  if (managedStructuredDataSiteId !== undefined && response.managedStructuredDataSiteId !== managedStructuredDataSiteId) {
    throw new SiteAuthoringError("login.start_contract", "Taproot did not confirm the selected managed structured data site.", { field: "managedStructuredDataSiteId" });
  }
  return {
    deviceCode: response.deviceCode,
    userCode: response.userCode,
    ...(legalDraftSiteId === undefined ? {} : { legalDraftSiteId }),
    expiresInSeconds: requireBoundedSeconds(
      response.expiresInSeconds,
      1,
      CLI_AUTHORIZATION_MAXIMUM_EXPIRY_SECONDS,
      "expiresInSeconds",
    ),
    pollIntervalSeconds: requireBoundedSeconds(
      response.pollIntervalSeconds,
      1,
      CLI_AUTHORIZATION_MAXIMUM_INTERVAL_SECONDS,
      "pollIntervalSeconds",
    ),
  };
}

/**
 * Validates an `ISSUED` payload under its own code, `login.claim_unusable`,
 * never the generic `login.claim_contract`: by the time this runs the server
 * has said ISSUED, so the mint has already committed and a malformed field is
 * not "no answer" — it is an answer this side cannot use. The distinct code
 * lets `login` treat it as an ambiguous issuance (keep polling; the next
 * claim answers CONSUMED and names the exact key) instead of aborting behind
 * a contract error that hides a live credential.
 */
/**
 * The sign-in credential's account sites, each with the authoring surface it
 * accepts (TR00645, TR00790).
 *
 * Every STANDARD and DOCS site on the account is listed, including a Docs site
 * that accepts no verb: `use` can select any of them, and the surface is what
 * tells the next command whether it applies before a request is made.
 */
export async function listAuthorableSites(client, requestOptions = {}) {
  const response = requireObject(
    await client.request(`${AUTHORABLE_SITES_PATH}${query([["cliVersion", CLI_VERSION]])}`, requestOptions),
    "sites.contract",
    "authorable site list",
  );
  const sites = Array.isArray(response.sites) ? response.sites : [];
  return sites.map((site) => {
    const value = requireObject(site, "sites.contract", "authorable site");
    return {
      siteId: requireCanonicalUuid(value.siteId, "sites.contract", "siteId"),
      name: typeof value.name === "string" ? value.name : "",
      primaryDomain: typeof value.primaryDomain === "string" ? value.primaryDomain : "",
      // The verbs the site accepts (TR00790). Read fail-closed: a value this
      // CLI does not recognize is a site it cannot claim to author.
      siteType: siteKindFromWire(value.siteType),
      docsPublicationMode: docsPublicationModeFromWire(value.docsPublicationMode),
      authoringSurface: surfaceFromWire(value.authoringSurface),
    };
  });
}

/**
 * Exchanges the sign-in credential for a short-lived site credential (TR00645).
 *
 * The secret crosses the wire once and is never persisted: the exchanged
 * credential lives in memory for the run that asked for it. That is what lets
 * this be retried freely — a lost response costs one more exchange, and the
 * credential nobody received expires on its own within the hour.
 */
export async function exchangeSiteAuthoringToken(client, { siteId, capabilities = [] }, requestOptions = {}) {
  const response = requireObject(
    await client.request(TOKEN_EXCHANGE_PATH, {
      ...requestOptions,
      method: "POST",
      body: { siteId, capabilities, cliVersion: CLI_VERSION },
    }),
    "exchange.contract",
    "token exchange",
  );
  if (!isWellFormedCredential(response.rawKey)) {
    // The value is never quoted, here or anywhere: it is the secret.
    throw new SiteAuthoringError("exchange.contract", "Taproot returned an invalid exchanged key.", {
      field: "rawKey",
    });
  }
  return {
    key: response.rawKey,
    keyId: requireCanonicalUuid(response.keyId, "exchange.contract", "keyId"),
    keyPrefix: typeof response.keyPrefix === "string" && KEY_PREFIX.test(response.keyPrefix)
      ? response.keyPrefix
      : "",
    siteId: requireCanonicalUuid(response.siteId, "exchange.contract", "siteId"),
    expiresAt: requireCanonicalTimestamp(response.expiresAt, "exchange.contract", "expiresAt").value,
    capabilities: Array.isArray(response.capabilities)
      ? response.capabilities.filter((entry) => typeof entry === "string")
      : [],
    // What the site accepts at the moment of exchange (TR00790). Advisory in
    // the same sense as the platform switch: the server re-resolves it on
    // every write, and this lets a verb refuse before the request instead.
    authoringSurface: surfaceFromWire(response.authoringSurface),
    // The sign-in's refreshed deadline. Not a secret, and absent on a server
    // that predates the sliding window.
    ...(typeof response.signInExpiresAt === "string" && response.signInExpiresAt.length > 0
      ? {
        signInExpiresAt:
          requireCanonicalTimestamp(response.signInExpiresAt, "exchange.contract", "signInExpiresAt").value,
      }
      : {}),
    // Whether the platform is accepting external authoring writes at all
    // (TR00692). Read strictly: only a real boolean is a state, so a server
    // that predates the field leaves this undefined rather than reading as
    // paused and warning before every write against a healthy platform.
    ...(typeof response.externalWritesEnabled === "boolean"
      ? { externalWritesEnabled: response.externalWritesEnabled }
      : {}),
    // The latest published release Taproot accepts (TR00703). This exchange
    // already succeeded, so it is never news about *this* request — it is what
    // lets the offline verbs refuse later. Read strictly for the same reason
    // the switch above is: only a value this side can compare is kept, so a
    // server that predates the field, or one that answers something
    // unparseable, leaves the local gate silent rather than refusing work it
    // cannot justify.
    ...(normalizeLatestCliVersion(response.latestCliVersion) === undefined
      ? {}
      : { latestCliVersion: response.latestCliVersion }),
  };
}

function normalizeIssuedCredential(response, { legalDraftSiteId, managedStructuredDataSiteId }) {
  if (!isWellFormedCredential(response.rawKey)) {
    // The value is never quoted, here or anywhere: it is the secret.
    throw new SiteAuthoringError("login.claim_unusable", "Taproot returned an invalid issued key.", {
      field: "rawKey",
    });
  }
  const keyId = requireCanonicalUuid(response.keyId, "login.claim_unusable", "keyId");
  if (typeof response.keyPrefix !== "string" || !KEY_PREFIX.test(response.keyPrefix)) {
    throw new SiteAuthoringError("login.claim_unusable", "Taproot returned an invalid key prefix.", {
      field: "keyPrefix",
    });
  }
  // The account-level sign-in TR00645 made the default names an account and no
  // site. A site-scoped claim still names a site, and both shapes stay readable
  // so a server serving either can be talked to.
  const accountId = requireCanonicalUuid(response.accountId, "login.claim_unusable", "accountId");
  // Absent means "never expires", which is a legitimate owner choice on the
  // approval screen — so absence is not a contract failure, but a malformed
  // value is.
  const keyExpiresAt = response.keyExpiresAt === undefined || response.keyExpiresAt === null
      || response.keyExpiresAt === ""
    ? undefined
    : requireCanonicalTimestamp(response.keyExpiresAt, "login.claim_unusable", "keyExpiresAt").value;
  if (legalDraftSiteId !== undefined) {
    const capabilities = response.capabilities;
    if (response.legalDraftSiteId !== legalDraftSiteId || response.managedStructuredDataSiteId || !Array.isArray(capabilities)
      || capabilities.length !== legalGrantCapabilities(capabilities).length
      || new Set(capabilities).size !== capabilities.length
      || !legalGrantCapabilities(capabilities).every((value) => capabilities.includes(value))
      || (response.legalDraftPlatformSite !== undefined && typeof response.legalDraftPlatformSite !== "boolean")
      || keyExpiresAt === undefined) {
      throw new SiteAuthoringError("login.claim_unusable", "Taproot returned an invalid legal draft grant.");
    }
  } else if (managedStructuredDataSiteId !== undefined) {
    if (response.managedStructuredDataSiteId !== managedStructuredDataSiteId || response.legalDraftSiteId
      || !Array.isArray(response.capabilities) || response.capabilities.length !== 1
      || response.capabilities[0] !== CAPABILITY_MANAGED_STRUCTURED_DATA || keyExpiresAt === undefined) {
      throw new SiteAuthoringError("login.claim_unusable", "Taproot returned an invalid managed structured data grant.");
    }
  } else if (response.legalDraftSiteId || response.managedStructuredDataSiteId
    || (Array.isArray(response.capabilities) && response.capabilities.length > 0)) {
    throw new SiteAuthoringError("login.claim_unusable", "Taproot returned an unexpected site grant.");
  }
  return {
    ...(legalDraftSiteId === undefined ? {} : {
      purpose: "legal-drafts", siteId: legalDraftSiteId, capabilities: [...response.capabilities],
      legalDraftPlatformSite: response.legalDraftPlatformSite ?? false,
    }),
    ...(managedStructuredDataSiteId === undefined ? {} : {
      purpose: "managed-structured-data", siteId: managedStructuredDataSiteId, capabilities: [...response.capabilities],
    }),
    key: response.rawKey,
    keyId,
    keyPrefix: response.keyPrefix,
    accountId,
    ...(keyExpiresAt === undefined ? {} : { keyExpiresAt }),
  };
}

/**
 * One poll of the claim endpoint. The POST is replayed across transport-level
 * retries on purpose: the claim is a guarded single-use transition, so a replay
 * after a lost response cannot mint a second key — the server answers
 * `..._CONSUMED`, and the caller reports the orphaned credential honestly
 * rather than hiding it behind a network error.
 */
export async function claimCliAuthorization(client, deviceCode, requestOptions = {}, scope = {}) {
  // Every `login.claim_contract` raised here — a non-object envelope, an
  // absent status, a status string this vocabulary does not know — is an
  // answer this client could not read, not proof the claim was refused. A
  // serializer fault or ordinary version skew (a newer server adding a
  // status value) produces exactly these shapes AFTER the handler committed
  // the mint, so `login` treats the code as a possible lost issuance and
  // keeps polling rather than aborting behind a generic error. The code
  // stays distinct from `login.claim_unusable`, which means the stronger
  // thing: the server said ISSUED, so the mint definitely happened.
  const response = requireObject(
    await client.replaceablePost(`${CLI_AUTHORIZATION_PATH}/claim`, { ...requestOptions, body: { deviceCode } }),
    "login.claim_contract",
    "CLI authorization claim",
  );
  const status = response.status;
  if (typeof status !== "string" || !CLI_AUTHORIZATION_CLAIM_STATUSES.includes(status)) {
    throw new SiteAuthoringError(
      "login.claim_contract",
      "Taproot returned an unsupported CLI authorization claim status.",
      { field: "status", ...(typeof status === "string" ? { status } : {}) },
    );
  }
  if (status === CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED) {
    return { status, credential: normalizeIssuedCredential(response, scope) };
  }
  if (status === CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED) {
    // A consumed answer names the credential an earlier claim minted, so the
    // caller can direct the owner to revoke exactly that key. The metadata is
    // display-only guidance: a malformed value is dropped rather than refused,
    // because failing here would hide the very orphan the answer exists to
    // surface — the fallback guidance names the credential by its display
    // name instead.
    const keyId = isCanonicalUuid(response.keyId) ? response.keyId : undefined;
    const keyPrefix = typeof response.keyPrefix === "string" && KEY_PREFIX.test(response.keyPrefix)
      ? response.keyPrefix
      : undefined;
    return {
      status,
      ...(keyId === undefined ? {} : { keyId }),
      ...(keyPrefix === undefined ? {} : { keyPrefix }),
    };
  }
  return { status };
}

/** Maps only preview-domain validation fields; authentication/refusal identity stays an ApiError. */
/**
 * Revocation addresses one snapshot, so its refusals are snapshot outcomes.
 * A NotFound (the page or the snapshot is not available to this caller on
 * this site) and the server's in-transaction `AuthoringPreview` unavailability
 * both become `preview.not_found`; the wording never distinguishes another
 * caller's snapshot from a missing one, mirroring the server. A snapshot that
 * is already revoked is not an error at all: the server answers REVOKED and
 * the verb reports that idempotent success. Every other refusal keeps the
 * shared preview translation (TR00773).
 */
export function translateAuthoringPreviewRevokeApiError(error) {
  if (!(error instanceof ApiError) || error.refusalKind() !== REFUSAL_UNCLASSIFIED) return error;
  if (
    error.httpStatus === HTTP_NOT_FOUND || error.grpcCode === GRPC_NOT_FOUND
    || error.hasField(AUTHORING_PREVIEW_FIELDS.snapshot)
  ) {
    return new SiteAuthoringError(
      "preview.not_found",
      "No authoring preview with that snapshot ID is available for that page on this site. It may have expired "
        + "and been cleaned up, or the IDs may belong to another page or site; a snapshot that was already revoked "
        + "reports a successful revocation instead.",
      // A NotFound can name the page as readily as the snapshot, so only the
      // in-transaction snapshot refusal pins the field a caller should fix.
      {
        ...(error.hasField(AUTHORING_PREVIEW_FIELDS.snapshot) ? { field: "snapshotId" } : {}),
        status: error.status,
      },
    );
  }
  return translateAuthoringPreviewApiError(error);
}

export function translateAuthoringPreviewApiError(error) {
  if (!(error instanceof ApiError) || error.refusalKind() !== REFUSAL_UNCLASSIFIED) return error;
  for (const [field, [code, message]] of Object.entries(AUTHORING_PREVIEW_FIELD_ERRORS)) {
    if (error.hasField(field)) {
      const passesServerGuidance = field === AUTHORING_PREVIEW_FIELDS.authorityCapacity
        || field === AUTHORING_PREVIEW_FIELDS.siteCapacity;
      const serverGuidance = passesServerGuidance ? error.descriptionFor(field) : undefined;
      return new SiteAuthoringError(code, serverGuidance ?? message, { field, status: error.status });
    }
  }
  return error;
}
