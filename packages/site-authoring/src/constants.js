import packageMetadata from "../package.json" with { type: "json" };

export const CLI_NAME = "@taprootio/site-authoring";
export const CLI_VERSION = packageMetadata.version;
export const CLI_BINARY_NAME = "taproot-site";
export const RESULT_SCHEMA_VERSION = 1;
export const CONFIG_FILE_NAME = "taproot-site.json";
export const CONFIG_VERSION = 1;
export const CANONICAL_TIMESTAMP =
  /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3}|\.\d{6}|\.\d{9})?Z$/u;

// The site-scoped authoring key is read only from the environment. There is no
// flag, no config field, and no prompt: a credential on the command line lands
// in shell history, `ps` output, and CI logs, and a credential in the config
// file lands in the repository.
export const PUBLISH_KEY_ENVIRONMENT_VARIABLE = "TAPROOT_SITE_KEY";
export const DEFAULT_API_BASE_URL = "https://app.taproot.io/api";
// Only production names the release npm publishes; a local build reports its
// branch's CLI version, which may be newer than any release.
export const PRODUCTION_API_ORIGIN = new URL(DEFAULT_API_BASE_URL).origin;

// The one other Taproot that exists. `env` names these rather than making an
// operator type a URL, because the two of them are the whole set and a typo in
// the third component of a hostname is the kind of mistake that silently
// authors against the wrong place.
export const LOCAL_API_BASE_URL = "https://app.taproot.test/api";
export const LOCAL_STATIC_ORIGIN = "https://static.taproot.test";
export const ENVIRONMENT_PRODUCTION = "production";
export const ENVIRONMENT_LOCAL = "local";

// Which Taproot the CLI talks to, remembered per machine rather than per
// project (TR00645).
//
// It was a `taproot-site.json` field first, and that was the wrong home. The
// endpoint has to be known *before* any project exists — `login`, `sites`, and
// `use` all run before the file `use` writes — so pinning it in the project
// meant hand-writing a configuration purely to say "talk to local", including
// a `workspaceDir` that none of those verbs use. It is a property of the
// machine an operator is sitting at, not of the site they happen to be
// authoring, so it lives with the credential it is meaningless without.
export const SETTINGS_FILE_NAME = "settings.json";
export const SETTINGS_VERSION = 1;
export const SETTINGS_FILE_MODE = 0o644;

// The credential `login` writes and `logout` removes. It lives under the user's
// configuration directory, never in the repository: a credential inside the
// working tree is one `git add -A` away from being published, and one shared
// checkout away from being someone else's.
export const CREDENTIAL_DIRECTORY_NAME = "taproot-site";
export const CREDENTIAL_FILE_NAME = "credentials.json";
// Bumped by TR00645: the store went from many site credentials to one
// account sign-in per origin, which is a different record entirely. A v1
// store is refused with a message naming `login` rather than migrated —
// the CLI is unpublished, so the only v1 stores are in this repository, and
// a migration path would be code that exists for nobody.
export const CREDENTIAL_STORE_VERSION = 3;
export const CREDENTIAL_DIRECTORY_MODE = 0o700;
export const CREDENTIAL_FILE_MODE = 0o600;

// The browser page the CLI prints. It is composed from the reviewed API origin
// and never taken from a response, so a compromised or misconfigured server
// cannot steer an owner to somewhere else to approve a credential.
export const AUTHORIZE_CLI_PATH = "/authorize-cli";

/**
 * The workspace directory `use` writes into a configuration it creates
 * (TR00645).
 *
 * A real child directory rather than ".", because `validateWorkspaceDirectoryText`
 * rejects a "." segment: the workspace must be *beneath* the configuration, so
 * that pulling a site can never scatter page files over whatever else lives
 * beside taproot-site.json.
 */
export const DEFAULT_WORKSPACE_DIR = "site";
export const DEFAULT_LOGIN_KEY_NAME = "Site authoring CLI";
export const LOGIN_KEY_NAME_MAXIMUM = 100;

export const GITHUB_OUTPUT_RESULT_KEY = "taproot_site_result";
export const GITHUB_OUTPUT_KEY_PREFIX = "taproot_site";

