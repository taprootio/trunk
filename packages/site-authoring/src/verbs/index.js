import {
  VERB_APPLY,
  VERB_APPROVE,
  VERB_AUTHORS_ADD,
  VERB_AUTHORS_DELETE,
  VERB_AUTHORS_LIST,
  VERB_AUTHORS_SET,
  VERB_DELIVERY_CHECK,
  VERB_DEPLOY,
  VERB_CHANGELOG,
  VERB_ENV,
  VERB_FOOTER_PUSH,
  VERB_FORMS_PULL,
  VERB_FORMS_PUSH,
  VERB_FORMS_VALIDATE,
  VERB_HEALTH,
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
  VERB_SCHEDULE_CANCEL,
  VERB_SCHEDULE_DEFAULTS,
  VERB_SCHEDULE_LIST,
  VERB_SCHEDULE_SET,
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
  VERB_LEGAL_MAP,
  VERB_DEPLOYMENTS_SHOW,
  VERB_STAGING_REVIEW,
  VERB_STATUS,
  VERB_THEME_PUSH,
  VERB_THEME_RESOLVE,
  VERB_USE,
  VERB_VALIDATE,
  VERB_WHOAMI,
} from "../constants.js";
import { scheduleCancel, scheduleDefaults, scheduleList, scheduleSet } from "./schedule.js";
import { approve } from "./approve.js";
import { authorsAdd, authorsDelete, authorsList, authorsSet } from "./authors.js";
import { changelog } from "./changelog.js";
import { deliveryCheck } from "./delivery-check.js";
import { deploy } from "./deploy.js";
import { env } from "./env.js";
import { footerPush } from "./footer-push.js";
import { formsPull } from "./forms-pull.js";
import { formsPush } from "./forms-push.js";
import { formsValidate } from "./forms-validate.js";
import { health } from "./health.js";
import { analyticsSummary } from "./analytics-summary.js";
import { linkBuild } from "./link-build.js";
import { login } from "./login.js";
import { logout } from "./logout.js";
import { marketingPull } from "./marketing-pull.js";
import { marketingPush } from "./marketing-push.js";
import { mediaUpload } from "./media-upload.js";
import { mediaImagesDescribe, mediaImagesGet, mediaImagesList } from "./media-images.js";
import { navPush } from "./nav-push.js";
import { pagesBlocksPull } from "./pages-blocks-pull.js";
import { pagesDelete } from "./pages-delete.js";
import { pagesMetaSet } from "./pages-meta-set.js";
import { pagesPush } from "./pages-push.js";
import { placesCategoryClear, placesCategoryList, placesCategorySet, placesSearch, placesSelect } from "./places.js";
import { apply, plan } from "./plan.js";
import { previewPage } from "./preview-page.js";
import { previewRevoke } from "./preview-revoke.js";
import { pull } from "./pull.js";
import { redirectsCheck } from "./redirects-check.js";
import { redirectsPull } from "./redirects-pull.js";
import { redirectsPush } from "./redirects-push.js";
import { sites } from "./sites.js";
import { legalMap } from "./legal-map.js";
import { deploymentsShow } from "./deployments-show.js";
import { stagingReview } from "./staging-review.js";
import { notify } from "./notify.js";
import { socialCancel, socialList, socialShow, socialStatus, socialSubmit, socialUpdate } from "./social.js";
import { status } from "./status.js";
import {
  tasksAdd,
  tasksComplete,
  tasksDelete,
  tasksList,
  tasksPause,
  tasksPostpone,
  tasksResume,
  tasksShow,
  tasksStart,
  tasksUpdate,
} from "./tasks.js";
import { legalFacts, legalNew } from "./legal.js";
import { structuredDataCommand } from "./structured-data.js";
import { themePush } from "./theme-push.js";
import { themeResolve } from "./theme-resolve.js";
import { use } from "./use.js";
import { validateFixture } from "./validate.js";
import { whoami } from "./whoami.js";

