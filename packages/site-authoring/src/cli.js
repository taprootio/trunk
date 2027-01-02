import { formatAnalyticsReport } from "./analytics-report.js";
import { formatLegalFacts } from "./legal-privacy-facts.js";
import { deploymentOptions } from "./verbs/deployments-show.js";
import { normalizeStagingReviewPath } from "./api.js";
import { parseCliVersion } from "./cli-release.js";
import {
  CAPABILITY_CONTENT,
  CAPABILITY_DEPLOYMENTS,
  CAPABILITY_DESIGN,
  CAPABILITY_SOCIAL,
  CAPABILITY_TASKS,
} from "./capabilities.js";
import { capabilitiesForSurface } from "./surface.js";
import {
  CLI_BINARY_NAME,
  CLI_NAME,
  CLI_UPGRADE_COMMAND,
  CLI_VERSION,
  DEFAULT_LOGIN_KEY_NAME,
  DEPLOY_SELECTION_CHECK,
  DEPLOY_TARGET_PRODUCTION,
  DEPLOY_TARGET_RESET_STAGING,
  LIMITS,
  LOGIN_KEY_NAME_MAXIMUM,
  PLAN_HASH,
  PUBLISH_KEY_ENVIRONMENT_VARIABLE,
  REFUSAL_CREDENTIAL_REJECTED,
  RESULT_SCHEMA_VERSION,
  STAGING_DEPLOYMENT_ID_OPTION,
  STAGING_REVIEW_SESSION_NOTE,
  SURFACE_DOCS_PRESENTATION,
  SURFACE_STANDARD,
  VERB_APPLY,
  VERB_APPROVE,
  VERB_AUTHORS_ADD,
  VERB_AUTHORS_DELETE,
  VERB_AUTHORS_LIST,
  VERB_AUTHORS_SET,
  VERB_DELIVERY_CHECK,
  VERB_DEPLOY,
  LEGAL_MAP_DEPLOYMENT,
  VERB_LEGAL_MAP,
  VERB_DEPLOYMENTS_SHOW,
  VERB_STAGING_REVIEW,
  VERB_CHANGELOG,
  VERB_ENV,
  VERB_FOOTER_PUSH,
  VERB_FORMS_PULL,
  VERB_FORMS_PUSH,
  VERB_FORMS_VALIDATE,
  VERB_HEALTH,
  VERB_HELP,
  VERB_ANALYTICS_SUMMARY,
  VERB_LINK_BUILD,
  VERB_LEGAL_FACTS,
  VERB_LEGAL_NEW,
  VERB_LOGIN,
  VERB_LOGOUT,
  VERB_MARKETING_PULL,
  VERB_MARKETING_PUSH,
  VERB_MEDIA_UPLOAD,
  VERB_MEDIA_IMAGES_LIST,
  VERB_MEDIA_IMAGES_GET,
  VERB_MEDIA_IMAGES_DESCRIBE,
  VERB_NAV_PUSH,
  VERB_NOTIFY,
  VERB_PAGES_BLOCKS_PULL,
  VERB_PAGES_DELETE,
  VERB_PAGES_META_SET,
  VERB_PAGES_PUSH,
  VERB_PLACES_CATEGORY_CLEAR,
  VERB_PLACES_CATEGORY_LIST,
  VERB_PLACES_CATEGORY_SET,
  VERB_PLACES_SEARCH,
  VERB_PLACES_SELECT,
  VERB_PLACES_STRUCTURED_DATA_GET,
  VERB_PLACES_STRUCTURED_DATA_SET,
  VERB_PLACES_STRUCTURED_DATA_CLEAR,
  VERB_PAGES_STRUCTURED_DATA_GET,
  VERB_PAGES_STRUCTURED_DATA_SET,
  VERB_PAGES_STRUCTURED_DATA_CLEAR,
  VERB_PLAN,
  VERB_PREVIEW_PAGE,
  VERB_PREVIEW_REVOKE,
  VERB_PULL,
  VERB_REDIRECTS_CHECK,
  VERB_REDIRECTS_PULL,
  VERB_REDIRECTS_PUSH,
  VERB_SITES,
  VERB_SOCIAL_CANCEL,
  VERB_SOCIAL_LIST,
  VERB_SOCIAL_SHOW,
  VERB_SOCIAL_STATUS,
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
  VERB_STATUS,
  VERB_THEME_PUSH,
  VERB_THEME_RESOLVE,
  VERB_USE,
  VERB_VALIDATE,
  VERB_WHOAMI,
  VERB_SCHEDULE_CANCEL,
  VERB_SCHEDULE_DEFAULTS,
  VERB_SCHEDULE_LIST,
  VERB_SCHEDULE_SET,
} from "./constants.js";
import {
  asSiteAuthoringError,
  hasAsciiControl,
  isCanonicalUuid,
  SiteAuthoringError,
} from "./errors.js";
import { DESIGN_FILE_OPTIONS, DESIGN_HELP_ROWS, DESIGN_VERB_NAMES, runDesignCli } from "./design-cli.js";
import { LOCAL_CERTIFICATE_RECOVERY } from "./local-certificate.js";
import { failureResult, humanFailure, serializeResult, writeGithubActionsOutput } from "./output.js";
import { createProgressReporter } from "./progress.js";
import {
  formatReferenceResult,
  getAppearanceReference,
  getComponentReference,
  getDesignBlueprint,
  getFooterReference,
  getPageTypeReference,
  getSectionsReference,
  getSettingsReference,
  getThemeComponentReference,
  getThemeIndexReference,
  getThemeReference,
  getTokenReference,
  getWorkflowReference,
  listComponentTypeReferences,
  listDesignBlueprints,
  listPageTypeReferences,
  listThemeComponentGroups,
  PAGE_CHANGE_GUIDANCE,
  PAGE_SOURCE_CONFLICT_RULE,
  searchThemeProperties,
  DESIGN_TYPES,
  PAGE_TYPES,
  REFERENCE_TOPICS,
  REFERENCE_VERSION,
} from "./reference-help.js";
import { FONT_CATEGORIES, getFontCatalogReference } from "./font-catalog.js";
import { LINK_SOURCES } from "./marketing-contract.js";
import { assertCliCurrent } from "./session.js";
import { ApiError } from "./transport.js";
import { imageDescriptionOptions, imageListOptions, requireImageId } from "./image-description-contract.js";
import { parseOutFileArgument } from "./out-file.js";
import { formatThemeResolve } from "./theme-resolve.js";
import { encodePageTokenReach } from "./token-reach.js";
import { applyVerbOptions, takeVerbOptions, verbOptionHelp } from "./verb-options.js";
import { VERB_HANDLERS } from "./verbs/index.js";
import { siteNeedsWorkspaceError } from "./verbs/validate.js";

const LINK_SOURCE_KEYS = LINK_SOURCES.map((source) => source.key);
const GLOBAL_COMMAND_OPTIONS = new Set(["--config", "--legal-drafts", "--managed-structured-data"]);

/**
 * The verbs the local version gate applies to (TR00703).
 *
 * These commands use the recorded server version before working offline.
 * Taproot owns the online version check. Gating `login`,
 * `logout`, or `env` would take away the commands an operator needs while they
 * are outdated. `--help` and `--version` are outside it for the same reason:
 * they are how someone finds out what they have.
 */
const VERSION_GATED_OFFLINE_VERBS = Object.freeze([
  VERB_HELP,
  VERB_VALIDATE,
  VERB_FORMS_VALIDATE,
  VERB_THEME_RESOLVE,
  VERB_WHOAMI,
]);

