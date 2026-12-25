import { createHash } from "node:crypto";

import { appearanceImageIds } from "../appearance-contract.js";
import { ARTWORK_LIBRARY_FIELD, artworkLibraryImageIds } from "../_shared/artwork.js";
import { footerImageIds } from "../footer-contract.js";
import { SETTINGS_TYPE_BRAND, SETTINGS_TYPE_SITE_HEADER, SETTINGS_TYPE_TAPROOT_STYLES } from "../settings-catalog.js";
import {
  getNavigation,
  getPage,
  PAGE_STATUS_DRAFT,
  IMAGE_PROCESSING_STATE_COMPLETE,
  IMAGE_TYPE_PNG,
  IMAGE_TYPE_WEBP,
  listSiteImages,
  isGonePage,
  listSitePages,
  listVideos,
  withRefusalGuidance,
} from "../api.js";
import {
  LIMITS,
  PLAN_HASH,
  VERB_APPLY,
  VERB_FOOTER_PUSH,
  VERB_MEDIA_UPLOAD,
  VERB_NAV_PUSH,
  VERB_PAGES_PUSH,
  VERB_PLAN,
  VERB_THEME_PUSH,
} from "../constants.js";
import { sharedThemeContextNames } from "../content/free-form-sections.js";
import { SiteAuthoringError } from "../errors.js";
import { computeFooterContentHash, computeFooterDraftHash, stableJson } from "../footer-draft-hash.js";
import { FOOTER_SETTINGS_FILE } from "../footer-workspace.js";
import { workspaceFormKeys } from "../forms-workspace.js";
import { appendReusablePlacementReport, checkLiveReusablePlacements } from "../reusable-placements.js";
import { appendSurfaceWarnings, plannedSurfaceWarnings } from "../surface-reference-warnings.js";
import { preflightArticleEndWrites } from "../page-article-end.js";
import { publishingPageProblems, reportSchedulesToCancel } from "../page-schedules-api.js";
import { preflightPageTagWrites } from "../page-tag-writes.js";
import { liveFormIndexReader } from "../form-references.js";
import { preflightFolderCardContexts, preflightPagePresentationWrites } from "../page-form-presentation.js";
import { latestPostsTagProblems } from "../latest-posts-tags.js";
import { reusableWorkspaceReport } from "../reusable-blocks.js";
import { CHECK_AREA, appendAll, collectProblems, omittedAreas, omittedProblemDigest, problemTotal, problemsError, problemsOf, problemsWithinBudget, withFullProblems, withinByteBudget } from "../problems.js";
import { openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { IMAGE_IDENTIFIER, usedImageIds } from "../typed-pages.js";
import { checkWorkspace } from "../workspace-check.js";
import { enforceWorkspaceReads, ledgerDigest, recordWorkspaceReads } from "../workspace-ledger.js";
import {
  PAGE_SOURCE_EXTENSIONS,
  NAVIGATION_FILE_NAME,
  PAGES_DIRECTORY,
  readManifest,
  readMediaManifest,
  walkWorkspaceFiles,
} from "../workspace.js";
import { preflightFooterAuthoringV3 } from "../authoring-v3.js";
import { footerPush } from "./footer-push.js";
import { planLegalMap } from "./legal-map.js";
import { mediaUpload, pendingMediaFiles } from "./media-upload.js";
import { navigationMovedRefusal, requireNavigationBaseline } from "../navigation-workspace.js";
import { navPush, validateNavigationWorkspaceDocument } from "./nav-push.js";
import {
  liveAuthorsRefresher,
  pageCompatibilityRefusal,
  pagesPush,
  placedFormProblems,
  placedVideoProblems,
  planPages,
  plannedPageItem,
  plannedPageWriteIdentity,
  staleGeneratedSourcesField,
  structuredDataWriteProblems,
} from "./pages-push.js";
import { comparePresentation, preflightPresentationAuthoringV3, presentationMovedRefusal, presentationPullRequired, themePush } from "./theme-push.js";

/**
 * `plan` and `apply` — the whole workspace at once (TR00823).
 *
 * `plan` checks everything a push would check, offline and then against the
 * live site, and orders what is left to send: media the pages reference, then
 * pages, then the footer (theme push refuses while footer content is unsaved),
 * then the theme, then navigation. It writes nothing. `apply --plan <hash>`
 * runs that plan's steps through the ordinary verbs, refusing when the
 * workspace or the site moved since the plan was made.
 *
 * The workspace side of that is the read ledger: everything the plan read is
 * recorded and hashed into the plan, and while the steps run, any workspace
 * read that differs from the plan's, or that the plan never made, stops the
 * step before it writes. What lives on the site and has no server-side fence
 * (page revisions, the navigation tree) is checked against the plan by the
 * steps themselves; the theme and footer saves are fenced by the server.
 *
 * Nothing here is atomic across steps. Each verb keeps its own guards and its
 * own recovery — a page's manifest entry is written as soon as it is sent, a
 * theme save whose answer was lost is replayed — so after a failure the next
 * `plan` shows what is left and finished steps read as nothing to do. Approval,
 * staging, and production stay separate commands.
 */

export const PLAN_STEP = Object.freeze({
  media: VERB_MEDIA_UPLOAD,
  pages: VERB_PAGES_PUSH,
  footer: VERB_FOOTER_PUSH,
  theme: VERB_THEME_PUSH,
  navigation: VERB_NAV_PUSH,
});
const STEP_AREAS = Object.freeze({
  [PLAN_STEP.media]: CHECK_AREA.media,
  [PLAN_STEP.pages]: CHECK_AREA.pages,
  [PLAN_STEP.footer]: CHECK_AREA.footer,
  [PLAN_STEP.theme]: CHECK_AREA.presentation,
  [PLAN_STEP.navigation]: CHECK_AREA.navigation,
});
const STEP_REASONS = Object.freeze({
  [PLAN_STEP.media]: "Pages resolve their media references against the uploads this step records.",
  [PLAN_STEP.pages]: "Navigation and the footer can point only at pages the site already holds.",
  [PLAN_STEP.footer]: "theme push refuses while the footer document carries unsaved content.",
  [PLAN_STEP.theme]: "The theme saves the footer context with the rest of the presentation.",
  [PLAN_STEP.navigation]: "Navigation replaces the whole tree, so it goes last, once its targets exist.",
});
const READY = "ready";
const BLOCKED = "blocked";
const NOTHING_TO_DO = "nothing to do";
const PLANNED_AREAS = new Set([CHECK_AREA.presentation, CHECK_AREA.footer, CHECK_AREA.navigation]);
// Stands in for an image `media upload` has not sent yet, so a page that
// references it is still checked in full. One id per file, so checks that
// compare images (a cover the page must use) still tell two pending files
// apart. Never sent: apply uploads first, and pages push resolves against the
// real record.
function pendingImageId(file) {
  const hex = createHash("sha256").update(`pending image:${file}`, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
// What each list in the report may take of the result's 64 KiB, so a plan of
// any size serializes; counts are always complete and the hash covers the
// whole plan. The problems get what is left.
const PAGE_ITEMS_BYTES = 16 * 1024;
// The most image ids one library read accepts.
const IMAGE_IDS_PER_READ = 100;
const MEDIA_ITEMS_BYTES = 8 * 1024;
const DIFFERENCES_BYTES = 8 * 1024;
// Room for the envelope successResult adds and the problem-count fields.
const RESULT_ENVELOPE_BYTES = 4 * 1024;

/**
 * What the site holds of each image, read by id in the batches one read accepts. `types` collects each image's type
 * for a caller that judges format.
 */
async function readImageStates(client, siteId, ids, types = new Map(), { libraryOnly = false } = {}) {
  const unique = [...new Set(ids)];
  const states = new Map();
  for (let start = 0; start < unique.length; start += IMAGE_IDS_PER_READ) {
    const imageIds = unique.slice(start, start + IMAGE_IDS_PER_READ);
    for (const image of (await listSiteImages(client, siteId, {}, { imageIds, libraryOnly })).images) {
      states.set(image.imageId, image.processingState);
      types.set(image.imageId, image.imageType);
    }
  }
  return states;
}

function settingsImageMissing(imageId, where) {
  return new SiteAuthoringError(
    "plan.image_missing",
    `${where} name image ${imageId}, which the site does not hold processed (it was deleted, failed, or belongs `
      + "elsewhere), so the save would be refused. Upload the image again with media upload and use the new id.",
    { field: imageId },
  );
}

function reportedWithin(values, budget) {
  const items = withinByteBudget(values, budget);
  return { items, truncated: items.length < values.length };
}

function differencesWithin(differences) {
  const shown = reportedWithin(differences, DIFFERENCES_BYTES);
  return { differences: shown.items, ...(shown.truncated ? { differencesTruncated: true } : {}) };
}

function step(name, status, detail = {}) {
  return { step: name, status, reason: STEP_REASONS[name], ...detail };
}

function stepStatus(problems, name, changed) {
  if (problems.some((problem) => problem.area === STEP_AREAS[name]) || omittedAreas(problems).has(STEP_AREAS[name])) return BLOCKED;
  return changed ? READY : NOTHING_TO_DO;
}

async function checkPlanArtworkImages(client, siteId, style, imageStates, imageTypes, problems) {
  // The save refuses a library image that is not PNG or WebP, or one that is not a library image at all (a video
  // poster), after pages and footer may already be written. The by-id read above returns posters too, so a
  // library-only read tells the two apart.
  const artworkIds = artworkLibraryImageIds(style[ARTWORK_LIBRARY_FIELD]);
  const libraryIds = new Set((await readImageStates(client, siteId, artworkIds, new Map(), { libraryOnly: true })).keys());
  for (const imageId of artworkIds) {
    const type = imageTypes.get(imageId);
    // An id the site does not hold at all is reported as missing above.
    const foreign = imageStates.has(imageId) && !libraryIds.has(imageId);
    if (!foreign && (type === undefined || type === "" || type === IMAGE_TYPE_PNG || type === IMAGE_TYPE_WEBP)) continue;
    appendAll(problems, problemsOf(new SiteAuthoringError(
      "theme.artwork_file_invalid",
      `Artwork library image ${imageId} is ${foreign ? "not one of the site's library images" : "not PNG or WebP"}, so the save `
        + "would be refused. Upload a PNG or WebP image with media upload and name that one.",
      { field: `taproot-styles.${ARTWORK_LIBRARY_FIELD}` },
    ), { area: CHECK_AREA.presentation }));
  }
}

function checkPlanFooterConcurrency(liveFooterDraftHash, expectedDraftHash, problems) {
  if (liveFooterDraftHash !== undefined && liveFooterDraftHash !== expectedDraftHash) {
    appendAll(problems, problemsOf(new SiteAuthoringError(
      "footer.concurrent_modification",
      "The footer changed on the site after this workspace was pulled, so footer push would be refused. Pull, "
        + "reconcile the footer document, and plan again.",
      { field: "expectedFooterDraftHash" },
    ), { area: CHECK_AREA.footer, file: FOOTER_SETTINGS_FILE }));
  }
}

async function checkPlanFooter(presentation, theme, manifest, session, problems) {
  // Compared as written, the way theme push's own guard compares it.
  const workspaceFooter = presentation?.publishing.footerSettings;
  const footerChanged = workspaceFooter !== undefined
    && computeFooterContentHash(workspaceFooter) !== manifest.footer?.expectedContentHash;
  const liveFooterDraftHash = theme === undefined
    ? undefined
    : computeFooterDraftHash(theme.current.sitePublishingPreferences?.footerSettings ?? {});
  if (footerChanged) {
    checkPlanFooterConcurrency(liveFooterDraftHash, manifest.footer?.expectedDraftHash, problems);
    await collectProblems(problems, { area: CHECK_AREA.footer, file: FOOTER_SETTINGS_FILE }, () =>
      preflightFooterAuthoringV3(session.client, session.siteId, {
        proposed: workspaceFooter, current: theme?.currentFooter, footer: manifest.footer, field: FOOTER_SETTINGS_FILE,
      }));
  }
  return { workspaceFooter, footerChanged, liveFooterDraftHash };
}

async function readPlanPresentation({ client, siteId, presentation, manifest, surface, plannedPages, workspaceDir, onProgress, problems }) {
  onProgress("Reading the site's presentation.");
  let theme;
  if (presentation !== undefined) {
    // A name the site's library lacks blocks the theme step; it must not end the report.
    const artworkProblems = [];
    theme = await comparePresentation(client, siteId, presentation, manifest, surface, {
      onProgress, plannedPages, workspaceDir, artworkProblems,
    });
    for (const refusal of artworkProblems) appendAll(problems, problemsOf(refusal, { area: CHECK_AREA.presentation }));
    await collectProblems(problems, { area: CHECK_AREA.presentation }, () =>
      preflightPresentationAuthoringV3(client, siteId, theme));
    await reusableWorkspaceReport(presentation.reusableBlocks, presentation.style, theme.reusableTargets, onProgress);
    // Only a theme step that would run can be refused.
    if (theme.changed && theme.baseline === undefined) {
      appendAll(problems, problemsOf(presentationPullRequired(), { area: CHECK_AREA.presentation }));
    } else if (theme.changed && theme.stale && !theme.replaying) {
      appendAll(problems, problemsOf(presentationMovedRefusal(theme), { area: CHECK_AREA.presentation }));
    }
  }
  return theme;
}

/**
 * Everything `plan` decides, read-only. The hash covers what each step would
 * send and the live state it would be sent against, so `apply` can tell a
 * plan that still describes the workspace and the site from one that does not.
 */
async function preflight(session, invocation) {
  const { client, config, siteId, onProgress } = session;
  const workspaceDir = config.workspaceDir;
  const manifest = await readManifest(workspaceDir, siteId);
  if (manifest.settingsOnly === true) {
    throw new SiteAuthoringError(
      "plan.pull_required",
      "Run a full 'taproot-site pull' before planning changes to pages and navigation.",
      { field: "settingsOnly", exitCode: 2 },
    );
  }
  if (manifest.authoringSurface !== undefined) {
    throw new SiteAuthoringError(
      "plan.surface_unsupported",
      "plan covers a standard site's pages, media, footer, theme, and navigation. A Docs site's workspace holds "
        + "its settings only: run 'taproot-site theme push --dry-run' and 'footer push' instead.",
      { field: "authoringSurface", exitCode: 2 },
    );
  }
  const mediaManifest = await readMediaManifest(workspaceDir, siteId);
  const problems = [];

  return await withRefusalGuidance(onProgress, "plan", async () => {
    onProgress("Listing the site's pages.");
    const { pages: livePages, truncated } = await listSitePages(client, siteId, { onProgress });
    if (truncated) {
      throw new SiteAuthoringError(
        "pages.live_list_truncated",
        "The site has more pages than this CLI can enumerate, so an update cannot be told from a create.",
        { field: "pages" },
      );
    }
    const live = livePages.filter((summary) => !isGonePage(summary));
    const liveResourceIds = new Set(live.map((summary) => summary.resourceId).filter(Boolean));

    // The shared checks for the presentation, footer, and navigation; pages
    // are checked against the site below, and redirects and forms are left to
    // their own pushes. Navigation targets are judged against the site's
    // pages, as nav push judges them; the footer against the pull's, as
    // footer push does, less any the site has deleted since.
    onProgress("Checking the workspace.");
    const offline = await checkWorkspace({
      workspaceDir,
      siteId,
      manifest,
      mediaManifest,
      binding: {
        resourceIds: new Set(
          manifest.pages.map((entry) => entry?.resourceId).filter((value) => liveResourceIds.has(value)),
        ),
        navigationPages: {
          pageIds: new Set(live.map((summary) => summary.pageId)),
          resourceIds: liveResourceIds,
        },
      },
      content: invocation.content,
      areas: PLANNED_AREAS,
      deferReusableTargets: true,
      // The site's own library and uses count: comparePresentation judges artwork references below.
      deferArtworkReferences: true,
      onProgress,
    });
    appendAll(problems, offline.problems);

    // What the site holds of every image this plan depends on, read by id so a
    // large library cannot hide one: the recorded uploads, and the images the
    // appearance and footer settings name.
    onProgress("Reading the images this workspace uses, and finding media that has not been uploaded.");
    const presentation = offline.presentation;
    const appearanceImages = presentation === undefined ? [] : appearanceImageIds({
      [SETTINGS_TYPE_TAPROOT_STYLES]: presentation.style,
      [SETTINGS_TYPE_BRAND]: presentation.brand,
      [SETTINGS_TYPE_SITE_HEADER]: presentation.header,
    });
    const footerImages = offline.footer === undefined ? [] : footerImageIds(offline.footer.footerSettings);
    const imageTypes = new Map();
    const imageStates = await readImageStates(client, siteId, [
      // The read refuses an id that is not one; such an entry reads as not held.
      ...Object.values(mediaManifest.media).map((entry) => entry?.imageId)
        .filter((value) => typeof value === "string" && IMAGE_IDENTIFIER.test(value)),
      ...appearanceImages,
      ...footerImages,
    ], imageTypes);
    const videos = Object.values(mediaManifest.videos ?? {})
        .some((entry) => typeof entry?.videoId === "string" && entry.pendingConfirm !== true)
      ? await listVideos(client, siteId)
      : { videos: [], truncated: false };
    const media = await collectProblems(problems, { area: CHECK_AREA.media }, async () =>
      await pendingMediaFiles(workspaceDir, mediaManifest, { imageStates, videos }));
    appendAll(problems, media?.problems ?? []);
    const pendingMedia = media?.files ?? [];
    const plannedMedia = {
      ...mediaManifest,
      media: {
        ...mediaManifest.media,
        // Only an image can be a page's image reference; a video stays unresolved.
        ...Object.fromEntries(pendingMedia.filter(({ kind }) => kind === "image").map(({ file, width, height }) => [file, {
          imageId: pendingImageId(file),
          src: "",
          urls: [],
          width,
          height,
          alt: mediaManifest.media[file]?.alt ?? "",
        }])),
      },
    };

    const readEditablePage = (target) => getPage(client, target.pageId, target.hasDraft ? PAGE_STATUS_DRAFT : target.status);
    const readFormIndex = liveFormIndexReader(client, siteId);
    const pages = await planPages({
      workspaceDir,
      siteId,
      manifest,
      mediaManifest: plannedMedia,
      content: invocation.content,
      files: await walkWorkspaceFiles(workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS),
      livePages,
      online: true,
      legalDrafts: session.legalDrafts === true,
      platformLegalSite: session.legalDraftPlatformSite === true,
      readLegalPage: readEditablePage,
      readFormPresentationPage: readEditablePage,
      readFormIndex,
      // Asked of the site but never written down: `plan` leaves the workspace as it found it.
      refreshAuthors: liveAuthorsRefresher({ client, workspaceDir, siteId, write: false, onProgress }),
      // From the theme validated above, so a broken styles file is one problem, not one per page.
      getSharedThemeContexts: async () =>
        offline.presentation === undefined
          ? undefined
          : sharedThemeContextNames(offline.presentation.style.lightTheme, offline.presentation.style.darkTheme),
      onProgress,
    });
    const pageTagCapabilities = await preflightPageTagWrites(client, siteId, pages);
    const pageArticleEndCapabilities = await preflightArticleEndWrites(client, siteId, pages, pageTagCapabilities);
    const pageFormPresentationCapabilities = await preflightPagePresentationWrites(client, siteId, pages, manifest, readFormIndex,
      pageArticleEndCapabilities ?? pageTagCapabilities);
    await preflightFolderCardContexts(client, siteId, pages);
    appendAll(problems, pages.problems);
    const reusablePlacements = await checkLiveReusablePlacements(client, siteId, pages.planned, onProgress);
    appendAll(problems, reusablePlacements.problems);
    appendAll(problems, latestPostsTagProblems(pages.planned, manifest, { sendingOnly: true }));
    appendAll(problems, await placedVideoProblems(client, siteId, pages.planned));
    appendAll(problems, (await placedFormProblems(pages.planned, readFormIndex, () => workspaceFormKeys(workspaceDir))).problems);
    const sending = pages.planned.filter((page) => !page.unchanged);
    appendAll(problems, await structuredDataWriteProblems(client, siteId, sending));
    appendAll(problems, publishingPageProblems(sending));
    // What `apply` would take off its schedule (TR01623).
    const toCancel = await reportSchedulesToCancel(client, siteId, pages.planned, { now: session.now, onProgress });
    // A page that would send a field this Taproot has not rolled out is not ready (TR01465). `apply` raises the
    // same refusal itself, before it compares plan hashes.
    const pageCompatibility = pageCompatibilityRefusal(session, pages.planned);
    if (pageCompatibility !== undefined) appendAll(problems, problemsOf(pageCompatibility, { area: CHECK_AREA.pages }));

    // An image a page names must be one the site holds; an image this plan
    // uploads is the media step's to supply.
    const pendingImageIds = new Set(pendingMedia.filter(({ kind }) => kind === "image").map(({ file }) => pendingImageId(file)));
    const pageImages = sending.flatMap((page) =>
      [...usedImageIds(page.document)]
        .filter((imageId) => !pendingImageIds.has(imageId) && IMAGE_IDENTIFIER.test(imageId))
        .map((imageId) => ({ file: page.file, imageId }))
    );
    const unread = pageImages.map(({ imageId }) => imageId).filter((imageId) => !imageStates.has(imageId));
    const pageImageStates = unread.length === 0
      ? imageStates
      : new Map([...imageStates, ...await readImageStates(client, siteId, unread)]);
    for (const { file, imageId } of pageImages) {
      if (pageImageStates.has(imageId)) continue;
      appendAll(problems, problemsOf(new SiteAuthoringError(
        "plan.page_image_missing",
        `'${file}' names image ${imageId}, which this site does not hold (it was deleted, or belongs to another `
          + "site). Upload the file with media upload and refer to it by its media path.",
        { field: imageId },
      ), { area: CHECK_AREA.pages, file }));
    }

    const theme = await readPlanPresentation({
      client, siteId, presentation: offline.presentation, manifest, surface: session.surface, plannedPages: pages.planned, workspaceDir, onProgress, problems,
    });
    const surfaceWarnings = plannedSurfaceWarnings({ pages, presentation, theme, manifest, onProgress });

    const { workspaceFooter, footerChanged, liveFooterDraftHash } = await checkPlanFooter(
      offline.presentation, theme, manifest, session, problems,
    );

    // A settings save refuses an image the site no longer holds processed.
    const unheld = (imageIds) => imageIds.filter((imageId) => imageStates.get(imageId) !== IMAGE_PROCESSING_STATE_COMPLETE);
    if (theme?.changed === true) {
      for (const imageId of unheld(appearanceImages)) {
        appendAll(problems, problemsOf(settingsImageMissing(imageId, "the appearance settings"), { area: CHECK_AREA.presentation }));
      }
      await checkPlanArtworkImages(client, siteId, presentation.style, imageStates, imageTypes, problems);
    }
    if (footerChanged) {
      for (const imageId of unheld(footerImages)) {
        appendAll(problems, problemsOf(settingsImageMissing(imageId, "the footer"), {
          area: CHECK_AREA.footer,
          file: FOOTER_SETTINGS_FILE,
        }));
      }
    }

    onProgress("Reading the site's navigation.");
    let liveNavigation;
    let navigationChanged = false;
    let settlesLostPush = false;
    if (offline.navigation !== undefined) {
      const live = await getNavigation(client, siteId);
      liveNavigation = live.navItems;
      let liveItems;
      try {
        liveItems = validateNavigationWorkspaceDocument({ siteId, navItems: liveNavigation }, siteId).navItems;
      } catch (error) {
        // A live tree this CLI would not write is different from any tree it would.
        if (!(error instanceof SiteAuthoringError)) throw error;
        liveItems = liveNavigation;
      }
      navigationChanged = stableJson(liveItems) !== stableJson(offline.navigation.navItems);
      // A tree equal to the file under a baseline the site has moved past is a push whose answer was lost after
      // it committed. The step runs so nav push settles the workspace, as theme push replays a lost save.
      if (!navigationChanged) {
        try {
          settlesLostPush = requireNavigationBaseline(manifest) !== live.revision;
        } catch (error) {
          if (!(error instanceof SiteAuthoringError)) throw error;
        }
      }
      // Only a navigation step that would run can be refused, as for the theme.
      if (navigationChanged) {
        try {
          if (requireNavigationBaseline(manifest) !== live.revision) throw navigationMovedRefusal();
        } catch (error) {
          if (!(error instanceof SiteAuthoringError)) throw error;
          appendAll(problems, problemsOf(error, { area: CHECK_AREA.navigation, file: NAVIGATION_FILE_NAME }));
        }
      }
    }

    const pagesItems = reportedWithin(pages.planned.map(plannedPageItem), PAGE_ITEMS_BYTES);
    const mediaItems = reportedWithin(pendingMedia.map(({ file }) => file), MEDIA_ITEMS_BYTES);
    const steps = [
      step(PLAN_STEP.media, stepStatus(problems, PLAN_STEP.media, pendingMedia.length > 0), {
        files: pendingMedia.length,
        items: mediaItems.items,
        ...(mediaItems.truncated ? { itemsTruncated: true } : {}),
      }),
      step(PLAN_STEP.pages, stepStatus(problems, PLAN_STEP.pages, sending.length > 0), {
        create: sending.filter((page) => page.action === "created").length,
        update: sending.filter((page) => page.action === "updated").length,
        unchanged: pages.planned.length - sending.length,
        ...staleGeneratedSourcesField(pages.staleGenerated),
        items: pagesItems.items,
        ...(pagesItems.truncated ? { itemsTruncated: true } : {}),
      }),
      step(PLAN_STEP.footer, stepStatus(problems, PLAN_STEP.footer, footerChanged)),
      // A save whose answer was lost and that committed leaves nothing to
      // change, but its record is settled only by running theme push again.
      step(PLAN_STEP.theme, stepStatus(problems, PLAN_STEP.theme, theme?.changed === true || theme?.replaying === true), {
        ...(theme === undefined ? {} : {
          ...differencesWithin(theme.differences.filter((entry) => entry.paths.length > 0 || entry.truncated === true)),
          ...(theme.replaying ? { replaysLostSave: true } : {}),
        }),
      }),
      step(PLAN_STEP.navigation, stepStatus(problems, PLAN_STEP.navigation, navigationChanged || settlesLostPush), {
        // The site already holds the file's tree, so the step only settles the workspace's recorded revision.
        ...(settlesLostPush && !navigationChanged ? { settlesLostPush: true } : {}),
      }),
    ];
    const planHash = `sha256:${createHash("sha256").update(stableJson({
      version: 1,
      siteId,
      media: pendingMedia.map((entry) => [entry.file, entry.identity]),
      pages: pages.planned.map((page) => [page.file, page.unchanged, page.contentKey, plannedPageWriteIdentity(page)]),
      footer: [footerChanged, workspaceFooter === undefined ? "" : computeFooterContentHash(workspaceFooter), liveFooterDraftHash ?? ""],
      theme: theme === undefined ? [] : [theme.changeSetHash, theme.current.revision],
      navigation: [stableJson(offline.navigation?.navItems ?? null), stableJson(liveNavigation ?? null)],
      problems: [
        ...problems.map((problem) => [problem.area ?? "", problem.file ?? "", problem.code, problem.field ?? ""]),
        omittedProblemDigest(problems),
        problemTotal(problems),
      ],
    }), "utf8").digest("hex")}`;
    return {
      steps,
      problems,
      compatibility: pageCompatibility,
      pendingMedia,
      planHash,
      theme,
      surfaceWarnings,
      reusablePlacements: reusablePlacements.report,
      toCancel,
      // The live state each step must still find: page revisions and the navigation tree, which the steps check
      // themselves (the theme and footer saves are fenced by the server, and the navigation save is as well).
      plannedPages: new Map(sending.map((page) => [page.file, stableJson(plannedPageWriteIdentity(page))])),
      pageTagCapabilities,
      pageArticleEndCapabilities,
      pageFormPresentationCapabilities,
      plannedLiveNavigation: stableJson(liveNavigation ?? null),
    };
  });
}

/**
 * The plan, with every workspace read it made recorded. The plan hash covers
 * that record, so a workspace edited between plan and apply changes it.
 */
async function recordedPlan(session, invocation) {
  const { result: planned, ledger } = await recordWorkspaceReads(() => preflight(session, invocation));
  const planHash = `sha256:${createHash("sha256").update(stableJson([planned.planHash, ledgerDigest(ledger)]), "utf8").digest("hex")}`;
  return { ...planned, planHash, ledger };
}

function planReport(planned, legal) {
  const { steps, problems, planHash } = planned;
  const report = appendSurfaceWarnings(appendReusablePlacementReport({
    planHash,
    ...legal,
    ready: problems.length === 0,
    steps,
    ...planned.toCancel,
    checked: [
      "every page source, against the live site's pages, revisions, video library, forms it places, and structured data rules",
      "media under media/ that pages reference and media upload has not sent",
      "the theme, appearance, and surface contexts, against the site's presentation revision",
      "the footer document, against the site's footer draft and the pages it still holds",
      "every image the theme and footer name, and every recorded upload, against the site's images",
      "navigation shape and page targets, against the live page list and navigation",
    ],
    notChecked: [
      "redirects, and the forms files themselves: run 'redirects push' and 'forms push' on their own",
      "rendering: preview pages before approving them",
      "approval, staging, and production, which stay separate commands",
    ],
  }, planned.reusablePlacements), planned.surfaceWarnings);
  // The problems get whatever the rest of the report leaves of the result's
  // bound, so a long plan still serializes.
  const rest = Buffer.byteLength(JSON.stringify(report), "utf8");
  const total = problemTotal(problems);
  const shown = problemsWithinBudget(problems, LIMITS.githubOutputBytes - RESULT_ENVELOPE_BYTES - rest);
  return {
    ...report,
    problems: shown,
    problemCount: total,
    ...(shown.length < total ? { problemsTruncated: true } : {}),
  };
}

export async function plan(invocation) {
  const session = await openSession(invocation);
  const planned = await recordedPlan(session, invocation);
  const legal = await withRefusalGuidance(session.onProgress, VERB_PLAN, () =>
    planLegalMap(session, planned.theme?.current.sitePublishingPreferences));
  const report = planReport(planned, legal);
  for (const entry of report.steps) onStepProgress(session.onProgress, entry);
  session.onProgress(
    report.ready
      ? `Ready: run 'taproot-site apply --plan ${report.planHash}' to send it. Nothing was written.`
      : `${problemTotal(planned.problems)} problem(s) block the plan; fix them and plan again. Nothing was written.`,
  );
  return successResult(VERB_PLAN, session.siteId, report);
}

function onStepProgress(onProgress, entry) {
  onProgress(`${entry.step}: ${entry.status}.`);
}

/**
 * The verb each step runs, with the arguments that make it send exactly what
 * the plan listed. The session's client is shared so one credential exchange
 * serves every step.
 */
const STEP_RUNNERS = Object.freeze({
  [PLAN_STEP.media]: (invocation, planned) =>
    mediaUpload({ ...invocation, verb: PLAN_STEP.media, paths: planned.pendingMedia.map(({ file }) => file) }),
  [PLAN_STEP.pages]: (invocation, planned) => pagesPush({
    ...invocation,
    verb: PLAN_STEP.pages,
    pagePaths: undefined,
    dryRun: false,
    plannedPages: planned.plannedPages,
    pageTagCapabilities: planned.pageTagCapabilities,
    pageArticleEndCapabilities: planned.pageArticleEndCapabilities,
    pageFormPresentationCapabilities: planned.pageFormPresentationCapabilities,
  }),
  [PLAN_STEP.footer]: (invocation) => footerPush({ ...invocation, verb: PLAN_STEP.footer }),
  [PLAN_STEP.theme]: (invocation) => themePush({ ...invocation, verb: PLAN_STEP.theme, dryRun: false }),
  [PLAN_STEP.navigation]: (invocation, planned) =>
    navPush({ ...invocation, verb: PLAN_STEP.navigation, plannedLiveNavigation: planned.plannedLiveNavigation }),
});

export async function apply(invocation) {
  if (typeof invocation.planHash !== "string" || !PLAN_HASH.test(invocation.planHash)) {
    throw new SiteAuthoringError(
      "apply.plan_required",
      "apply requires --plan with the planHash that 'taproot-site plan' reported.",
      { field: "planHash", exitCode: 2 },
    );
  }
  const session = await openSession(invocation);
  warnIfExternalWritesPaused(session, VERB_APPLY);
  const { siteId, onProgress } = session;
  onProgress("Re-planning to confirm the workspace and the site still match the plan.");
  const planned = await recordedPlan(session, invocation);
  // Before the plan hash is compared: a plan made against a compatible Taproot and applied against an older one
  // reports the compatibility refusal, not a stale plan, and no media is uploaded first (TR01465).
  if (planned.compatibility !== undefined) throw planned.compatibility;
  if (planned.planHash !== invocation.planHash) {
    const stale = new SiteAuthoringError(
      "apply.plan_stale",
      "The workspace or the site changed since that plan was made, so nothing was applied. Run 'taproot-site plan' "
        + "again, read it, and apply the new planHash.",
      { field: "planHash", alternatives: [planned.planHash] },
    );
    withFullProblems(stale, planned.problems);
    throw stale;
  }
  if (planned.problems.length > 0) throw problemsError(planned.problems, "apply sent nothing; the plan has problems");

  const ready = planned.steps.filter((entry) => entry.status === READY);
  const completed = [];
  // The client carries the exchange's reported release, so a step's own gate sees it without exchanging again.
  const stepInvocation = { ...invocation, client: session.client, resolvedConfig: session.config, release: session.release,
    ...(session.legalDrafts ? { resolvedSession: session } : {}) };
  await enforceWorkspaceReads(planned.ledger, () => runSteps(ready, completed, stepInvocation, planned, onProgress));
  const next = reportApplied(completed, onProgress);
  return successResult(VERB_APPLY, siteId, {
    planHash: planned.planHash,
    applied: completed,
    skipped: planned.steps.filter((entry) => entry.status !== READY).map((entry) => entry.step),
    ...next,
  });
}

/** Says what follows an apply, which is what its page step's push said. */
function reportApplied(completed, onProgress) {
  const nextStep = completed.find((done) => done.step === PLAN_STEP.pages)?.result.nextStep;
  onProgress(
    completed.length === 0
      ? "Nothing to apply: every step was already current."
      : `Applied; nothing was deployed.${nextStep === undefined ? "" : ` Next: ${nextStep}.`}`,
  );
  return nextStep === undefined ? {} : { nextStep };
}

/**
 * The plan's ready steps, in order, inside the read ledger's enforcement. A
 * failure names what completed, what failed and what did not run; an
 * unexpected error is reported the same way, since earlier steps may already
 * have written.
 */
async function runSteps(ready, completed, stepInvocation, planned, onProgress) {
  for (const [index, entry] of ready.entries()) {
    onProgress(`Applying step ${index + 1} of ${ready.length}: ${entry.step}.`);
    try {
      const result = await STEP_RUNNERS[entry.step](stepInvocation, planned);
      completed.push({ step: entry.step, result: stepSummary(entry.step, result) });
    } catch (thrown) {
      const error = thrown instanceof SiteAuthoringError
        ? thrown
        : new SiteAuthoringError("apply.step_failed", `${entry.step} failed unexpectedly${unexpectedName(thrown)}.`, {
          cause: thrown,
        });
      const remaining = ready.slice(index + 1).map((next) => next.step);
      onProgress(
        `${entry.step} failed; ${completed.length} step(s) completed before it`
          + `${remaining.length === 0 ? "" : ` and ${remaining.join(", ")} did not run`}. Run 'taproot-site plan' `
          + "again: finished work reads as nothing to do, and a step that may have committed is reconciled by its "
          + "own verb rather than repeated blindly.",
      );
      // Step labels first: the list is bounded, and a step's own detail can be long.
      throw error.withCompletedWrites([
        ...completed.map((done) => `${done.step}: completed`),
        `${entry.step}: failed`,
        ...remaining.map((name) => `${name}: not run`),
        ...(error.completedWrites ?? []),
      ]);
    }
  }
}

/** The error's class name or code, never its message, which can carry a path or a credential. */
function unexpectedName(error) {
  const name = typeof error?.code === "string" ? error.code : error?.name;
  return typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(name) ? ` (${name})` : "";
}

function pagesSummary({ pages, canceledSchedules, nextStep }) {
  return {
    created: pages?.created,
    updated: pages?.updated,
    unchanged: pages?.unchanged,
    ...(canceledSchedules === undefined ? {} : { canceledSchedules }),
    ...(nextStep === undefined ? {} : { nextStep }),
  };
}

/** The few counts worth repeating from each verb's own result. */
function stepSummary(name, result) {
  switch (name) {
    case PLAN_STEP.media:
      return { images: result.media?.total, videos: result.videos?.total };
    case PLAN_STEP.pages:
      return pagesSummary(result);
    case PLAN_STEP.theme:
      return { applied: result.applied, revision: result.revision };
    case PLAN_STEP.navigation:
      return { items: result.navigation?.items };
    default:
      return {};
  }
}