/**
 * The verb seam.
 *
 * `cli.js` parses the command line, decides nothing about what a verb means,
 * and calls exactly one handler from this table with a single frozen
 * invocation object:
 *
 * ```
 * {
 *   verb,          // the canonical verb name, e.g. "pages push"
 *   cwd,           // directory configuration discovery starts from
 *   environment,   // the process environment: TAPROOT_SITE_KEY, and the HOME /
 *                  //   XDG_CONFIG_HOME that locate the stored credential
 *   configPath,    // an explicit --config path, or undefined
 *   deployTarget,  // "staging" | "production" for `deploy`, else undefined
 *   quiet,         // --quiet; suppresses progress, never the JSON result
 *   keyName,       // --name; `login` only, undefined everywhere else
 *   planHash,      // --plan; `apply` only: the plan it may run
 *   archive,       // --archive; `marketing push` only: archive a record the file leaves out
 *   linkPath, linkSource, linkCampaign, linkPlacement, linkDomain,
 *                  // --path, --source, --campaign, --placement, --domain; `link build` only
 *   onProgress,    // human progress sink (stderr, or a no-op when quiet)
 *   fetch,         // injectable fetch, for tests
 *   signal,        // optional AbortSignal
 * }
 * ```
 *
 * Two verbs are credential-free but not config-free. `login` and `logout`
 * manage the stored credential rather than using one, so they read the
 * configuration (for the site id and the reviewed API origin) and never require
 * `TAPROOT_SITE_KEY`.
 *
 * Verbs that take positional arguments receive them under their own
 * seam name, and only when some were given — a bare invocation keeps each
 * verb's documented default:
 *
 * ```
 * {
 *   fixturePath,   // validate: one offline authoring-fixture directory
 *   imageId,       // media images get/describe: site-owned library image UUID
 *   pageSize, pageToken, missingDescription, descriptionQuery, // media images list
 *   imageDescription, clearDescription, expectedRevision, onlyIfMissing, // media images describe
 *   paths,         // media upload: files and/or directories to upload;
 *                  //   with none, the workspace's media/ directory is walked
 *   formKeys,      // forms validate / push: narrow to these form keys;
 *                  //   with none, every file under forms/
 *   placeQuery,    // places search: the words of the query
 *   placeSelection, // places select: [googlePlaceId, sessionToken]
 *   placeCategory, // places category set: [placeId, category]
 *   placeId,       // places category clear: [placeId]
 *   pagePaths,     // approve: narrow to these page paths; with none, every
 *                  //   draft the workspace manifest tracks is staged
 *   authorHandle,  // authors add / set / delete: the handle of the site author
 *   deletePagePath, // pages delete: the one tracked page to delete
 *   pageId,        // preview page: the one persisted draft UUID to render
 *   previewIds,    // preview revoke: [page UUID, snapshot UUID]
 *   postId,        // social show / update / cancel: one post
 *   taskId,        // tasks show / update / start / complete / postpone / pause / resume / delete: one task
 * }
 * ```
 *
 * A handler resolves with the machine-readable result object that reaches
 * stdout, or throws a `SiteAuthoringError`.
 *
 * Handlers also accept a few optional keys `cli.js` does not set. They are the
 * seams tests inject through, and the shape a programmatic caller fills in:
 *
 * ```
 * {
 *   client,                 // a prebuilt SiteApiClient, bypassing construction
 *   sleep, now,             // deterministic clocks for the bounded polls
 *   content,                // the src/content/ module (pages push)
 *   stagedPageIds,          // deploy --staging: an explicit candidate; refused
 *   selectedSettingsTypes,  //   outright for --production, which promotes a
 *   includeNavigation,      //   staging deployment and nothing else
 *   stagingDeploymentId,    // deploy --production: promote this one
 * }
 * ```
 *
 * Every optional key defaults to the safe reading when absent: no raw HTML, the
 * workspace's own directories, and the whole approved candidate.
 */