// The verbs this binary accepts, in help order. The CLI matches the longest
// token sequence, so a two-token family ("pages push") never collides with a
// one-token verb.
export const VERB_PULL = "pull";
export const VERB_HELP = "help";
export const VERB_VALIDATE = "validate";
export const VERB_LOGIN = "login";
export const VERB_LOGOUT = "logout";
export const VERB_PAGES_BLOCKS_PULL = "pages blocks pull";
export const VERB_PAGES_PUSH = "pages push";
export const VERB_PAGES_META_SET = "pages meta set";
export const VERB_PAGES_DELETE = "pages delete";
export const VERB_AUTHORS_LIST = "authors list";
export const VERB_AUTHORS_ADD = "authors add";
export const VERB_AUTHORS_DELETE = "authors delete";
export const VERB_AUTHORS_SET = "authors set";
export const VERB_NAV_PUSH = "nav push";
export const VERB_REDIRECTS_CHECK = "redirects check";
export const VERB_REDIRECTS_PULL = "redirects pull";
export const VERB_REDIRECTS_PUSH = "redirects push";
export const VERB_FORMS_PULL = "forms pull";
export const VERB_FORMS_PUSH = "forms push";
export const VERB_FORMS_VALIDATE = "forms validate";
export const VERB_MARKETING_PULL = "marketing pull";
export const VERB_MARKETING_PUSH = "marketing push";
export const VERB_LINK_BUILD = "link build";
export const VERB_ANALYTICS_SUMMARY = "analytics summary";
export const VERB_THEME_PUSH = "theme push";
export const VERB_THEME_RESOLVE = "theme resolve";
export const VERB_FOOTER_PUSH = "footer push";
export const VERB_MEDIA_UPLOAD = "media upload";
export const VERB_MEDIA_IMAGES_LIST = "media images list";
export const VERB_MEDIA_IMAGES_GET = "media images get";
export const VERB_MEDIA_IMAGES_DESCRIBE = "media images describe";
export const VERB_APPROVE = "approve";
export const VERB_DEPLOY = "deploy";
export const VERB_PREVIEW_PAGE = "preview page";
export const VERB_PREVIEW_REVOKE = "preview revoke";
export const VERB_STATUS = "status";
export const VERB_DELIVERY_CHECK = "delivery check";
export const VERB_LEGAL_MAP = "legal map";
export const LEGAL_MAP_DEPLOYMENT = "A legal document manager must deploy the assignment in the Taproot app. "
  + "In Deployments, open Stage changes, select Site preferences, then choose Stage. Review the staged release and choose Deploy to production. "
  + "Wait for production to confirm the release before you retry CLI staging. "
  + "To discard a new assignment, run 'taproot-site legal map <purpose> clear'. "
  + "If the purpose was already published, restore its published page instead.";
export const VERB_DEPLOYMENTS_SHOW = "deployments show";
export const VERB_STAGING_REVIEW = "staging review";
export const VERB_HEALTH = "health";
export const VERB_SITES = "sites";
export const VERB_USE = "use";
export const VERB_WHOAMI = "whoami";
export const VERB_CHANGELOG = "changelog";

/** The command that lists what changed since a version, for the CLI to name after an upgrade (TR01225). */
export function changelogCommandSince(version) {
  return `${CLI_BINARY_NAME} ${VERB_CHANGELOG} --since ${version}`;
}

/** The page revision an authoring preview froze, in the order a page is looked up (TR01477). */
export const AUTHORING_PREVIEW_REVISIONS = Object.freeze(["draft", "approved", "published"]);

/**
 * How long a staging review lasts and what ends it (TR01237). The numbers come from the API's
 * StagingPreviewProtocol (handoff 2 minutes, session 5 minutes, no renewal); every help topic, verb note and
 * result that tells a reader about them repeats this one text.
 */
export const STAGING_REVIEW_SESSION_NOTE = "A review handoff works once and expires two minutes after it is minted. "
  + "Opening it starts a five-minute review session in that browser, and the session never renews: afterwards the "
  + "staging site redirects to the Taproot sign-in, so a reviewer without a Taproot account that can preview the "
  + "site needs a fresh link. Minting another handoff with the same key for the same site (staging review, "
  + "deploy --staging on a Standard site or with --handoff, redirects check or delivery check --staging) ends the earlier link and any session opened "
  + "from it, and that browser then shows 'Staging preview unavailable'; mint the link last, just before the "
  + "reviewer opens it. The session stays five minutes because it is the final staging check; to review a design "
  + "over several rounds, use the authoring preview instead (preview page): its snapshot lasts one hour and needs "
  + "no deploy.";