// One entry per verb, in help order. `tokens` is the exact leading positional
// sequence; matching prefers the longest sequence, so a two-token family can
// never be shadowed by a one-token verb.
const VERBS = Object.freeze([
  {
    name: VERB_HELP,
    tokens: ["help"],
    summary: "Show offline authoring reference help for agents.",
  },
  {
    name: VERB_VALIDATE,
    tokens: ["validate"],
    summary: "Check a whole workspace or offline fixture at once, or initialize a fixture with --init.",
    positionals: "fixturePath",
    offline: true,
    // Only --site opens a session, to read the images the pages place; a plain validate never does (TR01371).
    siteOption: true,
    structuredDataFile: true,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    note:
      "With no directory, checks the pulled workspace taproot-site.json names; with one, checks that directory, which "
      + "is either an offline fixture (manifest.fixture.json) or a pulled workspace. Every page source, the theme, "
      + "appearance, header, brand, footer, navigation, redirects, and forms are checked with the validators the "
      + "pushes use, and the refusing validators' findings are reported at once in error.problems (each with its code and "
      + "optional field, a file for most findings, and a line for a Markdown page when the problem has a source line) rather than one per run: "
      + "every problem in a .pm.json page, and every section decoration, background and section-owned image problem "
      + "in a free-form Markdown page. An ordinary .pm.json document finding carries a "
      + "file-qualified field (pages/post.pm.json:data.body), so read the source path from field; a refusal that merges "
      + "several files' problems also adds file, and drops field when it only repeats file. A .pm.json recipe step finding "
      + "is the other shape: it carries file plus a document-relative field. Any other Markdown problem "
      + "stops that file at its first, and so does a decoration or background problem in a typed page such as an "
      + "article; recipe steps report all of theirs. The JSON keeps the problems that fit its size budget and reports "
      + "problemCount always, and problemsTruncated: true only when some were dropped; error.problems holds at most 5,000, and stderr lists the problems kept. "
      + "A pulled workspace is checked offline against the pages (generated ones included, "
      + "so navigation to a folder index resolves), images, and baselines its manifests recorded at the pull. "
      + "A link whose address is only http(s):// plus its own text (left by older editor autolinking) is reported in "
      + "linkWarnings without refusing; pages push reports the same for the pages it sends. "
      + "The site checks that can run offline are reported in findings (a rule id, severity, file, and the value "
      + "found, such as link.page_missing for a link to a page the workspace does not have) and never refuse a "
      + "warning. For a free-form page they include the page-structure rules: seo.h1_missing when no heading, banner "
      + "title or hero title is the page's h1, seo.h1_demoted when a # heading or a hero title is published as an h2 because the "
      + "banner's overlay text, a hero title or an earlier # heading already is the h1 (detail names which), "
      + "seo.heading_renumbered and seo.heading_before_title for headings published at another level, "
      + "a11y.link_text_empty. validate cannot see an integration placement's rendered h1, because a placement carries no "
      + "HTML in the document: an earlier placement can make a level-1 heading (a Markdown page has no placement syntax) "
      + "or a hero title render as an h2 without an seo.h1_demoted finding, and a page whose only h1 comes from a "
      + "placement can still receive seo.h1_missing, so check the published page for those. Adopted fragments are "
      + "different: their stored HTML is visible to validate and can trigger seo.h1_demoted. Image-default completeness (a11y.image_default_missing) needs the site's own image "
      + "records, so plain validate lists it in siteChecks.skipped with imageCheckReason; validate --site reads those "
      + "records and reports each undescribed image the workspace places in imageFindings, with the exact 'media images "
      + "describe' command for its fix (notInSiteLibrary lists placed ids that are not in the site's library: deleted, another site's, or owned media such as a copied video poster, on which no description can be set). Placement alt strings "
      + "never decide whether an image default is missing; they only suggest the text. --site needs a workspace and a "
      + "sign-in, so it is refused with a directory argument or --init (validate.site_needs_workspace), and a managed "
      + "Docs site is not read. Compact form findings (form.compact_unavailable) identify workspace or catalog evidence in detail. "
      + "When evidence is unavailable, siteChecks.formCompactCheckReason gives form_definition_unavailable and a message. "
      + "Known author-entered metadata also receives missing, "
      + "short, long and repeated-title description advice (title guidance 15–70 characters; description 50–160). "
      + "These are writing suggestions, never requirements. The terminal lists errors and publishing warnings "
      + "ahead of title and description advice. Generated custom values are checked; generated "
      + "defaults, home-page settings and unknown fields are listed in siteChecks.deferredToDeployment. "
      + "siteChecks.checkedInEditor names rules only the page editor evaluates, such as a selected cover; "
      + "siteChecks.checkedBySite names rules whose evidence comes from site records; 'status' reads their "
      + "stored deployment report under siteHealth without compiling or rescanning drafts. A redirect source the site would refuse names its rule in "
      + "error.problems[].rule. This proves local structure and semantics only. It does not prove "
      + "authorization, live site ownership, concurrency, persisted round trips, or rendering: 'plan' checks a "
      + "workspace against the live site, and 'pages push --dry-run' does that for pages alone. "
      + `See '${CLI_BINARY_NAME} help fixture' for the fixture manifest contract and for the path of the complete `
      + "example fixture this package ships, which needs no credential and no pulled site. "
      + "With --init, the directory is a new destination; the current pulled workspace or --config supplies the source.",
  },
  {
    name: VERB_LOGIN,
    tokens: ["login"],
    summary: "Authorize this CLI against a Taproot account through a browser approval.",
    credentialFree: true,
    configFree: true,
    keyName: true,
    note: "Starts a device-authorization exchange, prints the approval URL and an eight-character code, and waits for "
      + "an owner to enter that code and approve in a browser they are already signed in to. Typing the code — rather "
      + "than following a prefilled link — is what proves the approver can see this terminal. "
      + "Ordinary login needs no site and no taproot-site.json: what it authorizes is the account, so it works in any directory "
      + "immediately after install. Choose a site afterwards with 'sites' and 'use'. "
      + "With --legal-drafts it requests a separate 24-hour grant for the selected standard site; use the global --legal-drafts option before site commands to select that grant. "
      + "The approval URL is composed from the reviewed API origin and is never taken from a response. "
      + "The issued sign-in is written to credentials.json under $XDG_CONFIG_HOME/taproot-site/ (falling back to "
      + "~/.config/taproot-site/), directory 0700 and file 0600, one per API origin, replacing any sign-in already "
      + "stored for that origin. The secret itself is never displayed, logged, or placed in the JSON result: the "
      + "result names the credential by id and display prefix only. The display prefix is tr_live_ for production Taproot "
      + "and tr_test_ for any other Taproot, so a tr_test_ credential can never act on production. "
      + "The sign-in authorizes nothing on any site — it lists the account's sites and exchanges itself for "
      + "short-lived site credentials. It expires after 24 hours without a successful exchange, and any "
      + "expiry the approver chose bounds that: using the CLI keeps it alive, but never past their date. "
      + `${PUBLISH_KEY_ENVIRONMENT_VARIABLE} always takes precedence over the stored sign-in and skips the exchange `
      + "entirely, so existing automation is unaffected by logging in. "
      + "--quiet is rejected for this verb: the approval URL and code reach the operator only as progress, before "
      + "any JSON result exists, so silencing them would make the approval impossible to complete. "
      + "A denied, expired, or timed-out approval stores nothing. If Taproot reports the authorization was already "
      + "claimed, a credential was issued that this command never received: revoke it under Account -> Settings -> "
      + "API keys.",
  },
  {
    name: VERB_LOGOUT,
    tokens: ["logout"],
    summary: "Discard the stored Taproot sign-in.",
    credentialFree: true,
    configFree: true,
    note: "Removes the stored sign-in for this API origin and reports whether one was there. This is a local discard "
      + "only: it does not revoke anything, and the credential stays valid until an owner revokes it under "
      + "Account -> Settings -> API keys. Logging out with nothing stored is a success.",
  },
  {
    name: VERB_SITES,
    tokens: ["sites"],
    summary: "List this account's sites and the authoring verbs each accepts.",
    configFree: true,
    note: "Runs on the stored sign-in rather than a site credential, and is one of exactly two things that credential "
      + "can do. Every standard and Docs site on the account is listed with its kind and authoring surface: a "
      + "standard site takes every verb; a managed Docs site takes design and theming only (pull, theme push, "
      + "footer push, media upload, deploy, status), because its pages, navigation, and redirects come from the "
      + "Docs artifact; a prebuilt Docs site takes no verb at all. 'use' can select any of them.",
  },
  {
    name: VERB_USE,
    tokens: ["use"],
    summary: "Choose the site the next command writes to.",
    configFree: true,
    positionals: "siteSelector",
    note: "Accepts a site id, an exact name, or an unambiguous case-insensitive name, and records the choice as "
      + "siteId in the taproot-site.json found in this or a parent directory, keeping its workspaceDir; it creates "
      + "one in the current directory only when none is found. It also records "
      + "the site's authoringSurface, which is what lets a later verb refuse offline when the site "
      + "cannot take it. Two sites sharing a name is refused rather than guessed: pass the site id instead. "
      + "A leading --config <path> chooses the file to rewrite instead: use rewrites that file, keeping its workspaceDir, "
      + "and the file must already exist (config.not_found otherwise); it never creates one there. When the parent "
      + "chain holds more than one taproot-site.json, discovery refuses with config.ambiguous, and a leading "
      + "--config <path> chooses the intended one.",
  },
  {
    name: VERB_WHOAMI,
    tokens: ["whoami"],
    summary: "Report the Taproot, account, site, and sign-in expiry in effect.",
    credentialFree: true,
    configFree: true,
    offline: true,
    // Offline but not self-contained: it reads both the store and the
    // configuration, so it accepts --config and must not claim otherwise.
    readsLocalState: true,
    note: "Answers entirely from local state — the stored sign-in and the configuration — so it still works when the "
      + `network or the credential does not. Reports whether ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} is set, but never `
      + "its value. The sign-in secret is never printed; the credential is named by id and display prefix, which are "
      + "what an owner needs to revoke it. The display prefix is tr_live_ for production Taproot and tr_test_ for any "
      + "other Taproot.",
  },
  {
    name: VERB_CHANGELOG,
    tokens: ["changelog"],
    summary: "List what changed in each CLI release, offline.",
    credentialFree: true,
    configFree: true,
    offline: true,
    sinceOption: true,
    note: "Only the latest CLI is accepted, so an upgrade can be forced at any time. After one, run "
      + "'changelog --since <the version you upgraded from>' to see every release's note and the behavior it changed, "
      + "and which help topics (help <topic>) to read again. With no --since it prints the installed release's entry. "
      + "It reads the package's own record, needs no sign-in or site, and still runs when this CLI is outdated. "
      + "It accepts --config <path> before or after it and ignores it. "
      + "The result lists entries newest first, each { version, note, behavior, help }; complete is false when "
      + "--since starts before the oldest release the record covers. 'status' reports the installed release's note.",
  },
  {
    name: VERB_ENV,
    tokens: ["env"],
    summary: "Show or switch which Taproot the CLI talks to.",
    credentialFree: true,
    configFree: true,
    offline: true,
    // Offline, but it reads the stored endpoint and the credential store to
    // report whether you are signed in where you just switched to.
    readsLocalState: true,
    positionals: "environmentSelector",
    note: "With no argument it reports the current Taproot and whether this machine is signed in to it; with "
      + "'production' or 'local' it switches. The choice is remembered per machine, beside the credential, because "
      + "it has to be known before any taproot-site.json exists — 'login', 'sites', and 'use' all run before the "
      + "file 'use' writes. Sign-ins are stored per origin, so switching away and back finds the one that was "
      + "already there. An explicit loopback URL ending in '/api' is accepted for development; nothing else is.",
  },
  {
    name: VERB_PULL,
    surface: SURFACE_DOCS_PRESENTATION,
    // Pages and the four settings groups, and every one of those gates on
    // site.theme.manage — so a read-only snapshot still needs Design.
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN],
    tokens: ["pull"],
    settingsOnly: true,
    summary: "Snapshot pages, navigation, and settings into the local workspace.",
    note: "Every page path keeps exactly one authoritative source. A page whose manifest entry names a source that is "
      + "still on disk keeps that file, so pull never writes a '.pm.json' beside a tracked '.md'. "
      + "For a page tracked as Markdown the site's own document is kept as internal state under "
      + "'.taproot-site-state/' instead; it is never a page source and is never pushed, and you can ignore that "
      + "folder in version control. "
      + "A manifest entry that was never saved (no pageId) and whose source is still on disk is kept, not dropped; "
      + "the result lists these as keptPendingPages, and 'pages push' creates them. "
      + "To change a page's source format, remove the tracked source and author the other format beside it — two "
      + "editable sources for one path is a refusal, not a guess. "
      + "Markdown is deliberately one-way, so a page edited on the site since the last pull cannot be rewritten as "
      + "Markdown: pull refuses with pages.pull_conflict before changing anything under 'pages/', preserves the "
      + "site's version under '.taproot-site-state/', and leaves you to either push the local source or delete it "
      + "and pull again. A locally edited '.pm.json' is kept rather than overwritten for the same reason. "
      + "A tracked Markdown page conflicts when the site moved: its stored-state revision moved, or its display "
      + "date moved for a page type that has one. A '.pm.json' page is refreshed when the site moved, and "
      + "conflicts only when it also has unpushed local edits (its body, or its title, path, description or author "
      + "in the manifest). The revision covers the stored body, title, path, short description, cover image and share image. "
      + "For an authored page (Markdown or ProseMirror) approve, staging and production publication never move it; "
      + "a legal page's version stamp is written at publication and does move it; a place review's effective "
      + "category is applied only to the release, so a category override does not move it. The Differs-at paths of "
      + "a refusal explain it and never decide it. "
      + "First revisions adopted without a completed body comparison are counted in pages.revisionsRecordedWithoutBodyComparison "
      + "and announced on the human channel. New downloads and compared bodies are excluded. "
      + "A page Taproot generates (the published archive, the map or a folder) is pulled as an update-only '.pm.json' "
      + "(template 'generated'): you edit its custom title, breadcrumb title, custom description and introduction, "
      + "and the manifest keeps the title and description the site reports. "
      + "A form a page places is written back by its key, the name 'forms/<key>.json' uses, though the site stores "
      + "the form's id. Use --settings-only to refresh presentation files with Design access while keeping the "
      + "workspace's content inventory. Standard site reusable blocks are written to settings/reusable-blocks.json.",
  },
  {
    name: VERB_PAGES_BLOCKS_PULL,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["pages", "blocks", "pull"],
    summary: "Refresh the site's page block catalog in the workspace manifest.",
    note: "Use a workspace already bound to this site. The catalog records available forms and reusable block "
      + "choices. Set reusableKey to a key of the same type. Form references also accept width. Include publishing "
      + "preferences in a release for a definition only in draft. An empty list means there are no choices; an "
      + "omitted list means this Taproot did not supply it.",
  },
  {
    name: VERB_PAGES_META_SET,
    tokens: ["pages", "meta", "set"],
    offline: true,
    // Offline, but it reads taproot-site.json and edits the workspace manifest.
    readsLocalState: true,
    writesWorkspace: true,
    metaOptions: true,
    positionals: "metaPagePath",
    summary: "Set a tracked page's title, description or author in the workspace; 'pages push' sends it.",
    note: "Names one page by its path ('/' for the homepage) and sets --title, --description, --author, "
      + "--display-author, --structured-data-person, --card-context, --share-image, or any of "
      + "them, in the workspace's record of that page. A .pm.json page keeps its title, description and author "
      + "there, including before the first push of a tracked .pm.json draft. A Markdown page keeps them in its front "
      + "matter, which is edited instead. A free-form page shows no byline. --display-author chooses its author in structured data. "
      + "An empty value uses the owner's site author when the owner is a current site member. Otherwise it clears the display-author selection. "
      + "Credit from author: <handle> still supplies the author when there is no displayAuthor. "
      + "--structured-data-person false leaves the Person out of that structured data and true restores it; both "
      + "options are stored in the manifest. A new typed .pm.json draft stores --display-author in its source. "
      + "For existing typed pages, edit displayAuthor and structuredDataPerson in the source (pages.meta_free_form_only). Legal and generated pages "
      + "take neither option. --author names a site author by handle or a member by email address (see 'authors list'); it only fills a page that has no author, and a page that already has a different one is refused "
      + "(pages.author_conflict). A name missing from authors.json is only warned about (authors.json can be older "
      + "than the site's list); 'pages push' checks it against the site. --author \"\" drops an author that has not "
      + "been sent; it never removes the site's. "
      + "A generated page keeps its own in its source (data.customTitle and data.customDescription), which this "
      + "edits; an empty --title or --description there clears the custom value so the page uses its generated one. "
      + "A description longer than 160 characters is warned about (search results cut it off) and one longer than "
      + "1000 is refused. A folder's generated page also takes --card-context, the name of a theme context "
      + "(see 'theme resolve'): the cards of the pages listed under that folder and its subfolders use its colors. "
      + "An empty value inherits from the nearest parent folder that names colors, then from the site's card "
      + "colors; it is refused on any page that is not a folder (pages.meta_page_readonly). "
      + "--share-image names the library image that link previews use instead of the cover or content image; it does "
      + "not appear in the page. It applies to free-form .pm.json pages, and an empty value clears it. Other pages "
      + "keep it in their source (shareImage in front matter, shareImageId in .pm.json). "
      + "Nothing is sent. " + PAGE_CHANGE_GUIDANCE,
  },
  {
    name: VERB_PAGES_DELETE,
    surface: SURFACE_STANDARD,
    // Deleting is Content; the navigation read that checks for a dangling item is Design.
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN],
    tokens: ["pages", "delete"],
    dryRun: true,
    positionals: "deletePagePath",
    summary: "Delete one page (a live page is staged for removal until you deploy), and remove its source from the workspace.",
    note: "Names one page this workspace tracks by its path and deletes it from the site, "
      + "then removes its source file and manifest entry so the next pull or push does not bring it back. "
      + "A draft or staged page that was never published is removed outright and its path is free again. A page "
      + "the live site serves is not taken off it by the delete: the site stages the removal (effect "
      + "removalStaged) and the page stays live until a deployment promotes it, so run 'deploy --staging', "
      + "review the staging site, then 'deploy'. A deployment is also how a staging candidate that held a page "
      + "is refreshed. A staged removal can be undone only in the app, with Keep page on the Pages list. The same fence as 'pages push' runs first: a page changed on "
      + "the site since this workspace last reconciled with it is refused with pages.push_conflict and nothing is "
      + "deleted; run 'pull' and decide again. A page that navigation, the footer or a form's after-submit page "
      + "still uses is refused with pages.delete_referenced, naming each use; remove those first. A redirect that "
      + "lands on the path is reported in redirectsToPage and does not stop the delete. Links from other pages "
      + "are not checked here: run 'validate' afterwards (link.page_missing). The home page, 404, generated pages, "
      + "legal documents and integration-managed pages are refused. --dry-run runs every check and reports what "
      + "would be deleted, or staged for removal, without sending anything. A page the site has already deleted "
      + "or staged for removal (an interrupted run) is only cleaned from the workspace and reports effect "
      + "alreadyDeleted or alreadyRemovalStaged.",
  },
  {
    name: VERB_AUTHORS_LIST,
    surface: SURFACE_STANDARD,
    // Naming an author is part of writing a page, and the site gates both the
    // list and the creation on the permission that creates pages (TR01196).
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["authors", "list"],
    summary: "List site authors, including those linked to members, and members who can create pages. Refreshes authors.json.",
    note: "Use a site author's handle, such as jane-doe, or an eligible member's email to credit a page. A member "
      + "named by email becomes the page owner and their site author supplies its default byline. "
      + "Names that match after trimming and ignoring case are reported with their handles. "
      + "The result lists authors { handle, displayName, hasEmail } "
      + "and members { email, displayName }, and rewrites authors.json, which the offline checks ('validate', "
      + "'pages meta set') read to warn about a name it lacks. authors.json holds members' email addresses: keep it "
      + "out of a public repository. "
      + "A site author's own address is private and is never listed or written.",
  },
  {
    name: VERB_AUTHORS_ADD,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["authors", "add"],
    positionals: "authorHandle",
    authorOptions: true,
    summary: "Create an added site author, such as a pen name or someone you want to credit.",
    note: "Give the handle (lowercase letters, digits and single hyphens, at most 64 characters; it never changes) "
      + "and --name, the name readers see on the byline. --email is optional: it is kept private, never published, "
      + "and lets the person be linked to a Taproot account later. --link-page <site path or resourceId> or "
      + "--link-url <address> gives the byline a link, one or the other (authors.link_conflict): a page is named by "
      + "the path .taproot-site-manifest.json records for it ('/' for the home page) and a web address is an "
      + "absolute http or https address. --image <media path or image id> shows an image from the site's media "
      + "library beside the byline; a path is resolved through .taproot-site-media.json. A page path or media path "
      + "the workspace does not record is refused before any request (authors.link_page_unknown, "
      + "authors.image_unknown); the site refuses an address it cannot link (authors.link_url_invalid) and an id "
      + "that is not this site's page or image (the same codes). Then credit pages to the author with "
      + "'author: <handle>' in a page's front matter or 'pages meta set <path> --author <handle>'. "
      + "--same-as <url>, repeated for each, lists the author's profiles elsewhere (up to 10 https addresses, in "
      + "order; search engines use them to recognize the author on each credited page that keeps its Person); an address that is "
      + "not an https profile link is refused before any request (authors.same_as_invalid). A handle the site "
      + "already has under another name is refused (authors.handle_taken); under the same name it succeeds with "
      + "existing: true. A link, image or --same-as list is compared only when its option was passed, so repeating "
      + "a command after someone added a link still succeeds; a passed value that differs is refused with "
      + "authors.handle_taken and points at 'authors set'. "
      + "Different handles can share a display name. The result warns when this author shares one. "
      + "authors.json is updated with the author.",
  },
  {
    name: VERB_AUTHORS_SET,
    surface: SURFACE_STANDARD,
    // A change to the name, link or image of an author on published pages
    // queues a deployment, so a content-only credential would always be
    // refused there. One static declaration per verb: an email-only change
    // asks for both too (TR01401).
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS],
    tokens: ["authors", "set"],
    positionals: "authorHandle",
    authorOptions: true,
    authorSet: true,
    summary: "Change a site author's name, private email, byline link, image or profile links.",
    note: "Names one site author by handle and sends only the options given; everything else keeps its stored value. "
      + "--name changes the name readers see and --email the private address (--no-email removes it). --link-page "
      + "<site path or resourceId> or --link-url <address> sets the byline link, replacing the other kind; --no-link "
      + "removes it. --image <media path or image id> sets the image from the site's media library and --no-image "
      + "removes it. --same-as <url>, repeated for each, replaces the author's profile links (up to 10 https "
      + "addresses, kept in order; search engines use them to recognize the author) and --no-same-as removes them "
      + "all; an address that is not an https profile link is authors.same_as_invalid, before any request. With no "
      + "option the command is refused (authors.set_empty), as are options that contradict each "
      + "other (authors.link_conflict for --link-page with --link-url or --no-link with either, "
      + "authors.image_conflict for --image with --no-image, authors.email_conflict for --email with --no-email, "
      + "authors.same_as_conflict for --same-as with --no-same-as), "
      + "before any request. A page or media path the workspace does not record is authors.link_page_unknown or "
      + "authors.image_unknown, and the site refuses an unusable address (authors.link_url_invalid) or id the same "
      + "way. A handle the site does not have is authors.handle_unknown. Changing the name, link, image or profile "
      + "links of an author who appears on published pages queues one production deployment, so the credential "
      + "needs the deployments capability and the account must be allowed to deploy; otherwise the change is "
      + "refused with authors.deployment_refused, or while a deployment is running. authors.json is refreshed.",
  },
  {
    name: VERB_AUTHORS_DELETE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["authors", "delete"],
    positionals: "authorHandle",
    summary: "Delete an unused site author by handle and refresh authors.json.",
    note: "Use 'authors list' to find the handle. The site refuses a handle it cannot find (authors.handle_unknown), "
      + "an author linked to a site member (authors.author_linked), or an author credited by a draft, approved "
      + "or published page or a retained release (authors.author_in_use). Archived page versions lose the "
      + "credit, which needs permission to edit every page. An author that a deleted page shows instead of the "
      + "person who wrote it is refused with the same code: restore the page, choose another display author and delete "
      + "it again. The command needs the content capability.",
  },
  {
    name: VERB_PAGES_PUSH,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["pages", "push"],
    dryRun: true,
    describeMissingImages: true,
    summary: "Create and update pages from the local workspace.",
    positionals: "pagePaths",
    note:
      "Positional page paths narrow the push to those pages; with none, every workspace page is validated and sent. "
      + "A page names a form by key (formKey); the push looks each key up on the site, sends the form's id, and "
      + "refuses a key the site does not have or has archived (pages.form_unknown, pages.form_archived) before writing, and says whether the key's forms/<key>.json is in the workspace. validate refuses the same key offline (rule form.key_unknown) when the workspace has a forms/ directory and no file in it is for that key. "
      + "A link in a page being sent whose address is only http(s):// plus its own text is reported in linkWarnings "
      + "(content.link_autolinked) without refusing. "
      + "Before anything is sent (and in --dry-run), the push reads the site's records of the images the selected "
      + "pages place, once, and reports each with no default description in siteHealthPrecheck: status (checked, "
      + "partial or not_checked, with a reason code when some or all of the read failed), imageFindings with the exact "
      + "'media images describe' command for each, and notInSiteLibrary for placed ids the site did not return. It covers "
      + "every selected page, changed or not, never refuses, and is not made by apply. "
      + "With --describe-missing-images (also with --dry-run, which writes nothing) the push then sets each placed image's missing "
      + "default description from the one alt text its selected placements agree on, after the pages are saved and "
      + "never over an existing description, and reports describedImages, present only with the flag: set and skipped "
      + "each { total, items, truncated? } (set items are { imageId, description }, skipped items { imageId, reason }), "
      + "and reason when the image read did not complete. Skip reasons: alts_disagree, no_alt, unusable_alt, "
      + "revision_moved, invalid_description, write_failed, write_unknown (the write may have committed), write_denied, "
      + "not_read and already_described. Only custom or unset placements count, so a stale inherited alt never restores "
      + "a default. A rejected credential, an outdated CLI or a paused platform fails the command after the pages were "
      + "saved, with completedWrites naming what was written; throttling or a denied write stops further writes and "
      + "exits 0. Once images are set, nextStep is approve while any selected page holds a draft and deploy --staging "
      + "otherwise. With page paths, nextStep names every selected page that still holds a draft, sent now or earlier "
      + "(approve <path...>, then the Deployments page check) so a bare approve cannot take unrelated drafts; a batch "
      + "too large to name gets a bounded step to approve the pages you passed a few paths at a time, and a legal "
      + "page goes to the app. "
      + "Repeating the author a page already has sends no author update. "
      + "A page is created without an author unless its source names one ('author:' in the front matter, or 'pages "
      + "meta set --author'); the pages created that way are listed in pages.authorless with how to credit them, except one whose "
      + "source names a displayAuthor (the site author's handle). A member email assigns ownership. displayAuthor "
      + "chooses public credit. On create, an omitted or empty displayAuthor uses the owner's linked byline or a "
      + "site-author credit from author. On update, omission keeps a saved selection and uses the owner's default "
      + "when there is no selection. An empty value asks for that default again, or clears the selection when there "
      + "is no current member owner. The save reports the resolved byline handle and whether it used or created "
      + "the owner's default. A dry run leaves the site unchanged. "
      + "The homepage is recorded with an empty path, so address it as '/'. "
      + "A selected path resolves to its one authoritative source from metadata alone, and that page is then validated "
      + "exactly as a whole push would validate it — site binding, manifest integrity, live create-or-update "
      + "resolution, system-page rules, path uniqueness against the live site, media ownership, a live page whose "
      + "stored-state revision moved since this workspace last reconciled with it (pages.push_conflict), and two "
      + "workspace files claiming one path all still fail closed. What a selection does not do is convert or validate the "
      + "documents of pages it is not sending: an unrelated page left on an obsolete contract is reported by the "
      + "whole-workspace push, not used to block this one. The result states the selection and how many sources were "
      + "discovered and validated. "
      + "Every selected page is checked before anything is sent, and a refusal lists every problem found in "
      + "error.problems with its file, code, and field. --dry-run does all of that against the live site, reports "
      + "which pages would be created, updated, or left unchanged, and sends nothing; it exits 1 when there are "
      + "problems. "
      + "A generated page's source is update-only: a push refuses to create one (pages.generated_create), move it "
      + "(pages.generated_move), or change what it is (pages.generated_identity). A generated page you did not edit "
      + "never blocks a whole-workspace push, and one the site no longer has is reported as pages.staleGeneratedSources "
      + "and skipped (naming its path refuses with pages.generated_create). "
      + "See 'taproot-site help page free-form' for the stable manifest and error contract.",
  },
  {
    name: VERB_PLACES_SEARCH,
    surface: SURFACE_STANDARD,
    // A key finds the places for the place reviews it writes, so page editing
    // is what it needs; each search is a billed Google Places request.
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "search"],
    positionals: "placeQuery",
    summary: "Search Google Places for the place a review names; reports predictions and a session token.",
    note: "Give the place's name and city, such as 'places search Blue Bottle Coffee Oakland'. Each prediction "
      + "carries a googlePlaceId; pass the one that matches, with the reported sessionToken, to 'places select' to "
      + "get the Taproot placeId a place review's front matter needs. Searches and the select that follows them are "
      + "one billed session, so search with a precise query rather than many broad ones.",
  },
  {
    name: VERB_PLACES_SELECT,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "select"],
    positionals: "placeSelection",
    placeAnswers: true,
    summary: "Record a places search prediction as a Taproot place and report its placeId.",
    note: "Takes the googlePlaceId from 'places search', then that search's sessionToken. The place is recorded "
      + "once for every site, so selecting it again returns the same placeId. Use it as placeId in a place review, "
      + "or as place in an article or album. The result reports optional questions and saved answers. "
      + "Supply --answers <file> with a JSON object keyed by question, or --interactive to answer at a terminal.",
  },
  {
    name: VERB_PLACES_STRUCTURED_DATA_GET,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "structured-data", "get"],
    positionals: "patchArguments",
    summary: "Read the site-specific patch for a place.",
    note: "Supply the canonical lowercase UUID.",
  },
  {
    name: VERB_PLACES_STRUCTURED_DATA_SET,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "structured-data", "set"],
    positionals: "patchArguments",
    summary: "Replace the site-specific patch for a place.",
    patchRevision: true,
    dryRun: true,
    note: "Supply the canonical lowercase UUID and a JSON patch file. Use --dry-run to validate on the server without saving.",
  },
  {
    name: VERB_PLACES_STRUCTURED_DATA_CLEAR,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "structured-data", "clear"],
    positionals: "patchArguments",
    summary: "Clear the site-specific patch for a place.",
    patchRevision: true,
    dryRun: true,
    note: "Supply the canonical lowercase UUID.",
  },
  {
    name: VERB_PAGES_STRUCTURED_DATA_GET,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["pages", "structured-data", "get"],
    positionals: "patchArguments",
    summary: "Read the patch for a persisted generated or integration-managed page.",
    note: "Supply the canonical lowercase UUID.",
  },
  {
    name: VERB_PAGES_STRUCTURED_DATA_SET,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["pages", "structured-data", "set"],
    positionals: "patchArguments",
    summary: "Replace the patch for a persisted generated or integration-managed page.",
    patchRevision: true,
    dryRun: true,
    note: "Supply the canonical lowercase UUID and a JSON patch file. Use --dry-run to validate on the server without saving.",
  },
  {
    name: VERB_PAGES_STRUCTURED_DATA_CLEAR,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["pages", "structured-data", "clear"],
    positionals: "patchArguments",
    summary: "Clear the patch for a persisted generated or integration-managed page.",
    patchRevision: true,
    dryRun: true,
    note: "Supply the canonical lowercase UUID.",
  },
  {
    name: VERB_PLACES_CATEGORY_SET,
    surface: SURFACE_STANDARD,
    // Changes what the site's place reviews publish, so it needs page editing.
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "category", "set"],
    positionals: "placeCategory",
    summary: "Set this site's category for a place, from the closed category list.",
    note: "Takes the placeId from 'places select' (or a page's front matter), then one category from "
      + "'places category list', which prints the closed list; a name outside it is refused, and capitalization is "
      + "ignored. Use it when Google's own category for a place is not the one this site wants, such as a park filed "
      + "under Other. The category is this site's alone and applies to every review of that place here: the place "
      + "itself and other sites do not change. Place-review bylines use it from the "
      + "next deployment, which a changed category alone is enough to start. Undo it with 'places category clear'.",
  },
  {
    name: VERB_PLACES_CATEGORY_CLEAR,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "category", "clear"],
    positionals: "placeId",
    summary: "Remove this site's category for a place, so the place's own category applies again.",
    note: "Takes the placeId. Clearing a place this site never set succeeds and changes nothing. Pages use the "
      + "place's own category from the next deployment.",
  },
  {
    name: VERB_PLACES_CATEGORY_LIST,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["places", "category", "list"],
    summary: "List the place categories 'places category set' accepts.",
    note: "The list is closed: a category outside it is refused.",
  },
  {
    name: VERB_PLAN,
    surface: SURFACE_STANDARD,
    // Pages, media and navigation reads are Content; the presentation read and
    // the footer draft are Design. The same set apply writes with.
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN],
    tokens: ["plan"],
    summary: "Check the whole workspace against the live site and order what is left to send. Writes nothing.",
    note: "Runs every check the pushes run — each page against the site's pages, revisions, videos and forms; media that "
      + "pages reference and media upload has not sent; the theme, appearance, surface contexts and logo variants against the site's "
      + "presentation revision; the footer against its draft; navigation against the live page list and the revision pull recorded (an unchanged tree under a stale revision is listed ready with settlesLostPush, so apply settles a push whose answer was lost) — and lists "
      + "every problem with its area, file, code and field. It then orders the steps that remain: media upload, "
      + "pages push, footer push (theme push refuses unsaved footer content), theme push, nav push, each marked "
      + "ready, blocked, or nothing to do with the reason for its place. The result's planHash covers what each "
      + "step would send and the live state it would meet; pass it to 'apply'. Redirects and forms are not "
      + "covered: push them on their own. Approval and deployment stay separate. A legalMap warning names undeployed "
      + "purposes that block CLI staging of site preferences. It does not block apply.",
  },
  {
    name: VERB_APPLY,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN],
    tokens: ["apply"],
    planHash: true,
    summary: "Run the steps a plan listed, in order, through the ordinary push verbs.",
    note: "Plans again first and refuses with apply.plan_stale when the workspace or the site moved since the plan "
      + "you read, and with the plan's problems when it has any; nothing is written either way. While the steps "
      + "run, any workspace file read differently from the plan, or not read by the plan at all, stops the step "
      + "before it writes (apply.plan_stale, naming the file); so does a page revision or the site's navigation "
      + "that moved, and the theme and footer saves are refused by the site when it moved. Steps are not "
      + "atomic together: when one fails, the error's completedWrites lists the steps that completed, the one that "
      + "failed, and those that did not run. Run 'plan' again — finished steps read as nothing to do, and a step "
      + "whose answer was lost is reconciled by its own verb, never repeated blindly. Pages land as drafts; "
      + "'approve' and 'deploy' remain separate.",
  },
  {
    name: VERB_NAV_PUSH,
    surface: SURFACE_STANDARD,
    // Content is for the read, not the write: every PAGE nav item is checked
    // against the live page list before the tree is replaced, and that list is
    // gated on site.pages.edit_any (TR00691).
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN],
    tokens: ["nav", "push"],
    dryRun: true,
    summary: "Replace the whole navigation tree from the local workspace.",
    note: "Fenced by the navigation revision that 'pull' recorded in the manifest: a tree edited in the app since is "
      + "refused with nav.concurrent_modification and nothing is written; keep a copy of nav.json, run 'pull', "
      + "re-apply the edits and push again. A manifest with no navigation revision is refused with nav.pull_required. "
      + "The result's navigation.revision is the revision this push saved, and nav.json and the manifest are updated "
      + "to match, so the next push is fenced against it. A push whose answer was lost after it committed is settled by running it again: the site already holds the file's tree, so nothing is sent and the result says navigation.alreadyApplied. A page deleted in the app also drops its navigation items "
      + "and so moves the revision: pull before the next push. Every PAGE target is checked against the site's page "
      + "list. The result shows IDs and titles in navigation.added and navigation.removed. --dry-run validates the proposal "
      + "on the server and reports whether it would change the tree. It leaves the site, nav.json and the manifest untouched.",
  },
  {
    name: VERB_REDIRECTS_CHECK,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_DEPLOYMENTS],
    tokens: ["redirects", "check"],
    summary: "Check the acknowledged staging release’s redirects at the edge.",
    handoffOptions: true,
    note: "Reports each entry's path, HTTP status and Location in redirects.items, and redirects.verified, without "
      + "following redirects. A redirect is live only with the release that carries it, so this reads the staged release. "
      + "The check authenticates with its own handoff and never reports it. The result carries no review URL unless "
      + "you pass --handoff, which adds a fresh single-use one in stagingPreview.url (keep it private); "
      + "'staging review' mints one at any time. Every run mints its own handoff, which ends an earlier review "
      + "link minted with the same key (see 'help preview').",
  },
  {
    name: VERB_REDIRECTS_PULL,
    surface: SURFACE_STANDARD,
    // A redirect is a content path, and both halves of the map — read and
    // replace — are gated on site.pages.edit_any, which only Content carries.
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["redirects", "pull"],
    summary: "Snapshot the site's whole redirect map into redirects.json.",
    note: "Also part of 'pull'. Run it on its own to re-read the map after a page rename, or after a push was "
      + "refused as a conflict, without re-pulling every page. It records the map's revision in the pull "
      + "manifest; 'redirects push' sends that revision so a stale replace is refused rather than deleting an "
      + "entry a rename recorded. See 'taproot-site help redirects'.",
  },
  {
    name: VERB_REDIRECTS_PUSH,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["redirects", "push"],
    summary: "Validate redirects.json and replace the whole redirect map.",
    note: "Run 'redirects pull' first. The whole file is validated locally by entry index — path normalization, "
      + "targets, statuses, duplicates, chains, and loops — before anything is sent, and the site refuses a "
      + "source a live page occupies or a file the site generates. An entry is a file inside the next release, so it "
      + "goes live with that deploy: staging first, production when promoted. "
      + "See 'taproot-site help redirects'.",
  },
  {
    name: VERB_FORMS_PULL,
    surface: SURFACE_STANDARD,
    // Forms are authored with the pages that place them, so they ride the
    // content capability; the site's forms permissions decide what it may do.
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["forms", "pull"],
    summary: "Write each live form to forms/<key>.json and record the versions read.",
    note: "Needs a pulled workspace ('pull' first). It replaces a form's file with the site's copy and records the "
      + "version, which 'forms push' uses to refuse a change made on the site since. An archived form is listed "
      + "and not written. Submissions are never pulled: they are visitors' personal data and stay on the site. "
      + "See 'taproot-site help forms'.",
  },
  {
    name: VERB_FORMS_PUSH,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["forms", "push"],
    positionals: "formKeys",
    summary: "Validate forms/<key>.json and create or update each form on the site.",
    note: "Every file is validated and compared with the site before anything is written. A form whose site "
      + "version moved since the last pull is refused (forms.concurrent_modification), and a form the site has "
      + "that this workspace never pulled is refused (forms.pull_required). Editing a definition appends a version; "
      + "a page keeps the version it was published with until the next deploy. An after_submit page_path is looked "
      + "up on the site, and a path that names no page is refused (forms.page_not_found), as is a generated, 404, legal or integration page (forms.page_not_allowed). Name form keys to narrow "
      + "the push. See 'taproot-site help forms'.",
  },
  {
    name: VERB_FORMS_VALIDATE,
    tokens: ["forms", "validate"],
    offline: true,
    // Offline, but it reads taproot-site.json to find the workspace.
    readsLocalState: true,
    positionals: "formKeys",
    summary: "Validate the workspace's form files offline, against the shared field schema.",
    note: "Reads forms/<key>.json and checks the file contract and every field definition with the same validator "
      + "'forms push' and the published form use. Name form keys to narrow it; with none, every file under forms/ "
      + "is checked. It cannot prove that the site accepts the key, that an after_submit page_path names a page, or "
      + "that the caller may write forms. "
      + "See 'taproot-site help forms'.",
  },
  {
    name: VERB_MARKETING_PULL,
    surface: SURFACE_STANDARD,
    // Campaigns and placements ride the content capability, which carries the analytics-view permission that
    // reads them and the publish permission that changes them (TR01301).
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["marketing", "pull"],
    summary: "Write the site's live campaigns and placements to marketing/ and record what was read.",
    note: "Needs a pulled workspace ('pull' first). It replaces marketing/campaigns.json and marketing/placements.json "
      + "with the site's records, each with its read-only state and the day its key was first counted from, and records "
      + "a baseline that 'marketing push' fences against. Archived records are listed and not written. "
      + "See 'taproot-site help marketing'.",
  },
  {
    name: VERB_MARKETING_PUSH,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["marketing", "push"],
    archiveOption: true,
    summary: "Create, update and restore the campaigns and placements the marketing files name.",
    note: "Every file is validated and compared with the site before anything is written. A key is public URL text "
      + "and never changes, so a new key is a new record; a record the file leaves out is archived only with "
      + "--archive, and only if this workspace pulled it. A file that names an archived key restores it. Creating or "
      + "restoring a key queues the silent release that starts counting it; run 'marketing pull' later to see it live. "
      + "A quota or key refusal is reported as Taproot returns it. See 'taproot-site help marketing'.",
  },
  {
    name: VERB_LINK_BUILD,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["link", "build"],
    linkOptions: true,
    summary: "Print one tracked address for a page, a source, and an optional campaign and placement.",
    note: "Saves nothing. The medium is set by the source ('reader' is not offered: a published page's own share "
      + "action sets it). The host is the signed-in site's public address; pass --domain when only a site credential "
      + "is available. A campaign or placement is checked against marketing/*.json when the workspace has the file, "
      + "and otherwise against the live site; one that is not live yet is allowed with a note that page views count "
      + "under the source only until it is. See 'taproot-site help link'.",
  },
  {
    name: VERB_ANALYTICS_SUMMARY,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["analytics", "summary"],
    analyticsOptions: true,
    json: true,
    summary: "Read page views, top pages, sources, countries and devices for a period.",
    note: "Read-only, and needs no pulled workspace. Days are completed UTC days. A figure that is estimated, unavailable or "
      + "covers part of the period says so. Devices, daily visitors and the comparison with the period before need advanced "
      + "analytics. See 'taproot-site help analytics'.",
  },
  {
    name: VERB_THEME_PUSH,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_DESIGN],
    tokens: ["theme", "push"],
    dryRun: true,
    summary: "Validate and push the workspace's complete theme and appearance settings in one atomic save.",
    note: "Run pull first. Theme JSON stays decoded in the workspace; this command validates the complete light/dark"
      + " pair and encodes it only at the API boundary. Image settings reference site-owned image IDs from media upload. "
      + "On Standard sites, edit settings/reusable-blocks.json to change the reusable call to action, form and section definitions. "
      + "An absent file preserves them. A blocks array with no entries requests to clear the list, subject to removal checks. "
      + "The dry run lists removals. Run validate after a complete pull to find workspace placements. The real write also checks "
      + "saved pages and retained releases and can refuse a definition that remains in use. "
      + "The complete change set — both themes, the appearance scalars, and the header/footer contexts and logo variants — is saved in "
      + "one transaction fenced by the presentation revision pull recorded: a concurrent change to any of those "
      + "fields refuses the whole push (theme.concurrent_modification) and nothing is written. A save whose response "
      + "was lost is replayed safely; the site answers applied=false when it already holds the change set. "
      + "--dry-run reads the site, reports the JSON paths at which each settings file differs from it and whether "
      + "the recorded baseline is still current, and writes nothing. "
      + "Validation includes Espalier's fit report over the root and every context in both schemes; each lint prints "
      + "as a warning naming 'fit lint <id>' and does not stop the push, so read them in a --dry-run first. "
      + "pull writes each scheme's complete effective theme — the stored theme resolved over the same defaults every "
      + "consumer renders — so a fresh workspace validates as pulled. semanticMappings holds only authored pins, listed "
      + "in explicitMappingTokens at the root (a context's pins need no marker); every other token compiles from roles "
      + "at render time, so never copy default mappings into a theme: a pinned token shadows its role. Contrast and "
      + "status-color warnings name the nearest passing value the CLI found and checked.",
  },
  {
    name: VERB_THEME_RESOLVE,
    surface: SURFACE_DOCS_PRESENTATION,
    // Only --site reads the site, and that is the one read of the presentation theme push also makes.
    capabilities: [CAPABILITY_DESIGN],
    tokens: ["theme", "resolve"],
    json: true,
    resolveOptions: true,
    summary: "Show resolved theme colors and component properties by scheme and context.",
    note: "Reads the pulled workspace's settings/taproot-styles.json offline (run pull first; no credential, no network) "
      + "and compiles it through Espalier's own pipeline, the one theme push lints and the published page renders "
      + "through, so a value here cannot differ from the render. For an enabled footer, the report includes its "
      + "resting link and heading inks against the painted layer2 surface. For the root page and every declared context in "
      + "each scheme it lists every semantic color token as oklch and hex (hex is the sRGB the engine gamut-maps the "
      + "color to), whether it is compiled from the roles or pinned in semanticMappings (origin compiled, pinned, "
      + "or inherited_pin for a root pin a context carries), and the ramp stop or anchor it came from. Each token "
      + "names its static role plan and explains any contrast adjustment, including a passing lightness stop when "
      + "one exists. The paint catalog shows where pinned and adjusted colors are used. It also "
      + "measures the semantic ink-on-surface pairings (text on background, links, headings, the action "
      + "label, and so on): the WCAG ratio against the AA minimum (4.5:1 for text, 3:1 for large text and UI) and "
      + "the APCA Lc against Espalier's target. A pair under AA is listed in flags with the stable code "
      + "theme.contrast_text_below_aa and the field to edit (for example "
      + "darkTheme.contexts.inverted); flags never refuse, so the exit code stays 0. An invalid or incomplete theme "
      + "is refused with the code theme push and validate use, the first fault in error.code and error.field. Without --json the output "
      + "is a readable table. JSON lists tokens, pairs and componentProperties in schemes[].surfaces[], plus contrast "
      + "and flags. Each component row records its authored and resolved values, whether a context overrides the "
      + "root, and the APCA measurements and adjustment for a paired color. WCAG ratios cover the semantic and site-chrome pairs. "
      + "contrast.belowApca counts the pairs below their own effective target, not the default one. A pair's targetFrom "
      + "(theme or context) says a theme or context lowered that target; no targetFrom means Espalier's default. "
      + "--scheme and --context narrow the output only; the whole pair is always validated. A result too large for "
      + "the output bound lists omittedSurfaces. Retry an omitted named context with --scheme and --context, "
      + "or an omitted root with --scheme. The root retry keeps its scheme's named contexts and chrome. "
      + "omittedSurfaces.retryRootSchemes names roots that fit on retry, even if the omission list is truncated. "
      + "Full context names are under lightTheme.contexts and darkTheme.contexts in settings/taproot-styles.json. "
      + "When using --site, run taproot-site pull in a separate workspace for the same site to preserve local edits. "
      + "The reason surface_too_large means the surface exceeds the output bound under its narrowest selection. "
      + "The command reports theme.resolve_surface_too_large when a single selected surface cannot fit "
      + "or every selected surface is individually oversized. "
      + "If the paint catalog does not fit, omittedTokens lists the missing paint entries. See taproot-site help tokens for the full catalog. "
      + "--out <file.json> also writes the complete report, with nothing omitted, to that file: every scheme and context, every "
      + "token paint, every flag and skipped link, each status warning's record with the pages that use its context, and the "
      + "context usage, none of it shortened for the output bound. The result is then the same bounded report plus outFile "
      + "(the path written and its size in bytes), and a selection too large to print becomes a compact summary that "
      + "names the file instead of theme.resolve_surface_too_large. The path must end in .json, sit in a real directory "
      + "(no symbolic link above the file) and not be a file this workspace tracks (pages, settings, forms, nav.json, "
      + "redirects.json, the manifests or the config); any other path is refused with cli.out_path_invalid and nothing "
      + "is written. --scheme and --context still narrow what the file holds. "
      + "--site reads the site's stored theme "
      + "instead of the workspace (the effective theme pull would write), which compares a workspace edit with what is "
      + "live: run it with and without --site. A pair under AA is a finding to read, not a failure: a brand color "
      + "may be a deliberate choice. See 'taproot-site help theme'.",
  },
  {
    name: VERB_FOOTER_PUSH,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_DESIGN],
    tokens: ["footer", "push"],
    dryRun: true,
    summary: "Validate and replace the workspace's complete footer document.",
    note: "Run pull first. The command validates the whole closed footer locally, uses the pulled draft hash,"
      + " and refuses a concurrent remote edit with re-pull guidance. --dry-run reads the current draft and reports"
      + " changed JSON paths, staleness and fit findings without writing to the site or workspace.",
  },
  {
    name: VERB_MEDIA_UPLOAD,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_CONTENT],
    // On a managed Docs site Content is not on offer, and narrowing the
    // request above by intersection would leave nothing — which the exchange
    // reads as "the whole surface envelope", Deployments included. Design
    // carries site.media.manage too, so that is what this verb asks for there
    // (TR00790).
    surfaceCapabilities: { [SURFACE_DOCS_PRESENTATION]: [CAPABILITY_DESIGN] },
    tokens: ["media", "upload"],
    summary: "Upload images and videos; images are waited on until processed, and a video is ready when it confirms.",
    positionals: "paths",
    note: "Positional arguments name the files or directories to upload;"
      + " with none, the workspace's media/ directory is walked.",
  },
  {
    name: VERB_MEDIA_IMAGES_LIST,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_CONTENT],
    surfaceCapabilities: { [SURFACE_DOCS_PRESENTATION]: [CAPABILITY_DESIGN] },
    tokens: ["media", "images", "list"],
    summary: "Read one page of the site's image library, with optional description search or a missing-description filter.",
    imageListOptions: true,
    json: true,
    note: "Returns images.items and images.nextPageToken. Repeat the same filter with that cursor for the next page. "
      + "Search uses a case-insensitive literal substring of the default description and includes the entire site library before pagination. "
      + "If the separate output byte limit is exceeded "
      + "(media.image_page_too_large), keep the same cursor and filter and retry with a smaller --page-size. "
      + "Description revisions are decimal strings. Preview URLs are for inspection, may expire, and are omitted from GITHUB_OUTPUT.",
  },
  {
    name: VERB_MEDIA_IMAGES_GET,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_CONTENT],
    surfaceCapabilities: { [SURFACE_DOCS_PRESENTATION]: [CAPABILITY_DESIGN] },
    tokens: ["media", "images", "get"],
    summary: "Read one site-owned library image's default description and revision.",
    positionals: "imageId",
    json: true,
    note: "The image must belong to the selected site's ordinary library; profile, account and installation media are excluded. "
      + "Use the returned descriptionRevision unchanged when saving. No workspace file is written.",
  },
  {
    name: VERB_MEDIA_IMAGES_DESCRIBE,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_CONTENT],
    surfaceCapabilities: { [SURFACE_DOCS_PRESENTATION]: [CAPABILITY_DESIGN] },
    tokens: ["media", "images", "describe"],
    summary: "Save or clear an image-owned default, fenced by its revision.",
    positionals: "imageId",
    imageDescriptionOptions: true,
    json: true,
    note: "Supply exactly one of --description and --clear, plus --expected-revision from list/get, or --if-missing alone to write at the revision the CLI reads. "
      + "Text is outer-trimmed and limited by the server to 1000 Unicode scalar values; blank text clears to null. "
      + "--if-missing is checked atomically on the server and cannot clear. A conflict never retries or overwrites another edit. "
      + "This changes the reusable image default, never a page-body override. Existing published output changes only after deployment.",
  },
  {
    name: VERB_APPROVE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["approve"],
    summary: "Approve drafts so they can be selected for staging.",
    positionals: "pagePaths",
    note: "Positional arguments narrow the selection to those page paths;"
      + " with none, approve the drafts tracked by the workspace manifest."
      + ` After a path-scoped approve, ${DEPLOY_SELECTION_CHECK}.`
      + " For a moved page, staging previews its automatic redirect. Production promotion makes it live and records history."
      + " The homepage is recorded with an empty path, so address it as '/'."
      + " A named page with no pending draft (already approved, or published with no new draft) is listed in"
      + " skipped { total, items: [{ pageId, path, status, reason }] } and the rest are approved; a path that names"
      + " no page this workspace tracks refuses the whole call.",
  },
  {
    name: VERB_SOCIAL_STATUS,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "status"],
    summary: "List the site's connections to social networks.",
    note: "configured says whether Taproot posts to the network now. state is disconnected, connected or reconnect_required. "
      + "linkSupport says what the network shows of a link card. "
      + "A manager connects a profile in the app, in Settings, Connections.",
  },
  {
    name: VERB_SOCIAL_SUBMIT,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "submit"],
    summary: "Submit one social post, with an image or a link card if you like, for a manager to approve in the app.",
    dryRun: true,
    note: "Nothing is posted until a manager approves it. --dry-run makes every check except the image's and stores nothing. "
      + "The result has the post with its id, version, sendAt (the scheduled time in UTC), timeZone, link and warnings. "
      + "'social update' changes the post later. 'taproot-site help social' explains times, images, states and every refusal.",
  },
  {
    name: VERB_SOCIAL_UPDATE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "update"],
    summary: "Change a social post that waits for approval, or is approved, rejected or expired.",
    positionals: "postId",
    dryRun: true,
    note: "Only what you name changes. The post keeps its id, and a manager must approve the new version. A change that changes "
      + "nothing keeps the approval. The result has post, previous, changed, removesApproval and warnings. --dry-run makes every "
      + "check except the image's, and stores and uploads nothing.",
  },
  {
    name: VERB_SOCIAL_LIST,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "list"],
    summary: "List the site's social posts, latest send time first, one page at a time.",
    note: "posts.nextPageToken is there when there are more. 'social show <id>' also gives each image's address and alt text.",
  },
  {
    name: VERB_SOCIAL_SHOW,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "show"],
    summary: "Show one social post in full.",
    positionals: "postId",
  },
  {
    name: VERB_SOCIAL_CANCEL,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_SOCIAL],
    tokens: ["social", "cancel"],
    summary: "Cancel a social post that waits for approval or is approved.",
    positionals: "postId",
  },
  {
    name: VERB_TASKS_LIST,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "list"],
    summary: "List the site's tasks for AI tools, first due first, one page at a time.",
    note: "tasks.nextPageToken is there when there are more. Do not work from this list: start a task and follow what "
      + "'tasks start' prints. 'taproot-site help tasks' explains the whole loop.",
  },
  {
    name: VERB_TASKS_SHOW,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "show"],
    summary: "Show one task.",
    positionals: "taskId",
  },
  {
    name: VERB_TASKS_ADD,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "add"],
    summary: "Add a task for an AI tool to do at a time, once or again and again.",
  },
  {
    name: VERB_TASKS_UPDATE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "update"],
    summary: "Change a task. What you do not name stays as it is.",
    positionals: "taskId",
    note: "Refused while a tool works on the task, once it is completed, and when it changed after this command read it.",
  },
  {
    name: VERB_TASKS_START,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "start"],
    summary: "Take a due task, so that no other tool does it, and print its startToken once.",
    positionals: "taskId",
    note: "Follow the instructions this prints. Keep startToken until 'tasks complete' or 'tasks postpone' succeeds. "
      + "'taproot-site help tasks' explains the whole loop.",
  },
  {
    name: VERB_TASKS_COMPLETE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "complete"],
    summary: "Complete a task. --failed ends a one-time task for good. Use tasks postpone when the work can wait.",
    positionals: "taskId",
  },
  {
    name: VERB_TASKS_POSTPONE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "postpone"],
    summary: "Put a started task back, so that it is due again later: in 15 minutes, or at the time you choose.",
    positionals: "taskId",
    note: "Choose the time when the work should be possible. After 5 runs in a row that did not finish, Taproot pauses the task: "
      + "when the answer has pausedByTaproot true, tell the owner, with 'taproot-site notify' when nobody is at the computer. runSkipped is true when a repeating task waits for its next normal time.",
  },
  {
    name: VERB_TASKS_PAUSE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "pause"],
    summary: "Pause a task, so that no tool can start it.",
    positionals: "taskId",
  },
  {
    name: VERB_TASKS_RESUME,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "resume"],
    summary: "Resume a paused task.",
    positionals: "taskId",
  },
  {
    name: VERB_TASKS_DELETE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["tasks", "delete"],
    summary: "Delete a task.",
    positionals: "taskId",
  },
  {
    name: VERB_NOTIFY,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_TASKS],
    tokens: ["notify"],
    summary: "Send the site owner a short message: a notification in the app, and an email when one can be sent.",
    note: "The result has remainingToday, the messages the site can still send today. Do not send again after a lost answer. "
      + "'taproot-site help notify' explains the limits and every refusal.",
  },
  {
    name: VERB_SCHEDULE_LIST,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["schedule", "list"],
    summary: "List scheduled pages with the site's time zone and default publish time.",
    note: "Each schedule reports its state (scheduled, publishing or held), localTime and timeZone, publishAtUtc, "
      + "who scheduled it, and for a held page holdReason, holdMessage and nextStep. 'taproot-site help schedule' "
      + "lists every code.",
  },
  {
    name: VERB_SCHEDULE_SET,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS],
    tokens: ["schedule", "set"],
    summary: "Schedule, or reschedule, the approved version of pages to publish at a time on the site's clock.",
    positionals: "schedulePages",
    dryRun: true,
    note: "Name pages by path ('/' is home) or page id. This schedules the approved version; to schedule a draft, "
      + "run 'taproot-site approve <page> --publish-at <date[Ttime]>'. A scheduled page is left out of every other "
      + "release. Each page gets its own result in pages.items with its versionToken and warnings; a refused page "
      + "does not stop the rest and the exit code is 1. Run it first with --dry-run, look at the page with 'preview "
      + "page <page> --approved', then pass that versionToken as --expected-version. 'taproot-site help schedule' "
      + "explains times, codes and next steps.",
  },
  {
    name: VERB_SCHEDULE_CANCEL,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS],
    tokens: ["schedule", "cancel"],
    summary: "Cancel the schedule of pages.",
    positionals: "schedulePages",
    dryRun: true,
    note: "A canceled page stays approved, so the next 'deploy --staging' offers it again. A page that is being "
      + "published cannot be canceled. A refused page does not stop the rest and the exit code is 1.",
  },
  {
    name: VERB_SCHEDULE_DEFAULTS,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_DESIGN],
    tokens: ["schedule", "defaults"],
    summary: "Read or set the site's time zone and default publish time.",
    dryRun: true,
    note: "With no options it reads them ('schedule list' reports them too). A new time zone moves every waiting "
      + "schedule to the same local time in that zone and holds the ones whose time has then passed; published pages "
      + "show the new zone after the next release. A --dry-run says only how many schedules are waiting.",
  },
  {
    name: VERB_DEPLOY,
    surface: SURFACE_DOCS_PRESENTATION,
    // Deployments is the only capability this verb *writes* with; the other two
    // are for reads and re-reads the server makes on its behalf (TR00691).
    // Staging view reads the acknowledged release’s frozen redirect map.
    // Content lets the pipeline re-authorize the stored candidate’s pages.
    // Design: --production promotes a completed staging deployment, and the
    // pipeline re-authorizes that deployment's *stored* candidate — every
    // selected settings group and its navigation — against site.theme.manage,
    // which only Design carries. Every candidate this CLI stages from a pulled
    // workspace carries settings, navigation, or both, so a promotion without
    // Design is refused.
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
    tokens: ["deploy"],
    summary: "Deploy a candidate, reset staging, or promote a reviewed stage.",
    target: true,
    handoffOptions: true,
    note: "For staging availability, check stagingHosting in status. If the address is missing on a local stack, "
      + "check its user-content domain configuration. deploy --staging does not report a review URL, because the URL is a live single-use credential and this "
      + "JSON is often saved to logs. Run 'staging review' to mint one, or pass --handoff to get a fresh "
      + "single-use one in stagingPreview.url (on a managed Docs site too, where it stages settings only): open it "
      + "once, then switch the site's theme toggle to review both schemes before deploy --production. Without "
      + "--handoff, stagingPreview.reason is staging.handoff_not_requested and stagingPreview.recovery names the "
      + "command. On a local stack, the status.local_certificate_host warning means the development certificate is "
      + `missing the staging host. ${LOCAL_CERTIFICATE_RECOVERY} `
      + "If a requested handoff could not be minted, stagingPreview.reason names why and "
      + "stagingPreview.recovery the next step; 'staging review' mints another. On a Standard site the result also "
      + "carries the automatic redirect check: routeCheck and redirects (see 'help redirects'). A Standard site can "
      + "stage privately before its custom domain is verified. If you staged before verification, review the preview "
      + "and address any redirect follow-ups, then connect and verify the custom domain and run deploy --staging again "
      + "before publishing. The edge can keep "
      + `serving the previous release for up to ${LIMITS.stagingPropagationCeilingSeconds} seconds after a deployment completes, so a Standard site's `
      + "deploy --staging waits until staging serves the new release and reports stagingServed: state served, "
      + "propagating (still the previous release at the bound) or unverified (the change cannot be attributed to this deployment, or the last read did not name the previous release), "
      + "with the time to wait or the seconds waited. A Standard site's deploy --staging also reads the Site Health report "
      + "the staged release stored and returns it as siteHealth, the object 'health --staging' returns: each warning, the ones "
      + "new since production marked newSinceProduction, with a fix."
      + " An image finding is new when it adds an affected page. imageIdentityComplete is false when a group cannot be compared."
      + " A warning never fails the deploy, and a report that cannot be "
      + "read is siteHealth with available false; fix every new warning and stage again before handing the release to the owner. "
      + "The four page counts differ. deployment.pageCount is the authored pages the release publishes, the number "
      + "counted against the published-pages allowance; on a Standard site it leaves out the home page, the 404 page "
      + "and generated pages. deployment.pagesGenerated is the pages this deployment "
      + "rendered, and is null when the server reports none (a production promotion of a staged output, a failed "
      + "deployment, or an older record); null is not 0. selection.stagedPageCount is the pages selected for this "
      + "deploy. readiness.pageEstimate.plannedPageCount is the pages staging would generate, the number charged "
      + "against the pages-generated allowance. deploy.page_not_stageable carries Taproot's reason a page in the release "
      + "cannot be staged, naming its title, path and ID, such as a folder index no page in the release is listed on "
      + "(see 'help page generated'). deploy.stage_again means a new staging deployment is needed. "
      + "deploy.stage_updating means Taproot is updating the staged release. Run 'status', review the current acknowledged "
      + `stage after the update finishes, then pass its ID with ${STAGING_DEPLOYMENT_ID_OPTION} to promote that exact stage. `
      + "deploy --reset-staging restores the current production release on Standard staging. It does not send a local "
      + "selection and keeps your drafts and saved promotion selection. The reset cannot be promoted. "
      + "If the releases already match, resetStatus is unchanged. Stage a later candidate normally. "
      + STAGING_REVIEW_SESSION_NOTE,
  },
  {
    name: VERB_PREVIEW_PAGE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["preview", "page"],
    reviewScheme: true,
    summary: "Render up to five pages under the draft theme and mint a short-lived staging handoff for each.",
    positionals: "pageSelectors",
    graphPreview: true,
    json: true,
    note: "Select each page by page path (as recorded by pull) or canonical lowercase UUID. "
      + "The homepage is recorded with an empty path, so address it as '/'. This is the design loop for a Standard site with a ready staging "
      + "address: theme push saves the draft theme without deploying, preview page renders the pages with it, and you "
      + "deploy only for the final staging check. A page previews its draft if it has one, otherwise its approved "
      + "revision, otherwise its published one, always under the site's draft settings and theme; the result's "
      + "revision field says which (draft, approved or published), and a page with none of the three answers "
      + "preview.no_draft. Pass up to five pages and every one gets a snapshot (preview.too_many_pages past five; "
      + "naming one page twice, by path and by id or twice by either, is refused before anything is created). One "
      + "page returns the flat result; several return previews[]. The handoffs are minted last, together, after "
      + "every render is ready. The handoff URL in the result is single-use and expires two minutes after it is "
      + "minted (each previews[] entry carries its own): opening it consumes it, and a reused, shared, or "
      + "bookmarked preview URL answers Not found. The snapshot itself "
      + "lasts one hour. Previewing a page again adds a new snapshot and leaves the earlier one working; the "
      + "stored cap evicts only when it is reached: the oldest snapshot of the same page first, then the oldest the "
      + "same authority holds on the site (evictedPreviews lists them). "
      + "Run preview revoke on an earlier snapshot to stop its links. Several previews of one host can stay open in "
      + "one browser profile, because each snapshot has its own cookie. A handoff works once, so to get another link run preview page "
      + "again for a new snapshot. The stagingHost field names the host the handoff opens on; use it rather than "
      + "guessing the host from the site's name. A snapshot captured before approval stays revocable afterwards: "
      + "preview revoke addresses the snapshot itself. Use --structured-data to return the rendered JSON-LD graph "
      + "for one editable persisted page using its owned production origin. This mode needs no staging deployment "
      + "and issues no handoff. "
      + "--json is accepted"
      + " explicitly for agent invocations, though every operational success and failure is already JSON.",
  },
  {
    name: VERB_PREVIEW_REVOKE,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["preview", "revoke"],
    summary: "Revoke an active authoring preview and schedule its artifacts for cleanup.",
    positionals: "previewIds",
    json: true,
    note: "Supply the canonical lowercase page UUID followed by the snapshot UUID returned by preview page.",
  },
  {
    name: VERB_DELIVERY_CHECK,
    surface: SURFACE_DOCS_PRESENTATION,
    // Deployments reads the deployment log and mints the staging handoff the
    // check consumes; the public target itself needs no credential.
    capabilities: [CAPABILITY_DEPLOYMENTS],
    tokens: ["delivery", "check"],
    summary: "Verify what a visitor receives after a deployment completed: routes, assets, runtime, browser.",
    target: true,
    deliveryOptions: true,
    note: "A completed deployment job is not a verified delivery. This read-only check reads the target the way a "
      + "visitor does and reports each dimension separately: the latest completed deployment for the target, HTTP "
      + "delivery of the authored routes (the pages the workspace manifest links, bounded), the favicon, images, module "
      + "preloads and site bundle they reference, internal link targets, accidental local-only references, and the "
      + "pinned runtime (its version, entry module and capability modules), plus a browser "
      + "dimension that runs only when Playwright is installed and is reported as unchecked otherwise. --staging "
      + "resolves the acknowledged staging host and authorizes one preview session for the run (--url is refused "
      + "there); --production needs --url https://<published-domain>/ because a site-authoring key cannot read "
      + "hosting configuration. Only assets on the site's own origin and the runtime the page declares are "
      + "fetched. --wait "
      + "<seconds> (at most 120) observes everything once more after that pause for edge propagation. --no-browser skips "
      + "the browser dimension. Nothing is purged, republished or rolled back.",
  },
  {
    name: VERB_LEGAL_MAP,
    surface: SURFACE_STANDARD,
    tokens: ["legal", "map"],
    capabilities: [CAPABILITY_DESIGN],
    positionals: "legalMapArguments",
    dryRun: true,
    summary: "Read the draft legal links or assign one purpose to a creator legal page.",
    note: "Run login --legal-drafts and approve legal link assignments. Use legal map to read the draft, "
      + "legal map privacy /policy to assign a pulled legal page or legal map privacy clear to remove it. "
      + "Use --dry-run to preview the proposed map without saving. The server checks page eligibility on save. "
      + "undeployedPurposes lists differences from the published map, including removals. "
      + "Purposes are privacy, terms, cookies and disclosures. Use taproot-legal:privacy in a form, newsletter "
      + "or footer link. The label stays visible without a link until the target is available. "
      + LEGAL_MAP_DEPLOYMENT + " CLI staging that includes an undeployed change fails with legal.map_undeployed.",
  },
  {
    name: VERB_DEPLOYMENTS_SHOW,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
    tokens: ["deployments", "show"],
    positionals: "deploymentId",
    summary: "Show the visible pages, frozen revisions, removals, settings groups and navigation selected for one deployment.",
    note: "Use a staging or production ID from status. Inherited pages are excluded. A selected page's bodyRevision "
      + "matches baseline.revision in the workspace manifest when recorded. The revision field is the frozen content hash. "
      + "Settings and navigation require Design access. "
      + "contents.available is false for older releases without selection evidence. "
      + "Pass contents.nextPageToken unchanged with --page-token for the next page. "
      + "--page-size defaults to 25 and accepts 1–25. deploy --production includes the same first page when permitted.",
  },
  {
    name: VERB_STAGING_REVIEW,
    surface: SURFACE_DOCS_PRESENTATION,
    capabilities: [CAPABILITY_DEPLOYMENTS],
    tokens: ["staging", "review"],
    reviewScheme: true,
    summary: "Mint a fresh single-use review handoff for the site's first or later acknowledged staging release.",
    reviewPath: true,
    note: "Run deploy --staging first. staging.deployment_required means no staging release has been acknowledged yet. "
      + "The handoff URL is reported only in the final JSON as stagingPreview.url; keep it private. --path <page> opens the review on that page instead of the "
      + "home page: a page path as 'pull' records it ('about', '/posts/one'), optionally with a query. Open it once, then use the site's theme toggle to review both "
      + "schemes. deploy --staging and redirects check report no review URL unless you pass --handoff, so this is "
      + "the usual way to get one, on a managed Docs site too. Right after a deployment the edge can still serve the previous "
      + "release: stagingPreview.propagation then says to open the link promptly and reload after expectedBy, or, while a newer "
      + "release awaits acknowledgement, that no time is known (state pending). "
      + STAGING_REVIEW_SESSION_NOTE,
  },
  {
    name: VERB_LEGAL_FACTS,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["legal", "facts"],
    json: true,
    summary: "Read site privacy facts and the hash for a reviewed legal document.",
    note: "Shows what the effective site license includes, which production features apply, and which facts are unknown. "
      + "Run with --json for the facts, version, and hash. Review these alongside your own site's processing.",
  },
  {
    name: VERB_LEGAL_NEW,
    surface: SURFACE_STANDARD,
    capabilities: [CAPABILITY_CONTENT],
    tokens: ["legal", "new"],
    offline: true,
    readsLocalState: true,
    writesWorkspace: true,
    positionals: "legalType",
    legalStarterOption: true,
    summary: "Create an editable legal draft in a pulled workspace.",
    note: "Create a draft for privacy, terms, cookies or disclosures. --starter includes site facts and their hash. "
      + "Review and edit it, then use the site's legal draft grant to push. A person approves and publishes in the app.",
  },
  {
    name: VERB_STATUS,
    surface: SURFACE_DOCS_PRESENTATION,
    // Readiness and the deployment log are Deployments; the image list is
    // Content, as is the site-health read.
    capabilities: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS],
    tokens: ["status"],
    summary:
      "Report the platform authoring switch, CLI release, site license, deployments, readiness, image processing and site health.",
    note: "stagingHosting reports the private staging address and acknowledged release separately from candidate readiness. "
      + "stagingHosting.url uses <siteId>.ontaproot.io in production and <siteId>.ontaproot.test locally. Status needs "
      + "Deployments permission. A Content-only author can read the host from the stagingHost field in preview page. "
      + "If the address is missing on a local stack, check its user-content domain configuration. "
      + "On a local stack, warnings includes status.local_certificate_host when the development certificate is missing "
      + `the staging host. ${LOCAL_CERTIFICATE_RECOVERY} `
      + "The readiness field shows candidate changes and any staged release update. Compare stagingHosting.currentAcknowledgedStagingDeploymentId "
      + "with deployment.id from deploy --staging. stagingHosting.currentAcknowledgedStagingAt gives the acknowledgement "
      + "time when available, and stagingHosting.stagingPointerPending marks a release still awaiting acknowledgement. "
      + "Use the deploy result's stagingServed to verify edge delivery. Review the current acknowledged stage before using "
      + "stagingHosting.productionRetryCommand from the same workspace or with the same --config. "
      + "siteHealth summarizes the stored Site Health report of the last production release, with its findings (a rule id, severity, page, and the value found); stagedSiteHealth summarizes the staged release's report."
      + " Both read what a release stored when it was generated, so edits made since are outside them; run 'health --staging' or 'health --production' for each finding's file and fix."
      + " Content permission is required; a refused or failed production read fails status rather than reporting a clean site, and a failed staged read is reported as unavailable.",
  },
  {
    name: VERB_HEALTH,
    surface: SURFACE_DOCS_PRESENTATION,
    // The report and the image reads that build the fixes are Content (site.pages.edit_any, site.media.manage).
    capabilities: [CAPABILITY_CONTENT],
    // A managed Docs site holds no Content, and its narrowed set would be empty; it reads nothing here, so it
    // asks for the capability `status` already narrows to (TR01363).
    surfaceCapabilities: { [SURFACE_DOCS_PRESENTATION]: [CAPABILITY_DEPLOYMENTS] },
    tokens: ["health"],
    summary: "Read the stored Site Health report of the staged or production release, with a fix for each finding.",
    target: true,
    readTarget: true,
    json: true,
    note: "Site Health is built when a release is generated, so this reads what that release stored and never "
      + "recomputes it: drafts and approvals made after the release are outside it (unpublishedChangesAssessed is "
      + "false). A fix needs another deploy --staging (and approve, for a page edit) before the report changes. It "
      + "exits 0 whenever it reads the report, whatever the findings. The result has status, available, the "
      + "deployment, release and check identities, errorCount, warningCount and truncated, then findings and "
      + "imageFindings. Each finding names its file in the workspace and a fix; an image finding carries the exact "
      + "'media images describe' command with the image's description revision when the workspace's alt text "
      + "supplies a safe description, and otherwise needsDescription. With --staging each finding says "
      + "newSinceProduction when it can be compared."
      + " An image finding is new when it adds an affected page. imageIdentityComplete is false when a group cannot be compared."
      + " Without a production report, every finding is listed as not compared. Both lists are bounded by size, with findingsTotal, "
      + "imageFindingsTotal and the truncation flags. The terminal output for health and deploy --staging lists errors "
      + "and publishing warnings ahead of title and description advice. A site with no stored report says available false and why. "
      + "A managed Docs site returns covered false. Content permission is required.",
  },
]);