export const VERB_HANDLERS = Object.freeze({
  [VERB_VALIDATE]: validateFixture,
  [VERB_NOTIFY]: notify,
  [VERB_SOCIAL_CANCEL]: socialCancel,
  [VERB_SOCIAL_LIST]: socialList,
  [VERB_SOCIAL_SHOW]: socialShow,
  [VERB_SOCIAL_STATUS]: socialStatus,
  [VERB_SOCIAL_SUBMIT]: socialSubmit,
  [VERB_SOCIAL_UPDATE]: socialUpdate,
  [VERB_TASKS_ADD]: tasksAdd,
  [VERB_TASKS_COMPLETE]: tasksComplete,
  [VERB_TASKS_DELETE]: tasksDelete,
  [VERB_TASKS_LIST]: tasksList,
  [VERB_TASKS_PAUSE]: tasksPause,
  [VERB_TASKS_POSTPONE]: tasksPostpone,
  [VERB_TASKS_RESUME]: tasksResume,
  [VERB_TASKS_SHOW]: tasksShow,
  [VERB_TASKS_START]: tasksStart,
  [VERB_TASKS_UPDATE]: tasksUpdate,
  [VERB_LOGIN]: login,
  [VERB_LOGOUT]: logout,
  [VERB_PULL]: pull,
  [VERB_PAGES_PUSH]: pagesPush,
  [VERB_PAGES_META_SET]: pagesMetaSet,
  [VERB_LEGAL_FACTS]: legalFacts,
  [VERB_LEGAL_NEW]: legalNew,
  [VERB_PAGES_BLOCKS_PULL]: pagesBlocksPull,
  [VERB_PAGES_DELETE]: pagesDelete,
  [VERB_AUTHORS_LIST]: authorsList,
  [VERB_AUTHORS_ADD]: authorsAdd,
  [VERB_AUTHORS_DELETE]: authorsDelete,
  [VERB_AUTHORS_SET]: authorsSet,
  [VERB_NAV_PUSH]: navPush,
  [VERB_PLAN]: plan,
  [VERB_PLACES_SEARCH]: placesSearch,
  [VERB_PLACES_SELECT]: placesSelect,
  [VERB_PLACES_STRUCTURED_DATA_GET]: structuredDataCommand,
  [VERB_PLACES_STRUCTURED_DATA_SET]: structuredDataCommand,
  [VERB_PLACES_STRUCTURED_DATA_CLEAR]: structuredDataCommand,
  [VERB_PAGES_STRUCTURED_DATA_GET]: structuredDataCommand,
  [VERB_PAGES_STRUCTURED_DATA_SET]: structuredDataCommand,
  [VERB_PAGES_STRUCTURED_DATA_CLEAR]: structuredDataCommand,
  [VERB_PLACES_CATEGORY_SET]: placesCategorySet,
  [VERB_PLACES_CATEGORY_CLEAR]: placesCategoryClear,
  [VERB_PLACES_CATEGORY_LIST]: placesCategoryList,
  [VERB_APPLY]: apply,
  [VERB_REDIRECTS_CHECK]: redirectsCheck,
  [VERB_REDIRECTS_PULL]: redirectsPull,
  [VERB_REDIRECTS_PUSH]: redirectsPush,
  [VERB_THEME_PUSH]: themePush,
  [VERB_THEME_RESOLVE]: themeResolve,
  [VERB_FOOTER_PUSH]: footerPush,
  [VERB_FORMS_PULL]: formsPull,
  [VERB_FORMS_PUSH]: formsPush,
  [VERB_FORMS_VALIDATE]: formsValidate,
  [VERB_MARKETING_PULL]: marketingPull,
  [VERB_MARKETING_PUSH]: marketingPush,
  [VERB_LINK_BUILD]: linkBuild,
  [VERB_ANALYTICS_SUMMARY]: analyticsSummary,
  [VERB_MEDIA_UPLOAD]: mediaUpload,
  [VERB_MEDIA_IMAGES_LIST]: mediaImagesList,
  [VERB_MEDIA_IMAGES_GET]: mediaImagesGet,
  [VERB_MEDIA_IMAGES_DESCRIBE]: mediaImagesDescribe,
  [VERB_APPROVE]: approve,
  [VERB_SCHEDULE_LIST]: scheduleList,
  [VERB_SCHEDULE_SET]: scheduleSet,
  [VERB_SCHEDULE_CANCEL]: scheduleCancel,
  [VERB_SCHEDULE_DEFAULTS]: scheduleDefaults,
  [VERB_DEPLOY]: deploy,
  [VERB_PREVIEW_PAGE]: previewPage,
  [VERB_PREVIEW_REVOKE]: previewRevoke,
  [VERB_SITES]: sites,
  [VERB_USE]: use,
  [VERB_WHOAMI]: whoami,
  [VERB_ENV]: env,
  [VERB_CHANGELOG]: changelog,
  [VERB_STATUS]: status,
  [VERB_DELIVERY_CHECK]: deliveryCheck,
  [VERB_LEGAL_MAP]: legalMap,
  [VERB_DEPLOYMENTS_SHOW]: deploymentsShow,
  [VERB_STAGING_REVIEW]: stagingReview,
  [VERB_HEALTH]: health,
});