/** The design loop and its limits, short because help appearance --json is near its output bound (TR01477). */
export const PREVIEW_DESIGN_LOOP_NOTE = "Design loop with no deploy: theme push, then preview page <path> [<path>...] "
  + "under the draft theme; repeat, and deploy --staging only for the final check. Limits: Standard sites with a "
  + "ready staging address, up to five pages a command, one snapshot each; a page with no draft previews its "
  + "approved, then its published revision.";
export const PREVIEW_DESIGN_LOOP_POINTER = "The no-deploy design loop (theme push, then preview page, repeated) is described in help preview.";

/**
 * What an unset font weight means and how to fix a single-face family (TR01485). `validate`, `theme push` and
 * `help fonts` repeat this one text, so they cannot disagree.
 */
export const FONT_WEIGHT_DEFAULTS_RULE = "An unset weight is 700 for headings, brand and menu and 400 for body and monospace, "
  + "so a family without that face fails until the slot's own weight field names a face it has.";

/** What a single-face family's weight field takes: `normal` for a 400 face, otherwise the weight itself. */
export function singleFaceWeightValue(weight) {
  return Number(weight) === 400 ? "normal" : String(weight);
}

/**
 * What follows an approval (TR01485 F10). A bare `deploy --staging` stages the site's default selection, which can
 * include unrelated approved work, and `status` reports only counts, so the author checks the Deployments page first.
 */
export const DEPLOY_SELECTION_CHECK = "check the selected pages, settings groups and navigation on the site's "
  + "Deployments page, then run deploy --staging only when that whole default selection is wanted (otherwise stage "
  + "from the Deployments page's selective controls)";

/**
 * What follows a push of the named pages. A bare `approve` takes the whole workspace, so the step names each page
 * it approves and then sends the author to the Deployments page.
 */
export function pageApprovalSequence(pagePaths) {
  return `approve ${pagePaths.join(" ")}, then ${DEPLOY_SELECTION_CHECK}`;
}

/** The step for a push too large to name every page in: approve the pages it was given, a few paths at a time. */
export const BATCHED_APPROVAL_SEQUENCE = `approve the pages you passed to pages push, a few paths at a time, except pages that lost their schedule (the progress output has the command for each), then ${DEPLOY_SELECTION_CHECK}`;

/**
 * The sequence after a change that moves a page. A bare `pages push` or `approve` takes the whole workspace, so each
 * step names the page.
 */
export function pageChangeSequence(pagePath) {
  return `pages push ${pagePath}, then ${pageApprovalSequence([pagePath])}. If the push canceled a schedule, run the approve command it gives instead`;
}

/** `approve` refuses a legal page, so a person approves and publishes its saved draft in the app. */
export function legalApprovalStep(pageCount = 1) {
  return `approve and publish ${pageCount === 1 ? "it" : "them"} in the app`;
}

/** The sequence after a legal page changes: the CLI saves its draft under the site's legal grant, then the app takes over. */
export function legalPageChangeSequence(pagePath) {
  return `${CLI_BINARY_NAME} --legal-drafts pages push ${pagePath}, then ${legalApprovalStep()}`;
}

export const VERB_LEGAL_FACTS = "legal facts";
export const VERB_LEGAL_NEW = "legal new";