/**
 * The shipped verb table's capability declarations, keyed by verb name.
 *
 * Exported so the tests enforce the table rather than restate it. The claim
 * each entry makes — "this is the smallest set this verb's requests need" —
 * went four releases without anything checking it, and it was wrong twice:
 * `nav push` and `deploy` were each short of a read they make on every run, and
 * `deploy` was short again of the promotion re-authorization the server runs on
 * state the request only names (TR00691). A verb with no entry needs no site
 * credential at all.
 */
export const VERB_CAPABILITIES = Object.freeze(Object.fromEntries(
  VERBS
    .filter((verb) => verb.capabilities !== undefined)
    .map((verb) => [verb.name, Object.freeze([...verb.capabilities])]),
));

/**
 * The shipped verb table's surface declarations, keyed by verb name (TR00790):
 * `standard` for verbs only a STANDARD site takes, `docs-presentation` for
 * verbs a managed Docs site takes too. A verb with no entry is not a site verb.
 */
export const VERB_SURFACES = Object.freeze(Object.fromEntries(
  VERBS
    .filter((verb) => verb.surface !== undefined)
    .map((verb) => [verb.name, verb.surface]),
));

/**
 * The capabilities each site verb's exchange asks for on a given surface
 * (TR00790): the verb's declared set narrowed to what the surface offers, or
 * the verb's own per-surface declaration where narrowing alone would be wrong.
 * Exported so the tests can pin that no verb ever asks for nothing — an empty
 * request means "everything the surface offers" on the wire.
 */
export function verbCapabilitiesForSurface(verbName, surface) {
  const verb = VERBS.find((candidate) => candidate.name === verbName);
  if (verb?.capabilities === undefined) return undefined;
  return verb.surfaceCapabilities?.[surface] ?? capabilitiesForSurface(surface, verb.capabilities);
}

const COMMON_OPTIONS = `Options:
  --config <path>  Place before a config-reading verb; bypass parent discovery.
  --quiet          Suppress human progress. The JSON result is unchanged.
  --help           Show this help.
  --version        Show the package version.`;

const HELP = `Usage: ${CLI_BINARY_NAME} [--config <path>] <verb> [options]

Authoring verbs drive one Taproot site through the authoring surface. Start with
login, then sites and use to choose which site those verbs write to. Commands
talk to production unless 'env local' says otherwise; that choice is remembered
per machine, not per project.

The site credential is taken from ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} when it is
set; otherwise it is minted for each run by exchanging the account sign-in that
login stores outside the repository. There is no flag for either. The sign-in
authorizes nothing on any site: it lists sites and buys short-lived site
credentials, and it expires 24 hours after it is issued. To edit legal drafts,
run 'login --legal-drafts' for the selected standard site, then put
'--legal-drafts' before pull, pages push, plan, or apply. This selects a
separate site grant that expires within 24 hours. Legal approval and publishing
remain in the app.

Verbs write one JSON result to stdout and human progress to stderr. validate
(unless --site), help, whoami, and env are offline and read-only. login, logout, sites, use,
whoami, and env need no configuration and no site. So does changelog, which
also still runs when this CLI is outdated. help and changelog accept --config
<path> before or after them and ignore it. The offline help family is
human-readable by default; add --json for stable reference data. Exit codes: 0
success, 1 failure, 2 usage fault.

Install globally (npm install --global @taprootio/site-authoring) or run the
current release without installing: npx --yes @taprootio/site-authoring@latest
<verb>. An unversioned npx keeps whatever copy it cached, so always name
@latest; check what is running with --version, and compare it with the
release status reports as cliRelease.

Troubleshooting: a command that fails with field=CliUpgradeRequired (or
refusal=cli_outdated) means this CLI is behind the latest published release,
which is the only release Taproot accepts. Nothing is wrong with the
credential, the request, or the site, and no retry of this version succeeds.
Run '${CLI_UPGRADE_COMMAND}' and try again; if the
release is minutes old, npm may not serve it yet, so wait and retry the
upgrade. Once a production sign-in has recorded a newer release, help,
validate, forms validate, theme resolve, and whoami refuse the same way
offline. Design list and resolve read local files without checking the release.
--version and --help always answer.

Verbs:
${VERBS.map((verb) => `  ${verb.tokens.join(" ").padEnd(20)} ${verb.summary}`).join("\n")}
${DESIGN_HELP_ROWS}

Configuration:
  Site verbs read taproot-site.json, found by walking up from the current
  directory through a bounded number of parents. Exactly one must be found, or
  pass --config <path> before the verb. It is a closed JSON object:
    configVersion  must be 1
    siteId         optional; the canonical lowercase site UUID that 'use' writes
    authoringSurface  optional; 'standard', 'docs-presentation', or 'none' — the
                   verbs the site accepts, as 'use' recorded them. A verb the
                   surface cannot take is refused before any request
                   (surface.presentation_only, surface.none); Taproot re-checks
                   on every write, so run 'use' again after a Docs site changes
                   publication mode.
    workspaceDir   a relative POSIX path beneath the configuration directory
                   that pull writes into; every existing segment must be a real
                   directory
  Unknown or duplicate fields are refused. apiBaseUrl is not a field: which
  Taproot to talk to is machine state, set with 'env' and limited to
  app.taproot.io (the default), app.taproot.test, or an explicit loopback URL
  ending in /api. Sign-ins are stored per origin.

${COMMON_OPTIONS}
`;