export const VERB_PLAN = "plan";
export const VERB_APPLY = "apply";
export const VERB_PLACES_SEARCH = "places search";
export const VERB_PLACES_SELECT = "places select";
export const VERB_PLACES_STRUCTURED_DATA_GET = "places structured-data get";
export const VERB_PLACES_STRUCTURED_DATA_SET = "places structured-data set";
export const VERB_PLACES_STRUCTURED_DATA_CLEAR = "places structured-data clear";
export const VERB_PAGES_STRUCTURED_DATA_GET = "pages structured-data get";
export const VERB_PAGES_STRUCTURED_DATA_SET = "pages structured-data set";
export const VERB_PAGES_STRUCTURED_DATA_CLEAR = "pages structured-data clear";
export const VERB_PLACES_CATEGORY_SET = "places category set";
export const VERB_PLACES_CATEGORY_CLEAR = "places category clear";
export const VERB_PLACES_CATEGORY_LIST = "places category list";
/** A bare 64-character lowercase hex digest: the shape of every revision and draft hash the site reports. */
export const HEX_DIGEST = /^[0-9a-f]{64}$/u;
/** The identity `plan` reports and `apply --plan` requires. */
export const PLAN_HASH = /^sha256:[0-9a-f]{64}$/u;
export const VERB_ENV = "env";
export const VERB_SOCIAL_STATUS = "social status";
export const VERB_SOCIAL_SUBMIT = "social submit";
export const VERB_SOCIAL_UPDATE = "social update";
export const VERB_SOCIAL_LIST = "social list";
export const VERB_SOCIAL_SHOW = "social show";
export const VERB_SOCIAL_CANCEL = "social cancel";
export const VERB_TASKS_LIST = "tasks list";
export const VERB_TASKS_SHOW = "tasks show";
export const VERB_TASKS_ADD = "tasks add";
export const VERB_TASKS_UPDATE = "tasks update";
export const VERB_TASKS_START = "tasks start";
export const VERB_TASKS_COMPLETE = "tasks complete";
export const VERB_TASKS_POSTPONE = "tasks postpone";
export const VERB_TASKS_PAUSE = "tasks pause";
export const VERB_TASKS_RESUME = "tasks resume";
export const VERB_TASKS_DELETE = "tasks delete";
export const VERB_NOTIFY = "notify";
export const VERB_SCHEDULE_LIST = "schedule list";
export const VERB_SCHEDULE_SET = "schedule set";
export const VERB_SCHEDULE_CANCEL = "schedule cancel";
export const VERB_SCHEDULE_DEFAULTS = "schedule defaults";

// Which authoring verbs a site accepts (TR00790), as `use` records it in the
// configuration and as the exchange reports it. Spelled for humans rather
// than copied from the wire enum, because the configuration is a file people
// read and edit.
export const SURFACE_STANDARD = "standard";
export const SURFACE_DOCS_PRESENTATION = "docs-presentation";
export const SURFACE_NONE = "none";
export const AUTHORING_SURFACES = Object.freeze([SURFACE_STANDARD, SURFACE_DOCS_PRESENTATION, SURFACE_NONE]);

export const DEPLOY_TARGET_STAGING = "staging";
export const DEPLOY_TARGET_RESET_STAGING = "reset-staging";
export const DEPLOY_TARGET_PRODUCTION = "production";
export const STAGING_DEPLOYMENT_ID_OPTION = "--staging-deployment-id";

/**
 * The refusal vocabulary TR00602/TR00603/TR00691 speak, collapsed into the five
 * distinct client behaviors plus an explicit "we do not know" value. The CLI
 * keeps these apart because an agent's correct next move differs for each:
 * see `ApiError.refusalKind()` in transport.js.
 */
export const REFUSAL_PLATFORM_PAUSED = "platform_paused";
export const REFUSAL_CREDENTIAL_REJECTED = "credential_rejected";
export const REFUSAL_PLAN_LIMIT = "plan_limit";
export const REFUSAL_THROTTLED = "throttled";
export const REFUSAL_CAPABILITY_MISSING = "capability_missing";
export const REFUSAL_CLI_OUTDATED = "cli_outdated";
export const REFUSAL_UNCLASSIFIED = "unclassified";

export const REFUSAL_KINDS = Object.freeze([
  REFUSAL_PLATFORM_PAUSED,
  REFUSAL_CREDENTIAL_REJECTED,
  REFUSAL_PLAN_LIMIT,
  REFUSAL_THROTTLED,
  REFUSAL_CAPABILITY_MISSING,
  REFUSAL_CLI_OUTDATED,
  REFUSAL_UNCLASSIFIED,
]);

// The validation field names the API refuses with. They are wire identities,
// not display strings, so they are matched case-insensitively but never
// reworded.
export const ROLLOUT_REFUSAL_FIELD = "SiteAuthoringRollout";
export const CREDENTIAL_REFUSAL_FIELD = "ExternalApiKey";
export const PLAN_LIMIT_REFUSAL_FIELD = "UpgradePrompt";