function helpRequested(options) {
  return options.includes("--help") && options.every((option) => option === "--help" || option === "--json")
    && new Set(options).size === options.length;
}

function groupedHelp(commandArguments) {
  const [command, group, ...options] = commandArguments;
  if (command === "places" && helpRequested(commandArguments.slice(1))) return command;
  if (["places", "pages"].includes(command) && group === "structured-data" && helpRequested(options)) {
    return `${command} ${group}`;
  }
}

function structuredDataPositionals(verb) {
  return verb.name.endsWith(" set") ? " <target-id> <file>" : " <target-id>";
}

function verbHelpEntry(verb) {
  return {
    command: verb.name,
    usage: `${CLI_BINARY_NAME} [--config <path>] ${verb.name}${verbPositionalUsage(verb)} [options]`,
    summary: verb.summary,
  };
}

function verbGroupHelp(group, json) {
  const places = group === "places";
  const actions = places ? "search|select|category|structured-data" : "get|set|clear";
  const commands = VERBS.filter((verb) => verb.name.startsWith(`${group} `)).map(verbHelpEntry);
  const usage = `${CLI_BINARY_NAME} ${group} <${actions}> [options]`;
  if (json) return `${serializeResult({ command: group, usage, commands })}\n`;

  const leaves = commands.map((leaf) => `  ${leaf.usage}\n    ${leaf.summary}`).join("\n");
  const more = places ? "" : `\nSee '${CLI_BINARY_NAME} help structured-data' for the patch format and examples.\n`;
  return `Usage: ${usage}\n\n${leaves}\n${more}`;
}

function structuredDataHelp(verb) {
  return [
    ...(verb.patchRevision ? ["  --expected-revision <revision>  Require the revision from get. An empty value requires no stored patch."] : []),
    ...(verb.graphPreview ? [
      "  --structured-data  Return the rendered graph using the site's owned production origin.",
      "  --legal-drafts    Before the verb, use the selected site's legal draft grant for graph preview.",
    ] : []),
    ...(verb.placeAnswers ? [
      "  --answers <file>   Save answers from a JSON object keyed by question.",
      "  --interactive      Ask the available questions at the terminal.",
    ] : []),
    ...(verb.graphPreview || verb.name === VERB_PREVIEW_REVOKE || verb.name.startsWith("pages structured-data ") || verb.name === VERB_LOGOUT
      ? ["  --managed-structured-data  Before the verb, use the selected site's managed structured data grant."]
      : []),
  ].map((option) => `\n${option}`).join("");
}

const POSITIONAL_USAGE = Object.freeze({
  fixturePath: " [<directory>] | --structured-data <file> --target <site-place|page>",
  pageSelectors: " <page-path-or-id> [<page-path-or-id>...]",
  schedulePages: " <page-path-or-id> [<page-path-or-id>...]",
  previewIds: " <page-id> <snapshot-id>",
  environmentSelector: " [production | local | <url>]",
  siteSelector: " <site-name-or-id>",
  formKeys: " [form-key...]",
  placeQuery: " <query...>",
  placeSelection: " <google-place-id> <session-token>",
  placeCategory: " <place-id> <category>",
  placeId: " <place-id>",
  deletePagePath: " <page-path>",
  metaPagePath: " <page-path> [--title <text>] [--description <text>] [--author <handle-or-email>] [--display-author <handle>] [--structured-data-person <true|false>] [--card-context <name>]",
  legalType: " <privacy|terms|cookies|disclosures>",
  legalMapArguments: " [<purpose> <page-path|clear>]",
  deploymentId: " <id> [--page-size <n>] [--page-token <cursor>]",
  imageId: " <image-id>",
  postId: " <id>",
  taskId: " <id>",
  paths: " [path...]",
});

function verbPositionalUsage(verb) {
  if (verb.positionals === "patchArguments") return structuredDataPositionals(verb);
  if (verb.positionals === "authorHandle") {
    if (verb.authorSet) {
      return " <handle> [--name <display-name>] [--email <address> | --no-email] [--link-page <path> | --link-url <address> | --no-link] [--image <path> | --no-image] [--same-as <url>]... [--no-same-as]";
    }
    if (verb.name === "authors delete") return " <handle>";
    return " <handle> --name <display-name> [--email <address>] [--link-page <path> | --link-url <address>] [--image <path>] [--same-as <url>]...";
  }
  return POSITIONAL_USAGE[verb.positionals] ?? (verb.positionals ? " [page-path...]" : "");
}

/** The verbs whose default output is text; --json prints the result instead. */
const TEXT_FORMATTERS = Object.freeze({
  [VERB_THEME_RESOLVE]: formatThemeResolve,
  [VERB_LEGAL_FACTS]: formatLegalFacts,
  [VERB_ANALYTICS_SUMMARY]: formatAnalyticsReport,
});

function analyticsOptionHelp(verb) {
  if (!verb.analyticsOptions) return "";
  return `\n  --last <days>        That many completed days (default 30).
  --month <YYYY-MM>    One completed calendar month.
  --from <YYYY-MM-DD>  The first day; use with --to.
  --to <YYYY-MM-DD>    The last day, included.`;
}

function verbHelp(verb) {
  const patchReference = verb.positionals === "patchArguments"
    ? `\nSee '${CLI_BINARY_NAME} help structured-data' for the patch format and examples.\n`
    : "";
  const targetUsage = verb.name === VERB_DEPLOY
    ? " (--staging | --production | --reset-staging)"
    : verb.target ? " (--staging | --production)" : "";
  const positionalUsage = verbPositionalUsage(verb);
  const deliveryOptions = verb.deliveryOptions
    ? `\n  --url <origin>   The https origin to check; required for --production, refused for --staging.
  --wait <seconds> Re-check failures once after this pause (0-120) for edge propagation.
  --no-browser     Skip the browser dimension even when Playwright is installed.`
    : "";
  const targetOption = verb.readTarget
    ? `\n  --staging        Read the stored report of the staged release.
  --production     Read the stored report of the production release.`
    : verb.target && !verb.deliveryOptions
    ? `\n  --staging        Deploy the staged site to staging.
  --production     Promote the completed staging deployment to production.
  --reset-staging  Restore Standard staging from the current production release.
  ${STAGING_DEPLOYMENT_ID_OPTION} <id>  With --production, promote this reviewed staging deployment.
  --allow-failed-preview  Explicitly override the matching candidate's failed preview.`
    : "";
  const handoffOption = verb.handoffOptions
    ? `\n  --handoff        Also mint a fresh single-use review URL and report it in stagingPreview.url.
  --no-handoff     Report no review URL (the default); accepted so scripts can say so explicitly.`
    : "";
  const sinceOption = verb.sinceOption
    ? "\n  --since <version>  List the releases after this one, up to the installed release."
    : "";
  const reviewPathOption = verb.reviewPath
    ? "\n  --path <page>    Open the review on this page instead of the home page, such as 'about' or '/posts/one'."
    : verb.handoffOptions
    ? "\n  --review-path <page>  With --handoff, open the review URL on this page instead of the home page."
    : "";
  const metaOptions = verb.metaOptions
    ? `\n  --title <text>       The page's title.
  --description <text> The page's description for search results and link previews; '' clears it.
  --author <ref>       Credit a page that has no author: a site author's handle or a member's email address.
  --display-author <handle>  Choose a site author for a free-form .pm.json page or a new typed .pm.json draft. Use '' for the current site member owner's author, or to clear the display-author selection if there is no current member owner.
  --structured-data-person <true|false>  Free-form pages only: false leaves the page's author out of its structured data.
  --card-context <name>  Folder pages only: the theme context whose colors the cards of this folder's pages use; '' inherits.`
    : "";
  const imageOptions = verb.imageListOptions
    ? `\n  --missing-description  Filter to images whose own default is missing.
  --query <text>         Search default descriptions for literal text, ignoring case. Cannot be combined with --missing-description.
  --page-size <n>        Images in this page, 1–100 (default 25).
  --page-token <cursor>  The preceding result's images.nextPageToken, unchanged.`
    : verb.imageDescriptionOptions
    ? `\n  --description <text>   Set the shared image default; --description=<text> accepts leading hyphens.
  --clear                Clear the default instead of supplying --description.
  --expected-revision <n> Decimal revision from list/get, including 0. It counts description text changes, so a cleared description is not 0. Optional with --if-missing, which reads it.
  --if-missing           Save only while the stored default has no text; cannot clear. Without --expected-revision it reads the image first.`
    : "";
  const authorOptions = verb.authorOptions
    ? `\n  --name <text>        The name readers see on the byline${verb.authorSet ? "" : " (required)"}.
  --email <address>    A private address, kept to link the person to an account later (optional).
  --link-page <ref>    Link the byline to a page: its path from the manifest ('/' for home) or its resourceId.
  --link-url <address> Link the byline to a web address (absolute http or https). Not with --link-page.
  --image <ref>        Show an image from the media library: its media path or image id.
  --same-as <url>      A profile of this person elsewhere (https), up to 10; repeat the option for each.${verb.authorSet
      ? `
  --no-email           Remove the private address.
  --no-link            Remove the byline link.
  --no-image           Remove the image.
  --no-same-as         Remove all profile links. Not with --same-as.`
      : ""}`
    : "";
  const starterOption = verb.legalStarterOption
    ? "\n  --starter        Include the site's current privacy facts and record their hash."
    : "";
  const jsonOption = [VERB_LEGAL_FACTS, VERB_ANALYTICS_SUMMARY].includes(verb.name)
    ? "\n  --json           Output the stable JSON result instead of plain language."
    : verb.json && !verb.resolveOptions
    ? "\n  --json           Emit the stable JSON contract (operational output is always JSON)."
    : "";
  const resolveOptions = verb.reviewScheme
    ? "\n  --scheme <light|dark>  Open this review in one scheme without changing the saved preference."
    : verb.resolveOptions
    ? `\n  --scheme <light|dark>  Describe one scheme (default: both).
  --context <name>       Describe one declared context only, not the root page.
  --out <file.json>      Also write the complete report, nothing omitted, to a new .json file.
  --site                 Read the site's theme instead of the workspace's; needs a sign-in.
  --json                 Write the stable JSON result instead of the table.`
    : "";
  const settingsOnlyOption = verb.settingsOnly ? "\n  --settings-only  Refresh presentation with Design access." : "";
  const dryRunOption = verb.dryRun
    ? verb.patchRevision
      ? "\n  --dry-run          Validate against the server without saving."
      : "\n  --dry-run          Read the site and report proposed changes without writing."
    : "";
  const structuredDataOptions = structuredDataHelp(verb);
  const describeOption = verb.describeMissingImages
    ? "\n  --describe-missing-images  Set each placed image's missing default description from the one alt text its selected\n"
      + "                   placements agree on; never overwrites a description. Works with --dry-run."
    : "";
  const archiveOption = verb.archiveOption
    ? "\n  --archive        Archive a campaign or placement the file leaves out (never done without this)."
    : "";
  const linkOptions = verb.linkOptions
    ? `\n  --path <page>        The page on this site; / or '' for the home page. A query or #fragment you add is kept (required).
  --source <key>       Where you will post the link: ${LINK_SOURCE_KEYS.join(", ")} (required).
  --campaign <key>     A campaign key to group links from one push (optional).
  --placement <key>    A placement key naming the spot the link will appear (optional).
                       Write --option=<value> for a value that starts with hyphens.
  --domain <host>      The site's public host; for a site credential with no sign-in to read it from.`
    : "";
  const planOption = verb.planHash
    ? "\n  --plan <hash>    The planHash 'plan' reported; required."
    : "";
  const nameOption = verb.keyName
    ? `\n  --name <text>    Name recorded on the issued key (default "${DEFAULT_LOGIN_KEY_NAME}",\n`
      + `                   1-${LOGIN_KEY_NAME_MAXIMUM} characters). The approval screen shows it.`
    : "";
  const note = verb.note ? `\n\n${verb.note}` : "";
  // `offline` means "makes no network request", and until TR00645 it also
  // implied "reads no configuration or credential". whoami is the first verb
  // where those diverge — offline, but it reads both — so `readsLocalState` is
  // the opt-out rather than a second positive flag every existing offline verb
  // would have had to gain.
  const selfContained = verb.offline && !verb.readsLocalState;
  const prefix = selfContained ? CLI_BINARY_NAME : `${CLI_BINARY_NAME} [--config <path>]`;
  // The offline boundary states the version gate too (TR00703). It is the one
  // thing these verbs read that is not their own input, and a boundary sentence
  // that omitted it would be describing a verb that no longer exists.
  // `env` is offline too and deliberately outside the gate — switching Taproots
  // is one of the things an outdated CLI must still be able to do — so the
  // sentence is attached per verb rather than to offline-ness.
  const upgradeGate = VERSION_GATED_OFFLINE_VERBS.includes(verb.name)
    ? " Before it runs, it refuses only when a previous production sign-in exchange recorded a newer published release than this CLI, because "
      + "Taproot accepts only the latest; with nothing recorded it runs."
    : "";
  const boundary = verb.name === VERB_THEME_RESOLVE
    ? "By default this verb reads the pulled workspace and uses no credential, makes no network request, and writes "
      + `nothing to the workspace or the site (GITHUB_OUTPUT, when set, receives the JSON result). With --site it reads the site's presentation with the site-scoped credential from ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} `
      + `or the sign-in '${CLI_BINARY_NAME} ${VERB_LOGIN}' stores. Header and footer JSON rows are `
      + "[identityIndex, ratio, required]. Resolve identityIndex through chromeCatalog.pairs and its elements, colors, "
      + "states and kinds dictionaries. A ground the paint compiler derives has its measured color in the card's sparse "
      + "'grounds' map: the row's index in 'pairs' maps to an index into chromeCatalog.groundColors, and its explanation "
      + "is in chromeCatalog.derivations (both omitted when no row has one)."
      + upgradeGate
    : verb.name === VERB_VALIDATE
    ? "Validation uses no credential, network or write unless --site is given; it reads the configuration only to find "
      + "the workspace when no directory is given. With --init it reads the pulled workspace or selected configuration "
      + "and writes a new fixture directory, still without credentials or network. With --site it reads the site's "
      + "image records with the site-scoped credential from "
      + `${PUBLISH_KEY_ENVIRONMENT_VARIABLE} or the sign-in '${CLI_BINARY_NAME} ${VERB_LOGIN}' stores, to report images `
      + `the workspace places that have no default description, and writes nothing.${upgradeGate}`
    : selfContained
    ? "This offline verb uses no credential and reads no configuration, and performs no network request and no "
      + `write.${upgradeGate}`
    : verb.legalStarterOption
    ? "The draft is created in the workspace. Only --starter uses a site credential and reads facts from Taproot."
    : verb.writesWorkspace
    ? "This verb edits only the local workspace: it reads the configuration, uses no credential, and makes no "
      + "network request."
    : verb.offline
    ? "This verb answers entirely from local state — the stored sign-in and the configuration — and makes no "
      + `network request and no write.${upgradeGate}`
    : verb.credentialFree
    ? `This verb reads the configuration but requires no existing credential. `
      + `${PUBLISH_KEY_ENVIRONMENT_VARIABLE} always takes precedence over the stored credential, so setting it leaves `
      + `existing automation unaffected by login and logout.`
    : `The site-scoped credential is taken from ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} when it is set, and otherwise `
      + `from the credential '${CLI_BINARY_NAME} ${VERB_LOGIN}' stores outside the repository.`;
  const options = verb.name === VERB_VALIDATE
    ? `Options:
  --init           Export a pulled workspace into the new fixture directory.
  --structured-data <file>  Check a standalone JSON patch offline with --target site-place or --target page.
  --site           Also read the site's image records, to report placed images with no default
                   description; needs the workspace (no directory, no --init) and a sign-in.
  --config <path>  Before the verb; the configuration naming the workspace (no
                   directory) or the --init source.
  --quiet          Suppress human progress. The JSON result is unchanged.
  --help           Show this help.
  --version        Show the package version.`
    : selfContained
    ? `Options:
  --quiet          Suppress human progress. The JSON result is unchanged.
  --help           Show this help.
  --version        Show the package version.`
    : verb.name === VERB_LOGIN
    // Login's option block must not advertise --quiet: the verb rejects it
    // (the approval URL exists only as progress), and an Options list that
    // contradicts the note two paragraphs below it is worse than either alone.
    ? `Options:
  --config <path>  Place before the verb; bypass parent discovery.
  --legal-drafts   Authorize a separate, short-lived grant for the selected standard site.
  --managed-structured-data  Request access to the selected site's managed page patches.
  --help           Show this help.
  --version        Show the package version.`
    : ["logout", "whoami", "pull", "pages push", "plan", "apply"].includes(verb.name)
    ? COMMON_OPTIONS.replace("  --quiet", "  --legal-drafts   Use the selected site's legal draft grant (before the verb).\n  --quiet")
    : COMMON_OPTIONS;
  const deliveryTargetOption = verb.deliveryOptions
    ? `\n  --staging        Check the staging target.
  --production     Check the production target.${deliveryOptions}`
    : "";
  return `Usage: ${prefix} ${verb.tokens.join(" ")}${positionalUsage}${targetUsage} [options]

${verb.summary}
${boundary}

${options}${targetOption}${handoffOption}${reviewPathOption}${sinceOption}${deliveryTargetOption}${metaOptions}${verbOptionHelp(verb.name)}${authorOptions}${imageOptions}${starterOption}${jsonOption}${resolveOptions}${dryRunOption}${structuredDataOptions}${settingsOnlyOption}${describeOption}${archiveOption}${linkOptions}${analyticsOptionHelp(verb)}${planOption}${nameOption}${note}${patchReference}
`;
}

function matchVerb(arguments_) {
  let matched;
  for (const verb of VERBS) {
    if (
      verb.tokens.every((token, index) => arguments_[index] === token)
      && (matched === undefined || verb.tokens.length > matched.tokens.length)
    ) {
      matched = verb;
    }
  }
  return matched;
}

/** The `authors add` and `authors set` options and the invocation field each fills (TR01401). */
const AUTHOR_VALUE_OPTIONS = Object.freeze({
  "--name": "authorName",
  "--email": "authorEmail",
  "--link-page": "authorLinkPage",
  "--link-url": "authorLinkUrl",
  "--image": "authorImage",
});
const AUTHOR_CLEAR_OPTIONS = Object.freeze({
  "--no-email": "authorNoEmail",
  "--no-link": "authorNoLink",
  "--no-image": "authorNoImage",
  "--no-same-as": "authorNoSameAs",
});
// `--same-as` is the one repeatable author option, so it has its own accumulator rather than a slot in
// AUTHOR_VALUE_OPTIONS, which refuses a repeat (TR01465).
const AUTHOR_SAME_AS_OPTION = Object.freeze({ "--same-as": "authorSameAs" });
const AUTHOR_INVOCATION_FIELDS = Object.freeze([
  ...Object.values(AUTHOR_VALUE_OPTIONS),
  ...Object.values(AUTHOR_SAME_AS_OPTION),
  ...Object.values(AUTHOR_CLEAR_OPTIONS),
]);

/** The `link build` options and the invocation field each fills. */
const LINK_OPTION_FIELDS = Object.freeze({
  "--path": "linkPath",
  "--source": "linkSource",
  "--campaign": "linkCampaign",
  "--placement": "linkPlacement",
  "--domain": "linkDomain",
});

/** The `analytics summary` options and the invocation field each fills. */
const ANALYTICS_OPTION_FIELDS = Object.freeze({
  "--last": "analyticsLast",
  "--month": "analyticsMonth",
  "--from": "analyticsFrom",
  "--to": "analyticsTo",
});

/** The options with a value that this verb accepts. */
function valueOptionFields(verb) {
  if (verb.linkOptions) return LINK_OPTION_FIELDS;
  return verb.analyticsOptions ? ANALYTICS_OPTION_FIELDS : {};
}

/**
 * The value after a `link build` or `analytics summary` option. An option-like value is refused so a missing value never swallows the
 * next flag; only --path may be empty, which names the home page.
 */
function parseValueOption(rest, index, argument) {
  // `--campaign=--launch` is the one way to pass a value that starts with `--`, which a valid key may (a key may
  // begin with a hyphen); a separated value that looks like an option is refused so a missing value never swallows
  // the next flag.
  const [, name, inline] = /^([^=]*)(?:=(.*))?$/su.exec(argument);
  const value = inline ?? rest[index + 1];
  const field = name.slice(2);
  if (typeof value !== "string" || (inline === undefined && value.startsWith("--")) || (value === "" && name !== "--path")) {
    throw usageError("cli.option_value", `${name} requires a value.`, { field });
  }
  if (Buffer.byteLength(value, "utf8") > LIMITS.configPathBytes || hasAsciiControl(value)) {
    throw usageError(
      "cli.option_value",
      `${name} must be at most ${LIMITS.configPathBytes} bytes with no control characters.`,
      { field },
    );
  }
  return { name, value, consumed: inline === undefined ? 1 : 0 };
}

function parseImageOption(rest, index, argument) {
  const equals = argument.indexOf("=");
  const name = equals < 0 ? argument : argument.slice(0, equals);
  const value = equals < 0 ? rest[index + 1] : argument.slice(equals + 1);
  if (typeof value !== "string" || (equals < 0 && value.startsWith("--")))
    throw usageError("cli.option_value", `${name} requires a value.`, { field: name.slice(2) });
  return { name, value, consumed: equals < 0 ? 1 : 0 };
}

function usageError(code, message, options = {}) {
  return new SiteAuthoringError(code, message, { ...options, exitCode: 2 });
}

const REFERENCE_TOPICS_WITHOUT_SUBJECTS = new Set([
  "pages", "sections", "components", "designs", "nav", "media", "preview", "structured-data", "tokens", "appearance",
  "artwork", "footer", "fixture", "redirects", "forms", "marketing", "link", "analytics", "walkthrough", "delivery",
  "import", "schedule", "social", "tasks", "notify",
]);
const REFERENCE_TOPICS_WITH_OPTIONAL_SUBJECTS = new Map([["theme", "component"], ["fonts", "category"], ["settings", "subject"]]);

function parseReferenceFind(value) {
  if (typeof value !== "string" || value.trim() === "" || value === "--json" || value === "--find") {
    throw usageError("help.usage", "--find requires the text to search for.");
  }
  return value.trim();
}

function scanReferenceArguments(arguments_) {
  let json = false;
  let find;
  const terms = [];
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--json") {
      if (json) throw usageError("help.usage", "--json may be supplied only once.");
      json = true;
      continue;
    }
    if (argument === "--find") {
      if (find !== undefined) throw usageError("help.usage", "--find may be supplied only once.");
      find = parseReferenceFind(arguments_[index + 1]);
      index += 1;
      continue;
    }
    // A property name pasted as it is written (`--esp-heading-glow-blur`) is a search term, not an option.
    if (argument.startsWith("-") && !argument.startsWith("--esp-")) {
      throw usageError("help.usage", "Reference help accepts only --json after its topic, and --find with 'theme'.");
    }
    terms.push(argument);
  }
  return { terms, json, find };
}

function validateReferenceSubject(topic, subject, extra) {
  const topicNames = REFERENCE_TOPICS.map((entry) => entry.name);
  if (!topicNames.includes(topic)) {
    throw usageError(
      "help.topic_unknown",
      `Unknown reference topic. Expected one of: ${topicNames.join(", ")}.`,
      { alternatives: topicNames },
    );
  }
  if (REFERENCE_TOPICS_WITHOUT_SUBJECTS.has(topic) && subject !== undefined) {
    throw usageError("help.usage", `The '${topic}' topic does not accept a name.`);
  }
  const optionalSubject = REFERENCE_TOPICS_WITH_OPTIONAL_SUBJECTS.get(topic);
  if (optionalSubject !== undefined && extra.length > 0) {
    throw usageError("help.usage", `The '${topic}' topic accepts at most one ${optionalSubject}.`);
  }
  if (["page", "component", "design"].includes(topic) && (subject === undefined || extra.length > 0)) {
    throw usageError("help.usage", `The '${topic}' topic requires exactly one name.`);
  }
}

function parseReferenceArguments(arguments_) {
  if (arguments_.length === 1) {
    if (arguments_[0] === "--version") return { mode: "version" };
    if (arguments_[0] === "--help") return { mode: "reference", topic: "topics", json: false };
  }

  const { terms, json, find } = scanReferenceArguments(arguments_);
  if (terms.length === 0 && find === undefined) return { mode: "reference", topic: "topics", json };
  const [topic, subject, ...extra] = terms;
  if (find !== undefined && (topic !== "theme" || subject !== undefined)) {
    throw usageError("help.usage", "--find searches every theme property: use 'help theme --find <text>' with no component.");
  }
  validateReferenceSubject(topic, subject, extra);
  return { mode: "reference", topic, subject, json, ...(find === undefined ? {} : { find }) };
}

function themeReferenceResult(result, parsed) {
  if (parsed.find !== undefined) {
    const reference = searchThemeProperties(parsed.find, { inDescriptions: true });
    if (!reference) {
      throw usageError(
        "help.theme_property_unknown",
        `No settable theme property mentions '${parsed.find}'. List the groups with: ${CLI_BINARY_NAME} help theme --json.`,
        { alternatives: listThemeComponentGroups() },
      );
    }
    return { ...result, topic: "presentation", referenceKind: "theme-search", reference };
  }
  if (parsed.subject === undefined) {
    // The JSON index lists each component's property names; the text listing stays complete (TR01476).
    return {
      ...result, topic: "presentation", referenceKind: "theme",
      reference: parsed.json ? getThemeIndexReference() : getThemeReference(),
    };
  }
  const reference = getThemeComponentReference(parsed.subject);
  if (!reference) {
    // Not a group name, so look for properties whose name contains it, such as esp-heading for the heading glow.
    const search = searchThemeProperties(parsed.subject);
    if (search) return { ...result, topic: "presentation", referenceKind: "theme-search", reference: search };
    const alternatives = listThemeComponentGroups();
    throw usageError(
      "help.theme_component_unknown",
      `Unknown theme component, and no property name contains it. Expected one of: ${alternatives.join(", ")}. `
        + `To search every property's name and description, run: ${CLI_BINARY_NAME} help theme --find <text>.`,
      { alternatives },
    );
  }
  return { ...result, topic: "presentation", referenceKind: "theme-component", reference };
}

function settingsReferenceResult(result, subject) {
  if (subject !== undefined && subject !== "surfaces") {
    throw usageError("help.usage", "Use 'help settings' or 'help settings surfaces'.");
  }
  return { ...result, topic: "presentation", referenceKind: "settings", reference: getSettingsReference(subject) };
}

function referenceResult(parsed) {
  const result = {
    schemaVersion: RESULT_SCHEMA_VERSION,
    ok: true,
    cli: { name: CLI_NAME, version: CLI_VERSION },
    verb: VERB_HELP,
    referenceVersion: REFERENCE_VERSION,
  };
  const workflow = getWorkflowReference(parsed.topic);
  if (workflow !== undefined) {
    return { ...result, topic: "workflow", referenceKind: parsed.topic, reference: workflow };
  }
  switch (parsed.topic) {
    case "topics":
      return { ...result, topic: "topics", topics: REFERENCE_TOPICS };
    case "pages":
      return {
        ...result, topic: "page-types", pageTypes: listPageTypeReferences(), sourceRule: PAGE_SOURCE_CONFLICT_RULE,
        changeSequence: PAGE_CHANGE_GUIDANCE,
        pageBlockCatalog: {
          command: `${CLI_BINARY_NAME} ${VERB_PAGES_BLOCKS_PULL}`,
          description: "Refreshes Forms and reusable block choices in the site-bound workspace manifest using Content access.",
        },
      };
    case "sections":
      return { ...result, topic: "sections", sections: getSectionsReference() };
    case "components":
      return { ...result, topic: "component-types", components: listComponentTypeReferences() };
    case "designs":
      return { ...result, topic: "design-types", designs: listDesignBlueprints() };
    case "page": {
      const page = getPageTypeReference(parsed.subject);
      if (!page) {
        throw usageError(
          "help.page_type_unknown",
          `Unknown page type. Expected one of: ${PAGE_TYPES.join(", ")}.`,
          { alternatives: PAGE_TYPES },
        );
      }
      return {
        ...result,
        topic: "page",
        page: parsed.json ? { ...page, tokenReach: encodePageTokenReach(page.tokenReach) } : page,
      };
    }
    case "component": {
      const component = getComponentReference(parsed.subject);
      if (!component) {
        const alternatives = listComponentTypeReferences().map((entry) => entry.type);
        throw usageError(
          "help.component_type_unknown",
          `Unknown component type. Expected one of: ${alternatives.join(", ")}.`,
          { alternatives },
        );
      }
      return { ...result, topic: "component", component };
    }
    case "design": {
      const design = getDesignBlueprint(parsed.subject);
      if (!design) {
        throw usageError(
          "help.design_type_unknown",
          `Unknown design type. Expected one of: ${DESIGN_TYPES.join(", ")}.`,
          { alternatives: DESIGN_TYPES },
        );
      }
      return { ...result, topic: "design", design };
    }
    case "fonts": {
      const fonts = getFontCatalogReference(parsed.subject);
      if (!fonts) {
        throw usageError(
          "help.font_category_unknown",
          `Unknown font category. Expected one of: ${FONT_CATEGORIES.join(", ")}.`,
          { alternatives: FONT_CATEGORIES },
        );
      }
      return { ...result, topic: "fonts", fonts };
    }
    case "theme":
      return themeReferenceResult(result, parsed);
    case "tokens":
      return { ...result, topic: "tokens", ...getTokenReference() };
    case "appearance":
      return { ...result, topic: "presentation", referenceKind: "appearance", reference: getAppearanceReference() };
    case "settings":
      return settingsReferenceResult(result, parsed.subject);
    case "footer":
      return { ...result, topic: "presentation", referenceKind: "footer", reference: getFooterReference() };
    default:
      throw usageError("help.usage", "The reference-help invocation is incomplete.");
  }
}

function parseConfigOption(arguments_, index) {
  const candidate = arguments_[index + 1];
  if (
    typeof candidate !== "string"
    || candidate.length === 0
    || Buffer.byteLength(candidate, "utf8") > LIMITS.configPathBytes
    || hasAsciiControl(candidate)
    || candidate.startsWith("--")
  ) {
    throw usageError("cli.config_option", "--config requires exactly one path before the operational verb.", {
      field: "configPath",
    });
  }
  return candidate;
}

/**
 * The command-line shape of `--name`, exactly as `parseConfigOption` handles
 * `--config`: presence, bounds, and printability here; the semantic rule
 * (trimmed, 1-100 characters) belongs to the verb, which a programmatic caller
 * reaches without passing through this parser at all.
 */
function parseUrlOption(arguments_, index) {
  const candidate = arguments_[index + 1];
  let url;
  try {
    url = typeof candidate === "string" ? new URL(candidate) : undefined;
  } catch {
    url = undefined;
  }
  if (
    !url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash
    || (url.pathname !== "/" && url.pathname !== "") || hasAsciiControl(candidate)
  ) {
    throw usageError("cli.url_option", "--url requires one https origin such as https://example.com/.", {
      field: "url",
    });
  }
  return `${url.origin}/`;
}

function parseWaitOption(arguments_, index) {
  const candidate = arguments_[index + 1];
  const seconds = typeof candidate === "string" && /^\d{1,3}$/u.test(candidate) ? Number(candidate) : undefined;
  if (seconds === undefined || seconds > 120) {
    throw usageError("cli.wait_option", "--wait requires a whole number of seconds from 0 to 120.", {
      field: "propagationWaitSeconds",
    });
  }
  return seconds;
}

function parsePlanOption(arguments_, index) {
  const candidate = arguments_[index + 1];
  if (typeof candidate !== "string" || !PLAN_HASH.test(candidate)) {
    throw usageError("apply.plan_required", "--plan requires the planHash 'plan' reported (sha256:<64 hex>).", {
      field: "planHash",
    });
  }
  return candidate;
}

/**
 * The text after --title or --description. Either may be empty, which clears a
 * generated page's custom value; a page with its own title refuses an empty one.
 */
function parseMetaOption(arguments_, index, option) {
  const candidate = arguments_[index + 1];
  if (
    typeof candidate !== "string"
    || Buffer.byteLength(candidate, "utf8") > 8 * 1024
    || hasAsciiControl(candidate)
  ) {
    throw usageError(
      "cli.meta_option",
      option === "--title"
        ? "--title requires one printable title (an empty one clears a generated page's custom title)."
        : option === "--card-context"
        ? "--card-context requires one theme context name (an empty one clears a folder's card colors)."
        : "--description requires one printable description (an empty one clears it).",
      { field: option.slice(2) },
    );
  }
  return candidate;
}

/** The text after --author or an `authors add` / `authors set` option: one printable value, bounded. */
function parseAuthorOption(arguments_, index, option, { allowEmpty = false } = {}) {
  const candidate = arguments_[index + 1];
  if (
    typeof candidate !== "string"
    || (candidate.length === 0 && !allowEmpty)
    || Buffer.byteLength(candidate, "utf8") > 2 * 1024
    || hasAsciiControl(candidate)
    || candidate.startsWith("--")
  ) {
    throw usageError("cli.author_option", `${option} requires exactly one printable value.`, {
      field: option.slice(2),
    });
  }
  return candidate;
}

function parseNameOption(arguments_, index) {
  const candidate = arguments_[index + 1];
  if (
    typeof candidate !== "string"
    || candidate.length === 0
    || Buffer.byteLength(candidate, "utf8") > LIMITS.configPathBytes
    || hasAsciiControl(candidate)
    || candidate.startsWith("--")
  ) {
    throw usageError("cli.name_option", "--name requires exactly one printable key name.", {
      field: "keyName",
    });
  }
  return candidate;
}

const THEME_RESOLVE_SCHEMES = Object.freeze(["light", "dark"]);

function parseThemeScheme(arguments_, index) {
  const candidate = arguments_[index + 1];
  if (!THEME_RESOLVE_SCHEMES.includes(candidate)) {
    throw usageError("theme.scheme_invalid", "--scheme requires 'light' or 'dark'.", { field: "scheme" });
  }
  return candidate;
}

function parseThemeContext(arguments_, index) {
  const candidate = arguments_[index + 1];
  if (
    typeof candidate !== "string"
    || candidate.length === 0
    || hasAsciiControl(candidate)
    || candidate.startsWith("--")
  ) {
    throw usageError("theme.context_invalid", "--context requires the name of one declared context.", {
      field: "context",
    });
  }
  return candidate;
}

/**
 * `help` and `changelog` read no configuration, so a wrapper that always passes `--config` may put it before or after
 * them; it is consumed here and ignored (TR01485 F12). Every other verb that reads none still refuses it.
 */
function withoutIgnoredConfig(arguments_, alreadyGiven) {
  const remaining = [];
  let given = alreadyGiven;
  for (let index = 0; index < arguments_.length; index += 1) {
    if (arguments_[index] !== "--config") {
      remaining.push(arguments_[index]);
      continue;
    }
    if (given) throw usageError("cli.duplicate_option", "--config may be supplied only once.");
    given = true;
    parseConfigOption(arguments_, index);
    index += 1;
  }
  return remaining;
}

function requirePreviewSelectors(positionals, structuredDataGraph) {
  if (
    positionals.length === 0
    || positionals.some((selector) => !isCanonicalUuid(selector) && isCanonicalUuid(selector.toLowerCase()))
  ) {
    throw usageError(
      "preview.page_selector_invalid",
      "preview page requires at least one page path or canonical lowercase page UUID.",
      { field: "pageSelector" },
    );
  }
  if (positionals.length > LIMITS.previewPages) {
    throw usageError(
      "preview.too_many_pages",
      `preview page accepts at most ${LIMITS.previewPages} pages in one command; run another command for the rest.`,
      { field: "pageSelector" },
    );
  }
  if (new Set(positionals).size !== positionals.length) {
    throw usageError(
      "preview.page_duplicate",
      "preview page was given the same page more than once. Name each page once.",
      { field: "pageSelector" },
    );
  }
  if (positionals.length > 1 && structuredDataGraph) {
    throw usageError(
      "preview.structured_data_single_page",
      "preview page --structured-data inspects one page at a time.",
      { field: "pageSelector" },
    );
  }
}