/**
 * The field Taproot refuses an outdated CLI with (TR00703).
 *
 * Named so the name alone is the instruction, because for every CLI published
 * before this check that is the whole message: an unknown refusal field prints
 * as "Taproot rejected the request field '<name>'." and nothing else.
 */
export const CLI_UPGRADE_REFUSAL_FIELD = "CliUpgradeRequired";

/**
 * How an operator gets current. Composed from {@link CLI_NAME} so the command
 * in a refusal cannot drift from the package that refusal is about.
 */
export const CLI_UPGRADE_COMMAND = `npm install -g ${CLI_NAME}@latest`;

/**
 * The platform switch behind every `platform_paused` refusal, and where the one
 * person who can undo it goes to look (TR00692).
 *
 * Held here rather than written out at each site because four surfaces say it —
 * the pre-write warning, `status`, `whoami`, and the refusal guidance — and a
 * setting key spelled four ways is a key an operator cannot search for. The key
 * is a wire identity and is never reworded; the location is display text.
 */
export const EXTERNAL_WRITES_SETTING_KEY = "site_authoring.external_writes_enabled";
export const EXTERNAL_WRITES_SETTING_LOCATION =
  "Admin → Platform settings → Site Authoring (\"External site authoring writes enabled\")";

/**
 * The `google.rpc.ErrorInfo` reason a key-mode permission denial carries
 * (TR00691, `SiteAuthoringKeyDenial` on the server). A wire identity, matched
 * exactly.
 */
export const CAPABILITY_REFUSAL_REASON = "SITE_AUTHORING_CAPABILITY_MISSING";

/**
 * The `field` a capability refusal reports on the JSON error.
 *
 * The server sends this refusal as `ErrorInfo`, not as a field violation — the
 * request is well formed and the credential is too narrow, so a `BadRequest`
 * would misstate the status. Automation still wants one shape to branch on, so
 * the CLI names the field itself, exactly as `platform_paused` carries
 * `SiteAuthoringRollout`. It is the CLI's own label rather than a value read
 * off the wire, which is why nothing matches an incoming field against it.
 */
export const CAPABILITY_REFUSAL_FIELD = "GrantedCapabilities";

/**
 * The `google.rpc.ErrorInfo` reasons a deploy carries when the site has hit a
 * commercial ceiling that no retry can clear (TR00445): the deployments-per-
 * billing-period allowance, or the bandwidth pause. Wire identities matched
 * exactly, within {@link SITE_DEPLOYMENT_REFUSAL_DOMAIN}. The refusal is
 * classified `plan_limit`, the same class as the page-count `UpgradePrompt`
 * field, because the right next move is the same: upgrade, or wait for the
 * reset the server names in `resets_at`.
 */
export const DEPLOYMENT_ALLOWANCE_REFUSAL_REASON = "DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED";
export const BANDWIDTH_ALLOWANCE_REFUSAL_REASON = "BANDWIDTH_ALLOWANCE_EXCEEDED";
export const SITE_DEPLOYMENT_REFUSAL_DOMAIN = "sites.taproot.io";
export const STAGED_RELEASE_STAGE_AGAIN_REFUSAL_REASON = "STAGED_RELEASE_STAGE_AGAIN";
export const STAGED_RELEASE_UPDATING_REFUSAL_REASON = "STAGED_RELEASE_UPDATING";

// gRPC `ResourceExhausted`. Transcoded responses carry the numeric code in the
// body; the HTTP mapping is 429.
export const GRPC_RESOURCE_EXHAUSTED = 8;
export const HTTP_TOO_MANY_REQUESTS = 429;

// gRPC `Unauthenticated`, and its HTTP mapping. The authority resolver refuses
// a bad credential with a bare status and no field violation at all, so status
// is the only thing there is to classify on: see `ApiError.refusalKind()`.
export const GRPC_UNAUTHENTICATED = 16;
export const HTTP_UNAUTHORIZED = 401;

// gRPC `NotFound`, and its HTTP mapping. Preview revocation classifies on it:
// the page or snapshot is not available to this caller on this site.
export const GRPC_NOT_FOUND = 5;
export const HTTP_NOT_FOUND = 404;

const NAVIGATION_WORKSPACE_BYTES = 2 * 1024 * 1024;

export const LIMITS = Object.freeze({
  configBytes: 16 * 1024,
  configPathBytes: 4 * 1024,
  // One version and one URL. Anything larger is not this file.
  settingsBytes: 4 * 1024,
  configDiscoveryParents: 32,
  workspacePathBytes: 4 * 1024,
  // Preserved destination children must fit when a legacy linked tree is pulled.
  navigationItems: 2_000,
  navigationWorkspaceBytes: NAVIGATION_WORKSPACE_BYTES,
  // Navigation replies include proto3 defaults that the workspace leaves out.
  navigationResponseBytes: 2 * NAVIGATION_WORKSPACE_BYTES,
  apiResponseBytes: 1024 * 1024,
  // Opted-in health comparisons add up to 25,000 resource IDs to a 2 MiB report.
  siteHealthComparisonResponseBytes: 4 * 1024 * 1024,
  // The overview carries a bucket for each day of a long period and of the one before it, and the Sources report
  // every tagged social, email or share address (TR01229).
  analyticsReportResponseBytes: 8 * 1024 * 1024,
  // A redirect map also exceeds the ordinary response bound: two thousand
  // entries with long absolute targets. Sized with its workspace file
  // (WORKSPACE_LIMITS.redirectsBytes).
  redirectMapResponseBytes: 8 * 1024 * 1024,
  // The author listing carries every site author's byline link and profile links. Two hundred authors with a
  // 2048-character link and a full profile-link list come to under 5 MiB even with every character escaped as
  // \uXXXX, which passes the ordinary bound (TR01465). Sized with its workspace file
  // (WORKSPACE_LIMITS.authorsBytes); the transport allows up to the redirect map's bound.
  authorListingResponseBytes: 8 * 1024 * 1024,
  requestMilliseconds: 60_000,
  uploadMilliseconds: 5 * 60_000,
  // A video is up to the license's upload cap (at most 250 MB) over one PUT, which
  // takes minutes where an image takes seconds.
  videoUploadMilliseconds: 2 * 60 * 60_000,
  deploymentMilliseconds: 30 * 60_000,
  previewMilliseconds: 5 * 60_000,
  // One command previews at most this many pages: the generator's render concurrency per site (TR01477).
  previewPages: 5,
  pollIntervalMilliseconds: 2_000,
  // How long after a staging deployment completes the edge can still serve the
  // previous release (TR01236): up to a minute for Workers KV to propagate the
  // route, plus the Worker's 30-second KV read cache and 30-second isolate cache
  // (docs/operations/published-site-worker-runbook.md, "Route resolution
  // freshness budget"). The wait is longer than the ceiling so one slow read does
  // not turn a propagating release into a false warning.
  stagingPropagationCeilingSeconds: 120,
  stagingServedMilliseconds: 180_000,
  stagingServedPollMilliseconds: 3_000,
  // Two reads in a row, because each read lands on one cached copy of the route.
  stagingServedConfirmations: 2,
  // The review notice sits at the end of the page, so the whole document is read.
  stagingServedPageBytes: 4 * 1024 * 1024,
  requestAttempts: 4,
  uploadAttempts: 4,
  diagnosticScalars: 2_000,
  githubOutputBytes: 64 * 1024,
  graphPreviewBytes: 256 * 1024,
  graphPreviewOutputBytes: 272 * 1024,
  credentialsBytes: 64 * 1024,
  // The store's read-modify-write is serialized by an exclusive lock file so two
  // overlapping logins (or a login racing a logout) cannot discard each other's
  // records — the store holds one record per API origin, so concurrent writes
  // across origins are real. Contention is human-scale and brief; the bound
  // exists so a crashed process's leftover lock fails loudly instead of hanging.
  credentialLockAttempts: 20,
  credentialLockRetryMilliseconds: 100,
  // The login poll takes its wait and its cadence from the authorization the
  // server actually issued (`expiresInSeconds`, `pollIntervalSeconds`) rather
  // than from a constant here, because the server owns that policy. These are
  // the walls that value is clamped between, so a wrong or hostile response
  // cannot turn one interactive sign-in into an unbounded wait or a poll fast
  // enough to trip the endpoint's own rate limiter.
  loginMaximumMilliseconds: 30 * 60_000,
  loginPollIntervalMinimumMilliseconds: 2_000,
  loginPollIntervalMaximumMilliseconds: 60_000,
});