function globalOptions(arguments_) {
  let configPath;
  let legalDrafts = false;
  let managedStructuredData = false;
  let globalIndex = 0;
  while (GLOBAL_COMMAND_OPTIONS.has(arguments_[globalIndex])) {
    if (arguments_[globalIndex] === "--config") {
      if (configPath !== undefined) throw usageError("cli.duplicate_option", "--config may be supplied only once.");
      configPath = parseConfigOption(arguments_, globalIndex);
      globalIndex += 2;
    } else if (arguments_[globalIndex] === "--managed-structured-data") {
      if (managedStructuredData) throw usageError("cli.duplicate_option", "--managed-structured-data may be supplied only once.");
      managedStructuredData = true;
      globalIndex += 1;
    } else {
      if (legalDrafts) throw usageError("cli.duplicate_option", "--legal-drafts may be supplied only once.");
      legalDrafts = true;
      globalIndex += 1;
    }
  }
  return { configPath, legalDrafts, managedStructuredData, globalIndex };
}

function checkSinglePageArgument(verb, positionals) {
  if (verb.positionals === "deletePagePath" && positionals.length !== 1) {
    throw usageError("pages.delete_path_invalid", "pages delete names exactly one page path.", {
      field: "pagePath",
    });
  }
  if (verb.positionals === "metaPagePath" && positionals.length !== 1) {
    throw usageError("pages.meta_path_invalid", "pages meta set names exactly one page path ('/' for the homepage).", {
      field: "pagePath",
    });
  }
  if (verb.positionals === "legalType" && positionals.length !== 1) {
    throw usageError("legal.type_invalid", "Name exactly one legal document type: privacy, terms, cookies, or disclosures.", {
      field: "type",
    });
  }
}

function parseArguments(arguments_) {
  if (!Array.isArray(arguments_) || arguments_.some((argument) => typeof argument !== "string")) {
    throw usageError("cli.usage", "The command line must be a list of strings.");
  }
  if (arguments_.length === 1 && arguments_[0] === "--help") return { mode: "help" };
  if (arguments_.length === 1 && arguments_[0] === "--version") return { mode: "version" };

  let { configPath, legalDrafts, managedStructuredData, globalIndex } = globalOptions(arguments_);
  const commandArguments = arguments_.slice(globalIndex);
  const helpGroup = groupedHelp(commandArguments);
  if (helpGroup !== undefined) {
    return { mode: "verb_group_help", command: helpGroup, json: commandArguments.includes("--json") };
  }

  const verb = matchVerb(commandArguments);
  if (!verb) {
    throw usageError(
      "cli.usage",
      `Expected one of: ${[...VERBS.map((candidate) => candidate.tokens.join(" ")), ...DESIGN_VERB_NAMES].join(", ")}.`,
    );
  }
  let rest = commandArguments.slice(verb.tokens.length);
  if (verb.name === VERB_HELP || verb.name === VERB_CHANGELOG) {
    rest = withoutIgnoredConfig(rest, configPath !== undefined);
    configPath = undefined;
  }
  if (verb.name === VERB_HELP) {
    if (legalDrafts || managedStructuredData) throw usageError("cli.credential_scope", "Credential scope options apply only to site authoring commands.");
    return parseReferenceArguments(rest);
  }
  // `--config` names the configuration a verb reads, so it is refused only by
  // the verbs that read none. login and logout are credential-free but still
  // read a configuration when one is discoverable — it is what names the API
  // origin the sign-in belongs to — so they accept it. whoami is offline and
  // reads both the store and the configuration, so it accepts it too: the test
  // is "reads nothing local", not "makes no request".
  // A standalone patch file is independent of config and can be checked under the same CLI prefix as the
  // workspace mode. --site with a directory is refused later with its own code.
  const validateAcceptsConfig = verb.name === VERB_VALIDATE
    && (rest.includes("--init") || rest.includes("--site") || rest.includes("--structured-data") || rest.every((argument) => argument.startsWith("-")));
  if (verb.offline && !verb.readsLocalState && configPath !== undefined && !validateAcceptsConfig) {
    throw usageError("cli.config_option", "--config applies only to verbs that read the site configuration.", {
      field: "configPath",
    });
  }
  if (verb.positionals === "patchArguments" && helpRequested(rest)) {
    return { mode: "verb_help", verb, json: rest.includes("--json") };
  }
  if (rest.length === 1 && rest[0] === "--help") return { mode: "verb_help", verb };
  if (rest.length === 1 && rest[0] === "--version") return { mode: "version" };

  const own = takeVerbOptions(verb.name, rest);
  rest = own.rest;
  let init = false;
  let quiet = false;
  let deployTarget;
  let stagingDeploymentId;
  let deliveryUrl;
  let propagationWaitSeconds;
  let browser;
  let allowFailedPreview = false;
  let handoff;
  let reviewPath;
  let since;
  let dryRun = false;
  let settingsOnly = false;
  let describeMissingImages = false;
  let legalStarter = false;
  let json = false;
  let themeScheme;
  let themeContext;
  let outFile;
  let fromSite = false;
  let keyName;
  let planHash;
  let archive = false;
  const optionValues = {};
  const imageValues = {};
  let metaTitle;
  let metaDescription;
  let metaCardContext;
  let metaAuthor;
  let metaDisplayAuthor;
  let metaStructuredDataPerson;
  const authorValues = {};
  const structuredDataOptions = {};
  const setStructuredDataOption = (option, field, value) => {
    if (Object.hasOwn(structuredDataOptions, field)) throw usageError("cli.duplicate_option", `${option} may be supplied only once.`);
    structuredDataOptions[field] = value;
  };
  const positionals = [];
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (verb.name === VERB_LOGIN && argument === "--legal-drafts") {
      if (legalDrafts) throw usageError("cli.duplicate_option", "--legal-drafts may be supplied only once.");
      legalDrafts = true;
      continue;
    }
    if (verb.name === VERB_LOGIN && argument === "--managed-structured-data") {
      if (managedStructuredData) throw usageError("cli.duplicate_option", "--managed-structured-data may be supplied only once.");
      managedStructuredData = true;
      continue;
    }
    const structuredDataOption = (verb.structuredDataFile && argument === "--structured-data" ? "structuredDataFile" : undefined)
      || (verb.structuredDataFile && argument === "--target" ? "structuredDataTarget" : undefined)
      || (verb.placeAnswers && argument === "--answers" ? "placeAnswersFile" : undefined)
      || (verb.patchRevision && argument === "--expected-revision" ? "patchRevision" : undefined);
    if (structuredDataOption) {
      const value = parseAuthorOption(rest, index, argument, { allowEmpty: structuredDataOption === "patchRevision" });
      setStructuredDataOption(argument, structuredDataOption, value);
      index += 1;
      continue;
    }
    if (verb.graphPreview && argument === "--structured-data") {
      setStructuredDataOption(argument, "structuredDataGraph", true);
      continue;
    }
    if (verb.placeAnswers && argument === "--interactive") {
      setStructuredDataOption(argument, "placeInteractive", true);
      continue;
    }
    if (verb.name === VERB_VALIDATE && argument === "--init") {
      if (init) throw usageError("cli.duplicate_option", "--init may be supplied only once.");
      init = true;
      continue;
    }
    if (argument === "--quiet") {
      if (quiet) throw usageError("cli.duplicate_option", "--quiet may be supplied only once.");
      quiet = true;
      continue;
    }
    if (argument === "--config") {
      throw usageError("cli.config_option", "--config must appear before the operational verb.", {
        field: "configPath",
      });
    }
    if (verb.target && (argument === "--staging" || argument === "--production"
      || (verb.name === VERB_DEPLOY && argument === "--reset-staging"))) {
      const candidate = argument.slice(2);
      if (deployTarget === candidate) {
        throw usageError("cli.duplicate_option", `${argument} may be supplied only once.`);
      }
      if (deployTarget !== undefined) {
        throw usageError(
          "cli.deploy_target",
          `${verb.tokens.join(" ")} accepts only one target.`,
        );
      }
      deployTarget = candidate;
      continue;
    }
    if (verb.name === VERB_DEPLOY && argument === STAGING_DEPLOYMENT_ID_OPTION) {
      if (stagingDeploymentId !== undefined) {
        throw usageError("cli.duplicate_option", `${STAGING_DEPLOYMENT_ID_OPTION} may be supplied only once.`);
      }
      const id = rest[index + 1];
      if (!isCanonicalUuid(id)) {
        throw usageError("cli.staging_deployment_id", `${STAGING_DEPLOYMENT_ID_OPTION} requires a canonical lowercase UUID.`, {
          field: "stagingDeploymentId",
        });
      }
      stagingDeploymentId = id;
      index += 1;
      continue;
    }
    if (verb.deliveryOptions && argument === "--url") {
      if (deliveryUrl !== undefined) throw usageError("cli.duplicate_option", "--url may be supplied only once.");
      deliveryUrl = parseUrlOption(rest, index);
      index += 1;
      continue;
    }
    if (verb.deliveryOptions && argument === "--wait") {
      if (propagationWaitSeconds !== undefined) throw usageError("cli.duplicate_option", "--wait may be supplied only once.");
      propagationWaitSeconds = parseWaitOption(rest, index);
      index += 1;
      continue;
    }
    if (verb.deliveryOptions && argument === "--no-browser") {
      if (browser === false) throw usageError("cli.duplicate_option", "--no-browser may be supplied only once.");
      browser = false;
      continue;
    }
    if (verb.target && !verb.readTarget && argument === "--allow-failed-preview") {
      if (allowFailedPreview) {
        throw usageError("cli.duplicate_option", "--allow-failed-preview may be supplied only once.");
      }
      allowFailedPreview = true;
      continue;
    }
    if (verb.handoffOptions && (argument === "--handoff" || argument === "--no-handoff")) {
      if (handoff !== undefined) {
        throw usageError(
          handoff === (argument === "--handoff") ? "cli.duplicate_option" : "cli.handoff_conflict",
          handoff === (argument === "--handoff")
            ? `${argument} may be supplied only once.`
            : "--handoff and --no-handoff cannot be used together.",
        );
      }
      handoff = argument === "--handoff";
      continue;
    }
    if ((verb.reviewPath && argument === "--path") || (verb.handoffOptions && argument === "--review-path")) {
      if (reviewPath !== undefined) {
        throw usageError("cli.duplicate_option", `${argument} may be supplied only once.`);
      }
      // An option-like value would otherwise become the page '/--json' and mint a handoff to a 404.
      const candidate = rest[index + 1];
      reviewPath = normalizeStagingReviewPath(typeof candidate === "string" && candidate.startsWith("--") ? "" : candidate);
      index += 1;
      continue;
    }
    if (verb.sinceOption && argument === "--since") {
      if (since !== undefined) throw usageError("cli.duplicate_option", "--since may be supplied only once.");
      const candidate = rest[index + 1];
      if (parseCliVersion(candidate) === undefined) {
        throw usageError(
          "changelog.since_invalid",
          "--since requires a version such as 0.20.0 (the version you upgraded from).",
          { field: "since" },
        );
      }
      since = candidate;
      index += 1;
      continue;
    }
    if (verb.archiveOption && argument === "--archive") {
      if (archive) throw usageError("cli.duplicate_option", "--archive may be supplied only once.");
      archive = true;
      continue;
    }
    const valueFields = valueOptionFields(verb);
    if (Object.hasOwn(valueFields, argument.split("=")[0])) {
      const { name, value, consumed } = parseValueOption(rest, index, argument);
      const field = valueFields[name];
      if (optionValues[field] !== undefined) {
        throw usageError("cli.duplicate_option", `${name} may be supplied only once.`, { field: name.slice(2) });
      }
      optionValues[field] = value;
      index += consumed;
      continue;
    }
    if (verb.settingsOnly && argument === "--settings-only") {
      if (settingsOnly) throw usageError("cli.duplicate_option", "--settings-only may be supplied only once.");
      settingsOnly = true;
      continue;
    }
    if (verb.dryRun && argument === "--dry-run") {
      if (dryRun) throw usageError("cli.duplicate_option", "--dry-run may be supplied only once.");
      dryRun = true;
      continue;
    }
    if (verb.legalStarterOption && argument === "--starter") {
      if (legalStarter) throw usageError("cli.duplicate_option", "--starter may be supplied only once.");
      legalStarter = true;
      continue;
    }
    if (verb.describeMissingImages && argument === "--describe-missing-images") {
      if (describeMissingImages) throw usageError("cli.duplicate_option", "--describe-missing-images may be supplied only once.");
      describeMissingImages = true;
      continue;
    }
    if (verb.json && argument === "--json") {
      if (json) throw usageError("cli.duplicate_option", "--json may be supplied only once.");
      json = true;
      continue;
    }
    if ((verb.resolveOptions || verb.reviewScheme) && argument === "--scheme") {
      if (themeScheme !== undefined) throw usageError("cli.duplicate_option", "--scheme may be supplied only once.");
      themeScheme = parseThemeScheme(rest, index);
      index += 1;
      continue;
    }
    if (verb.resolveOptions && argument === "--context") {
      if (themeContext !== undefined) throw usageError("cli.duplicate_option", "--context may be supplied only once.");
      themeContext = parseThemeContext(rest, index);
      index += 1;
      continue;
    }
    if (verb.resolveOptions && argument === "--out") {
      if (outFile !== undefined) throw usageError("cli.duplicate_option", "--out may be supplied only once.");
      outFile = parseOutFileArgument(rest[index + 1]);
      index += 1;
      continue;
    }
    if ((verb.resolveOptions || verb.siteOption) && argument === "--site") {
      if (fromSite) throw usageError("cli.duplicate_option", "--site may be supplied only once.");
      fromSite = true;
      continue;
    }
    if (verb.planHash && argument === "--plan") {
      if (planHash !== undefined) throw usageError("cli.duplicate_option", "--plan may be supplied only once.");
      planHash = parsePlanOption(rest, index);
      index += 1;
      continue;
    }
    if (verb.metaOptions && (argument === "--title" || argument === "--description")) {
      const value = parseMetaOption(rest, index, argument);
      if (argument === "--title") {
        if (metaTitle !== undefined) throw usageError("cli.duplicate_option", "--title may be supplied only once.");
        metaTitle = value;
      } else {
        if (metaDescription !== undefined) {
          throw usageError("cli.duplicate_option", "--description may be supplied only once.");
        }
        metaDescription = value;
      }
      index += 1;
      continue;
    }
    if (verb.metaOptions && argument === "--card-context") {
      if (metaCardContext !== undefined) {
        throw usageError("cli.duplicate_option", "--card-context may be supplied only once.");
      }
      // An empty value clears a folder's card colors so its pages inherit (TR01474).
      metaCardContext = parseMetaOption(rest, index, argument);
      index += 1;
      continue;
    }
    if (verb.metaOptions && argument === "--author") {
      if (metaAuthor !== undefined) throw usageError("cli.duplicate_option", "--author may be supplied only once.");
      // An empty value clears a pending author that was never sent.
      metaAuthor = parseAuthorOption(rest, index, argument, { allowEmpty: true });
      index += 1;
      continue;
    }
    if (verb.metaOptions && argument === "--display-author") {
      if (metaDisplayAuthor !== undefined) {
        throw usageError("cli.duplicate_option", "--display-author may be supplied only once.");
      }
      // An empty value requests the default display author (TR01490).
      metaDisplayAuthor = parseAuthorOption(rest, index, argument, { allowEmpty: true });
      index += 1;
      continue;
    }
    if (verb.metaOptions && argument === "--structured-data-person") {
      if (metaStructuredDataPerson !== undefined) {
        throw usageError("cli.duplicate_option", "--structured-data-person may be supplied only once.");
      }
      const value = rest[index + 1];
      if (value !== "true" && value !== "false") {
        throw usageError("pages.structured_data_person_invalid", "--structured-data-person takes true or false.", {
          field: "structuredDataPerson",
        });
      }
      metaStructuredDataPerson = value === "true";
      index += 1;
      continue;
    }
    if (verb.authorOptions && Object.hasOwn(AUTHOR_SAME_AS_OPTION, argument)) {
      // Each value keeps the author options' bounds; the list rules (https, blank, repeats, caps) run later.
      (authorValues.authorSameAs ??= []).push(parseAuthorOption(rest, index, argument));
      index += 1;
      continue;
    }
    if (verb.authorOptions && Object.hasOwn(AUTHOR_VALUE_OPTIONS, argument)) {
      const value = parseAuthorOption(rest, index, argument);
      const field = AUTHOR_VALUE_OPTIONS[argument];
      if (authorValues[field] !== undefined) {
        throw usageError("cli.duplicate_option", `${argument} may be supplied only once.`);
      }
      authorValues[field] = value;
      index += 1;
      continue;
    }
    if (verb.authorSet && Object.hasOwn(AUTHOR_CLEAR_OPTIONS, argument)) {
      const field = AUTHOR_CLEAR_OPTIONS[argument];
      if (authorValues[field] !== undefined) {
        throw usageError("cli.duplicate_option", `${argument} may be supplied only once.`);
      }
      authorValues[field] = true;
      continue;
    }
    if (verb.keyName && argument === "--name") {
      if (keyName !== undefined) throw usageError("cli.duplicate_option", "--name may be supplied only once.");
      keyName = parseNameOption(rest, index);
      index += 1;
      continue;
    }
    if ((verb.imageListOptions && (argument === "--missing-description"))
      || (verb.imageDescriptionOptions && (argument === "--clear" || argument === "--if-missing"))) {
      const field = { "--missing-description": "missingDescription", "--clear": "clearDescription", "--if-missing": "onlyIfMissing" }[argument];
      if (imageValues[field]) throw usageError("cli.duplicate_option", `${argument} may be supplied only once.`);
      imageValues[field] = true;
      continue;
    }
    const imageOption = argument.split("=", 1)[0];
    if ((verb.positionals === "deploymentId" && ["--page-size", "--page-token"].includes(imageOption))
      || (verb.imageListOptions && ["--page-size", "--page-token", "--query"].includes(imageOption))
      || (verb.imageDescriptionOptions && ["--description", "--expected-revision"].includes(imageOption))) {
      const field = { "--page-size": "pageSize", "--page-token": "pageToken", "--query": "descriptionQuery", "--description": "imageDescription", "--expected-revision": "expectedRevision" }[imageOption];
      if (imageValues[field] !== undefined) throw usageError("cli.duplicate_option", `${imageOption} may be supplied only once.`);
      const parsed = parseImageOption(rest, index, argument);
      imageValues[field] = parsed.value;
      index += parsed.consumed;
      continue;
    }
    if (argument.startsWith("-")) {
      throw usageError("cli.unknown_option", "The command contains an unknown option.");
    }
    if (verb.positionals) {
      if (
        argument.length === 0
        || Buffer.byteLength(argument, "utf8") > LIMITS.configPathBytes
        || hasAsciiControl(argument)
      ) {
        throw usageError("cli.unexpected_argument", "A positional argument is empty, oversized, or unprintable.");
      }
      if (positionals.length >= 100) {
        throw usageError("cli.unexpected_argument", "Too many positional arguments; supply at most 100.");
      }
      positionals.push(argument);
      continue;
    }
    throw usageError("cli.unexpected_argument", "The command contains an unexpected argument.");
  }
  if (verb.target && deployTarget === undefined) {
    throw usageError(
      "cli.deploy_target",
      verb.name === VERB_DEPLOY
        ? "deploy requires --staging, --production or --reset-staging."
        : `${verb.tokens.join(" ")} requires exactly one of --staging or --production.`,
    );
  }
  if (verb.handoffOptions && reviewPath !== undefined && handoff !== true) {
    throw usageError(
      "cli.review_path_requires_handoff",
      "--review-path chooses the page a --handoff review URL opens on; pass --handoff with it, or use 'staging review --path'.",
      { field: "reviewPath" },
    );
  }
  if (stagingDeploymentId !== undefined && deployTarget !== DEPLOY_TARGET_PRODUCTION) {
    throw usageError("cli.staging_deployment_id_target", `${STAGING_DEPLOYMENT_ID_OPTION} applies only to deploy --production.`, {
      field: "stagingDeploymentId",
    });
  }
  if (deployTarget === DEPLOY_TARGET_RESET_STAGING && allowFailedPreview) {
    throw usageError("cli.reset_staging_options", "--allow-failed-preview cannot be used with --reset-staging.");
  }
  if (handoff === true && verb.target && deployTarget === DEPLOY_TARGET_PRODUCTION) {
    throw usageError("cli.handoff_target", "--handoff applies only to staging deployments.", { field: "handoff" });
  }
  const { structuredDataFile, structuredDataTarget, structuredDataGraph, placeAnswersFile, placeInteractive } = structuredDataOptions;
  if ((structuredDataFile !== undefined || structuredDataTarget !== undefined)
    && (structuredDataFile === undefined || !["site-place", "page"].includes(structuredDataTarget)
      || fromSite || init || positionals.length > 0)) {
    throw usageError("structured_data.arguments_invalid",
      "Use validate --structured-data <file> --target <site-place|page> on its own.", { field: "target" });
  }
  if (placeInteractive && placeAnswersFile !== undefined) {
    throw usageError("structured_data.arguments_invalid", "Choose --interactive or --answers <file>.", { field: "answers" });
  }
  if (managedStructuredData && (legalDrafts || !(verb.name === VERB_LOGIN || verb.name === VERB_LOGOUT || verb.name === VERB_PREVIEW_REVOKE
    || verb.name.startsWith("pages structured-data ") || (verb.name === VERB_PREVIEW_PAGE && structuredDataGraph)))) {
    throw usageError("cli.credential_scope", "--managed-structured-data applies to login, logout, pages structured-data, preview page --structured-data or preview revoke. Choose one credential scope.");
  }
  // Before the path-arity check: --site with --init is refused for the combination, not for a missing directory.
  if (verb.siteOption && fromSite && (init || positionals.length > 0)) throw siteNeedsWorkspaceError(init);
  if (verb.positionals === "fixturePath" && (positionals.length > 1 || (init && positionals.length !== 1))) {
    throw usageError(
      "validate.fixture_path_invalid",
      init ? "validate --init requires exactly one new fixture directory." : "validate accepts at most one directory.",
      { field: "fixturePath" },
    );
  }
  if (verb.positionals === "pageSelectors") requirePreviewSelectors(positionals, structuredDataGraph);
  if (
    verb.positionals === "previewIds"
    && (
      positionals.length !== 2
      || !isCanonicalUuid(positionals[0])
      || !isCanonicalUuid(positionals[1])
    )
  ) {
    const field = positionals.length === 2 && !isCanonicalUuid(positionals[0])
      ? "pageId"
      : "snapshotId";
    throw usageError(
      "preview.identity_invalid",
      "preview revoke requires one canonical lowercase page UUID and one canonical lowercase snapshot UUID.",
      { field },
    );
  }
  if (verb.positionals == "siteSelector" && positionals.length !== 1) {
    throw usageError(
      "use.selector_missing",
      "use requires exactly one site name or canonical lowercase site UUID.",
      { field: "selector" },
    );
  }
  if (verb.positionals === "environmentSelector" && positionals.length > 1) {
    throw usageError(
      "env.unexpected_argument",
      "env takes at most one environment: 'production', 'local', or an explicit loopback URL.",
      { field: "environmentSelector" },
    );
  }
  checkSinglePageArgument(verb, positionals);
  if (
    verb.metaOptions
    && [metaTitle, metaDescription, metaAuthor, metaDisplayAuthor, metaStructuredDataPerson, metaCardContext,
      own.values.metaPublishAt, own.values.metaShareImage]
      .every(value => value === undefined)
  ) {
    throw usageError(
      "pages.meta_nothing_to_set",
      "pages meta set needs --title, --description, --author, --display-author, --structured-data-person, "
        + "--card-context, --share-image, or any of them.",
      { field: "title" },
    );
  }
  if (verb.positionals === "imageId") {
    if (positionals.length !== 1) throw usageError("media.image_id_invalid", "Name exactly one image UUID.", { field: "imageId" });
    requireImageId(positionals[0]);
  }
  if (verb.positionals === "deploymentId") deploymentOptions(positionals, imageValues);
  if (verb.imageListOptions) imageListOptions(imageValues);
  if (verb.imageDescriptionOptions) imageDescriptionOptions(imageValues);
  if (verb.positionals === "authorHandle" && positionals.length !== 1) {
    throw usageError("authors.handle_missing", `${verb.name} needs exactly one handle, such as jane-doe.`, {
      field: "handle",
    });
  }
  if (verb.authorOptions && !verb.authorSet && authorValues.authorName === undefined) {
    throw usageError("authors.name_missing", "authors add needs --name, the name readers see on the byline.", {
      field: "name",
    });
  }
  if (verb.planHash && planHash === undefined) {
    throw usageError("apply.plan_required", "apply requires --plan with the planHash that 'plan' reported.", {
      field: "planHash",
    });
  }
  if (legalDrafts && !["legal map", "login", "logout", "whoami", "pull", "pages push", "plan", "apply"].includes(verb.name)
    && !(verb.name === VERB_PREVIEW_PAGE && structuredDataGraph)) {
    throw usageError("cli.legal_option", "--legal-drafts applies to legal map, login, logout, whoami, pull, pages push, plan, apply or preview page --structured-data.");
  }
  if (settingsOnly && legalDrafts) {
    throw usageError("cli.legal_option", "--settings-only cannot be combined with --legal-drafts.");
  }
  if (quiet && verb.name === VERB_LOGIN) {
    // The approval URL and user code reach the operator only as progress
    // lines, and the JSON result is serialized only after polling ends — so a
    // silenced login is one nobody can ever approve. Refusing up front beats
    // a guaranteed timeout fifteen minutes later.
    throw usageError(
      "cli.quiet_option",
      "--quiet cannot be used with login: the approval URL and code are printed as progress, "
        + "and the JSON result exists only after the approval completes.",
      { field: "quiet" },
    );
  }
  return applyVerbOptions(verb.name, own.values, {
    mode: "run",
    verb: verb.name,
    // The smallest capability set this verb's requests need — every permission
    // the server resolves for them, not only the ones the verb's writes name.
    // It reaches the exchange so a content push never holds deploy, and a pull
    // never holds delete (TR00645). Two things count beyond the writes
    // (TR00691): reads (nav push lists pages through Content), and re-authorization
    // of server-held state (deploy --production re-checks the promoted
    // candidate's stored settings and navigation against a Design permission).
    // `VERB_CAPABILITIES` below is what the tests pin against the routes each
    // verb actually calls.
    capabilities: deployTarget === DEPLOY_TARGET_RESET_STAGING
      ? [CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS]
      : settingsOnly ? [CAPABILITY_DESIGN] : verb.capabilities,
    // The narrowest site surface the verb applies to (TR00790). `openSession`
    // refuses a verb its site cannot take before any request; `VERB_SURFACES`
    // below is what the tests pin.
    surface: verb.surface,
    surfaceCapabilities: verb.surfaceCapabilities,
    configPath,
    legalDrafts,
    ...(managedStructuredData ? { managedStructuredData } : {}),
    ...structuredDataOptions,
    quiet,
    deployTarget,
    ...(stagingDeploymentId === undefined ? {} : { stagingDeploymentId }),
    allowFailedPreview,
    ...(handoff === undefined ? {} : { handoff }),
    ...(reviewPath === undefined ? {} : { reviewPath }),
    ...(since === undefined ? {} : { since }),
    ...(deliveryUrl === undefined ? {} : { deliveryUrl }),
    ...(propagationWaitSeconds === undefined ? {} : { propagationWaitSeconds }),
    ...(browser === undefined ? {} : { browser }),
    init,
    dryRun,
    ...(settingsOnly ? { settingsOnly } : {}),
    ...(describeMissingImages ? { describeMissingImages } : {}),
    json,
    keyName,
    ...(themeScheme === undefined ? {} : { themeScheme }),
    ...(themeContext === undefined ? {} : { themeContext }),
    ...(outFile === undefined ? {} : { outFile }),
    ...(fromSite ? { fromSite } : {}),
    ...(planHash === undefined ? {} : { planHash }),
    ...(archive ? { archive } : {}),
    ...(legalStarter ? { legalStarter } : {}),
    ...optionValues,
    ...imageValues,
    ...presentOptions({ metaTitle, metaDescription, metaCardContext, metaAuthor, metaDisplayAuthor, metaStructuredDataPerson }),
    ...authorValues,
    positionals: verb.positionals
      ? {
        key: verb.positionals,
        values: positionals,
        scalar: verb.positionals === "fixturePath" || verb.positionals === "metaPagePath"
          || verb.positionals === "deletePagePath" || verb.positionals === "siteSelector" || verb.positionals === "environmentSelector"
          || ["deploymentId", "authorHandle", "imageId", "legalType", "postId", "taskId"].includes(verb.positionals),
      }
      : undefined,
  });
}

function presentOptions(options) {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
}

/** The ids of a social post write. An image is named only when the command gave one, as for a lost answer (TR01659). */
const socialRecovery = ({ post }, { imageFile, linkImageFile }) => ({
  postId: post.id,
  ...(imageFile === undefined ? {} : { imageId: post.imageId }),
  ...(linkImageFile === undefined ? {} : { linkImageId: post.link?.imageId }),
});

/** What each command made that a failed output must not lose: the fields of error.recovery, or nothing. */
const RECOVERIES = Object.freeze({
  [VERB_SOCIAL_SUBMIT]: (result, options) => result.dryRun ? undefined : socialRecovery(result, options),
  [VERB_SOCIAL_UPDATE]: (result, options) => result.dryRun ? undefined : socialRecovery(result, options),
  [VERB_TASKS_ADD]: ({ task }) => ({ taskId: task.id }),
  [VERB_TASKS_START]: ({ task, startToken }) => ({ task, startToken }),
  [VERB_NOTIFY]: ({ remainingToday }) => ({ remainingToday }),
});

/** A message that was sent must not be sent again, so its words differ (TR01660). */
const RECOVERY_WORDS = Object.freeze({
  [VERB_NOTIFY]: "The message was sent. Do not send it again. Only the output of the command failed.",
});

/**
 * Attaches what a finished command made to a failure that came after it, such as an Actions output file that could not
 * be written. Without it the only copy of an id or a start token is lost.
 */
function attachRecovery(error, parsed, result) {
  if (result?.ok !== true) return;
  const { verb, optionFields } = parsed;
  const done = "The command itself worked, and error.recovery has what it made. Only its output failed.";
  const recovery = RECOVERIES[verb]?.(result, optionFields);
  if (recovery !== undefined) error.withRecovery(recovery, RECOVERY_WORDS[verb] ?? done);
  if (verb !== VERB_PREVIEW_PAGE) return;
  // A failed output write after the previews exist must still name every snapshot, never a URL (TR01477).
  if (Array.isArray(result.previews)) {
    error.withPreviewRecoveries(result.previews.map((preview) => ({ siteId: result.siteId, ...preview })));
  } else error.withPreviewRecovery(result);
}

function fileValueBeforeCommand(arguments_, index) {
  const value = arguments_[index + 1];
  if (typeof value !== "string" || value.startsWith("--")) return false;
  // A path named "design" is legal unless the following token makes it the command.
  const next = arguments_[index + 2];
  return value !== "design" || (next !== "--help" && !DESIGN_VERB_NAMES.includes(`design ${next}`));
}

function designCommandIndex(arguments_) {
  if (!Array.isArray(arguments_)) return -1;
  let index = 0;
  // Even an unsupported flag (including --config=path) must result in a read-only usage error.
  while (typeof arguments_[index] === "string" && arguments_[index].startsWith("-")) {
    const option = arguments_[index];
    const hasPath = (option === "--config" || DESIGN_FILE_OPTIONS.has(option)) && fileValueBeforeCommand(arguments_, index);
    index += hasPath ? 2 : 1;
  }
  return arguments_[index] === "design" ? index : -1;
}

function isReadOnlyValidation(arguments_) {
  // `validate` promises not to write even when parsing later rejects its
  // invocation. Detect its only legal command positions without consulting
  // config or environment, so a malformed offline command cannot fall through
  // to the generic GitHub Actions output writer.
  // `validate --site` reads the site and writes the output as `theme resolve` does, including when its usage is
  // refused; every other `validate` stays suppressed (TR01371).
  return Array.isArray(arguments_)
    && (
      arguments_[0] === VERB_VALIDATE
      || (arguments_[0] === "--config" && arguments_[2] === VERB_VALIDATE)
    )
    && (!arguments_.includes("--site") || arguments_.includes("--structured-data"));
}

export async function runCli({
  arguments_ = process.argv.slice(2),
  environment = process.env,
  cwd = process.cwd(),
  stdout = process.stdout,
  stderr = process.stderr,
  handlers = VERB_HANDLERS,
  fetch,
  signal,
  connectTls,
} = {}) {
  // Keep even a design usage error out of the authoring output hooks.
  const designIndex = designCommandIndex(arguments_);
  if (designIndex !== -1) {
    return runDesignCli({
      arguments_: arguments_.slice(designIndex + 1),
      hasGlobalOptions: designIndex > 0,
      cwd,
      stdout,
    });
  }
  let parsed;
  let progress;
  let completed;
  const isReferenceInvocation = Array.isArray(arguments_)
    && (
      arguments_[0] === "help"
      || (arguments_[0] === "--config" && arguments_[2] === "help")
    );
  const isValidationInvocation = isReadOnlyValidation(arguments_);
  try {
    parsed = parseArguments(arguments_);
    if (parsed.mode === "help") {
      stdout.write(HELP);
      return 0;
    }
    if (parsed.mode === "verb_help") {
      const help = verbHelp(parsed.verb);
      stdout.write(parsed.json
        ? `${serializeResult({ ...verbHelpEntry(parsed.verb), help })}\n`
        : help);
      return 0;
    }
    if (parsed.mode === "verb_group_help") {
      stdout.write(verbGroupHelp(parsed.command, parsed.json));
      return 0;
    }
    if (parsed.mode === "version") {
      stdout.write(`${CLI_VERSION}\n`);
      return 0;
    }
    if (parsed.mode === "reference") {
      await assertCliCurrent(environment);
      const result = referenceResult(parsed);
      stdout.write(parsed.json ? `${serializeResult(result)}\n` : formatReferenceResult(result));
      return 0;
    }
    if (VERSION_GATED_OFFLINE_VERBS.includes(parsed.verb)) {
      await assertCliCurrent(environment);
    }
    // Own properties only: a verb name must never resolve through the
    // prototype chain to something like `constructor`.
    const handler = Object.hasOwn(handlers, parsed.verb) ? handlers[parsed.verb] : undefined;
    if (typeof handler !== "function") {
      throw usageError("cli.unsupported_verb", `No handler is registered for '${parsed.verb}'.`);
    }
    progress = createProgressReporter({
      stream: stderr,
      interactive: stderr.isTTY === true && environment.TERM !== "dumb",
      quiet: parsed.quiet,
    });
    const result = await handler(Object.freeze({
      verb: parsed.verb,
      cwd,
      environment,
      configPath: parsed.configPath,
      legalDrafts: parsed.legalDrafts,
      ...Object.fromEntries(["managedStructuredData", "structuredDataFile", "structuredDataTarget", "structuredDataGraph",
        "placeAnswersFile", "placeInteractive", "patchRevision"]
        .filter((field) => parsed[field] !== undefined).map((field) => [field, parsed[field]])),
      ...(parsed.placeInteractive ? { promptOutput: stderr } : {}),
      deployTarget: parsed.deployTarget,
      ...parsed.optionFields,
      ...(parsed.stagingDeploymentId === undefined ? {} : { stagingDeploymentId: parsed.stagingDeploymentId }),
      allowFailedPreview: parsed.allowFailedPreview,
      ...(parsed.handoff === undefined ? {} : { handoff: parsed.handoff }),
      ...(parsed.reviewPath === undefined ? {} : { reviewPath: parsed.reviewPath }),
      ...(parsed.since === undefined ? {} : { since: parsed.since }),
      init: parsed.init,
      quiet: parsed.quiet,
      dryRun: parsed.dryRun,
      ...(parsed.settingsOnly ? { settingsOnly: true } : {}),
      ...(parsed.describeMissingImages ? { describeMissingImages: true } : {}),
      ...(parsed.legalStarter ? { legalStarter: true } : {}),
      keyName: parsed.keyName,
      ...(parsed.archive ? { archive: true } : {}),
      ...Object.fromEntries([LINK_OPTION_FIELDS, ANALYTICS_OPTION_FIELDS].flatMap(Object.values).filter((field) => parsed[field] !== undefined).map((field) => [field, parsed[field]])),
      // Only when given, like the other optional fields, so each verb keeps its default (TR00925).
      ...presentOptions({
        themeScheme: parsed.themeScheme,
        themeContext: parsed.themeContext,
        outFile: parsed.outFile,
        fromSite: parsed.fromSite,
        planHash: parsed.planHash,
        deliveryUrl: parsed.deliveryUrl,
        propagationWaitSeconds: parsed.propagationWaitSeconds,
        browser: parsed.browser,
        metaTitle: parsed.metaTitle,
        metaDescription: parsed.metaDescription,
        metaCardContext: parsed.metaCardContext,
        metaAuthor: parsed.metaAuthor,
        metaDisplayAuthor: parsed.metaDisplayAuthor,
        metaStructuredDataPerson: parsed.metaStructuredDataPerson,
      }),
      ...Object.fromEntries(AUTHOR_INVOCATION_FIELDS.filter((field) => parsed[field] !== undefined).map((field) => [field, parsed[field]])),
      ...Object.fromEntries(["pageSize", "pageToken", "missingDescription", "descriptionQuery", "imageDescription", "clearDescription", "expectedRevision", "onlyIfMissing"]
        .filter((field) => parsed[field] !== undefined).map((field) => [field, parsed[field]])),
      capabilities: parsed.capabilities,
      surface: parsed.surface,
      surfaceCapabilities: parsed.surfaceCapabilities,
      // Positionals land under the verb's own seam name (paths for media
      // upload, pagePaths for approve) and only when some were given, so a
      // bare invocation keeps each verb's documented default behavior.
      ...(parsed.positionals && parsed.positionals.values.length > 0
        ? {
          [parsed.positionals.key]: parsed.positionals.scalar
            ? parsed.positionals.values[0]
            : parsed.positionals.values,
        }
        : {}),
      // `endWait` lets a wait say it is over while the verb goes on (staging checks).
      onProgress: Object.assign((message, event) => progress.report(message, event), {
        endWait: () => progress.endWait(),
      }),
      fetch,
      signal,
      // The seam the local-certificate probe dials through; a test points it at a loopback server (TR01477).
      ...(connectTls === undefined ? {} : { connectTls }),
    }));
    completed = result;
    progress.stop();
    const maximumResultBytes = parsed.structuredDataGraph ? LIMITS.graphPreviewOutputBytes : LIMITS.githubOutputBytes;
    const json = serializeResult(result, maximumResultBytes);
    if (!isValidationInvocation && environment.GITHUB_OUTPUT) {
      await writeGithubActionsOutput(environment.GITHUB_OUTPUT, result);
    }
    // The table is this verb's default view; --json asks for the contract. A failure is always the JSON result.
    const formatText = TEXT_FORMATTERS[parsed.verb];
    stdout.write(formatText !== undefined && !parsed.json ? formatText(result) : `${json}\n`);
    // A command over several pages reports each one and fails when any was refused (TR01623).
    return Number(result.ok === false);
  } catch (unknownError) {
    progress?.stop();
    if (parsed?.managedStructuredData && unknownError instanceof ApiError
      && unknownError.refusalKind() === REFUSAL_CREDENTIAL_REJECTED) {
      stderr.write(`Run '${CLI_BINARY_NAME} ${VERB_LOGIN} --managed-structured-data' again to renew this grant.\n`);
    }
    if (parsed?.legalDrafts && unknownError instanceof ApiError
      && unknownError.refusalKind() === REFUSAL_CREDENTIAL_REJECTED) {
      stderr.write(`The legal draft grant was rejected. Run '${CLI_BINARY_NAME} ${VERB_LOGIN} --legal-drafts' again.\n`);
    }
    const error = asSiteAuthoringError(unknownError);
    attachRecovery(error, parsed, completed);
    const result = failureResult(error);
    stdout.write(`${serializeResult(result)}\n`);
    stderr.write(`${humanFailure(error)}\n`);
    if (!isValidationInvocation && environment.GITHUB_OUTPUT && !isReferenceInvocation) {
      try {
        await writeGithubActionsOutput(environment.GITHUB_OUTPUT, result);
      } catch (outputError) {
        stderr.write(`${humanFailure(asSiteAuthoringError(outputError))}\n`);
      }
    }
    return error.exitCode;
  }
}
