import { checkTagDestinationTargets } from "./appearance-contract.js";
import { ARTICLE_END_FILE, resolveArticleEndWorkspace } from "./article-end-settings.js";
import { sharedThemeContextNames } from "./content/free-form-sections.js";
import { readAppearanceWorkspaceContext, FOOTER_SETTINGS_FILE } from "./footer-workspace.js";
import { placedFormKeys } from "./form-references.js";
import { latestPostsTagProblems } from "./latest-posts-tags.js";
import { FORMS_DIRECTORY } from "./forms-contract.js";
import { readWorkspaceForms } from "./forms-workspace.js";
import { describeSiteFinding } from "./site-check-findings.js";
import { unknownFormKeyFindings } from "./_shared/site-checks.js";
import { CHECK_AREA, appendAll, collectProblems, problemsOf } from "./problems.js";
import {
  checkReusableWorkspaceTargets,
  resolveReusableWorkspace,
  reusableWorkspaceReport,
  REUSABLE_BLOCKS_FILE,
} from "./reusable-blocks.js";
import { assessReusablePlacements } from "./reusable-placements.js";
import { normalizeRedirectPath, REDIRECTS_FILE_NAME, validateRedirectsDocument } from "./redirects-contract.js";
import { boundedByBytes } from "./session.js";
import { SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES } from "./settings-catalog.js";
import { reportInertFooterArtwork } from "./footer-artwork-warnings.js";
import { reportPageArtworkWarnings } from "./page-artwork-warnings.js";
import { reportInertPageSheetFields } from "./page-sheet-warnings.js";
import { reportInertRuleArrangement } from "./rule-arrangement-warnings.js";
import { missingTagDestinations, reportTagDestinationWarnings } from "./tag-destination-warnings.js";
import { validateFooterWorkspaceDocument } from "./verbs/footer-push.js";
import { validateNavigationWorkspaceDocument } from "./verbs/nav-push.js";
import { planPages } from "./verbs/pages-push.js";
import { GENERATED_PAGE_KIND_FOLDER_INDEX } from "./typed-pages.js";
import { validateThemeWorkspace } from "./verbs/theme-push.js";
import {
  NAVIGATION_FILE_NAME,
  normalizePagePath,
  PAGE_SOURCE_EXTENSIONS,
  PAGES_DIRECTORY,
  readWorkspaceJson,
  walkWorkspaceFiles,
  WORKSPACE_LIMITS,
  workspaceDirectoryExists,
  workspaceFileExists,
} from "./workspace.js";
import { SiteAuthoringError } from "./errors.js";

const ALL_AREAS = new Set(Object.values(CHECK_AREA));

function reportPresentationWarnings(presentation, manifest, mediaManifest, onProgress) {
  const tagDestinationWarnings = reportTagDestinationWarnings(
    missingTagDestinations(presentation?.publishing, manifest), onProgress,
  );
  reportInertPageSheetFields(presentation?.style, onProgress);
  if (presentation !== undefined) reportPageArtworkWarnings(presentation, { manifest, mediaManifest }, onProgress);
  reportInertRuleArrangement(presentation?.style, onProgress);
  reportInertFooterArtwork(presentation?.style?.footerArtwork, presentation?.publishing?.footerSettings, onProgress);
  return tagDestinationWarnings;
}

/**
 * The one validator for a whole authoring workspace (TR01002, TR00823).
 *
 * `validate` runs it over a pulled workspace or an offline fixture, and `plan`
 * runs it before reading the site. Each area is checked by the function its
 * push uses — `planPages` for pages, `validateThemeWorkspace` for the theme —
 * so a workspace that passes here is not refused for its shape by a push.
 *
 * Every area is checked, and every page, whatever an earlier one found: the
 * result lists all the problems, and no area's refusal hides another's.
 *
 * `binding` says what the workspace's references may point at. A pulled
 * workspace binds the images and pages its manifests record (or, for `plan`,
 * the site's live pages); a fixture binds the identities its own manifest
 * declares.
 */
export async function checkWorkspace({
  workspaceDir,
  siteId,
  manifest,
  mediaManifest,
  binding = {},
  content,
  areas = ALL_AREAS,
  deferReusableTargets = false,
  deferArtworkReferences = false,
  platformLegalSite = false,
  onProgress = () => {},
}) {
  const problems = [];
  // A managed Docs site's workspace holds its settings only (TR00790).
  const settingsOnly = manifest.authoringSurface !== undefined || manifest.settingsOnly === true;
  const pageIds = binding.pageIds
    ?? new Set(manifest.pages.map((entry) => entry?.pageId).filter((value) => typeof value === "string"));
  const resourceIds = binding.resourceIds
    ?? new Set(manifest.pages.map((entry) => entry?.resourceId).filter((value) => typeof value === "string"));
  // Navigation may be judged against other pages than the footer: `plan`
  // checks it against the site's live pages, which is what nav push does,
  // while footer push resolves its targets from the pull manifest.
  const navigationPages = binding.navigationPages ?? { pageIds, resourceIds };
  const knownImageIds = binding.knownImageIds
    ?? await collectProblems(problems, { area: CHECK_AREA.presentation }, async () =>
      (await readAppearanceWorkspaceContext(workspaceDir, siteId)).knownImageIds);

  onProgress("Validating the complete light/dark theme, appearance, header, brand, and surface contexts.");
  const presentation = knownImageIds === undefined
    ? undefined
    : await collectProblems(problems, { area: CHECK_AREA.presentation }, async () => {
      const validated = await validateThemeWorkspace(
        workspaceDir, siteId, knownImageIds, binding.settingsEntityIds,
        { authoringSurface: manifest.authoringSurface, mediaManifest, deferArtworkReferences },
      );
      if (validated.publishing.tagDestinations !== undefined) {
        // A fixture declares its own tag names and has no live tag catalog.
        const fixtureTagSlugs = binding.fixture ? Object.keys(validated.publishing.tagDestinations) : undefined;
        checkTagDestinationTargets(
          validated.publishing.tagDestinations, manifest.presentation?.tagDestinations, manifest,
          undefined, fixtureTagSlugs,
        );
      }
      if (validated.publishing.recipeMetadataDestinations !== undefined) {
        checkTagDestinationTargets(
          validated.publishing.recipeMetadataDestinations, manifest.presentation?.recipeMetadataDestinations,
          manifest, undefined, undefined, true,
        );
      }
      if (validated.articleEnd !== undefined) {
        await collectProblems(problems, { area: CHECK_AREA.presentation, file: ARTICLE_END_FILE }, async () =>
          resolveArticleEndWorkspace(validated.articleEnd, {
            definitions: validated.reusableBlocks,
            tags: Array.isArray(manifest.articleEndTags) ? manifest.articleEndTags : undefined,
            onProgress,
          }));
      }
      return validated;
    });
  const tagDestinationWarnings = reportPresentationWarnings(presentation, manifest, mediaManifest, onProgress);

  onProgress("Validating the closed footer document and its page and image targets.");
  const footer = knownImageIds === undefined
    ? undefined
    : await collectProblems(problems, { area: CHECK_AREA.footer, file: FOOTER_SETTINGS_FILE }, async () =>
      validateFooterWorkspaceDocument(
        presentation?.publishingDocument
          ?? await readWorkspaceJson(workspaceDir, FOOTER_SETTINGS_FILE, WORKSPACE_LIMITS.settingsBytes),
        siteId,
        {
          expectedEntityId: binding.settingsEntityIds?.get(SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES),
          knownPageResourceIds: manifest.settingsOnly === true ? undefined : resourceIds,
          knownImageIds,
        },
      ));

  const checkReusable = async (plannedPages) => {
    if (presentation?.reusableBlocks === undefined) return undefined;
    return await collectProblems(problems, { area: CHECK_AREA.presentation, file: REUSABLE_BLOCKS_FILE }, async () => {
      resolveReusableWorkspace(presentation.reusableBlocks, manifest.reusableBlocks);
      if (deferReusableTargets) return undefined;
      const targets = checkReusableWorkspaceTargets(presentation.reusableBlocks, manifest, plannedPages);
      return await reusableWorkspaceReport(presentation.reusableBlocks, presentation.style, targets, onProgress);
    });
  };
  if (settingsOnly) {
    return { problems, settingsOnly, presentation, footer, reusableBlocks: await checkReusable() };
  }

  onProgress("Validating navigation shape and its page targets.");
  const navigation = await collectProblems(problems, { area: CHECK_AREA.navigation, file: NAVIGATION_FILE_NAME }, async () =>
    validateNavigationWorkspaceDocument(
      await readWorkspaceJson(workspaceDir, NAVIGATION_FILE_NAME, WORKSPACE_LIMITS.navigationBytes),
      siteId,
      navigationPages,
    ));

  // `plan` checks pages against the live site instead (TR00823).
  const checkPages = areas.has(CHECK_AREA.pages);
  if (checkPages) onProgress("Validating every page source.");
  const pages = !checkPages ? undefined : await collectProblems(problems, { area: CHECK_AREA.pages }, async () =>
    await planPages({
      workspaceDir,
      siteId,
      manifest,
      mediaManifest,
      content,
      files: await walkWorkspaceFiles(workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS),
      // The pages the manifest records are what the site held when it was
      // pulled, which is what an offline check can know.
      livePages: manifest.pages.filter((entry) => typeof entry?.pageId === "string"),
      online: false,
      platformLegalSite,
      // The theme was validated above, so its contexts come from it; reading
      // the styles file again would re-check a binding a fixture spells
      // differently, and repeat a theme problem once per page.
      getSharedThemeContexts: async () =>
        presentation === undefined
          ? undefined
          : sharedThemeContextNames(presentation.style.lightTheme, presentation.style.darkTheme),
      onProgress,
    }));
  if (pages !== undefined) appendAll(problems, pages.problems);
  const reusablePlacements = pages === undefined ? undefined : assessReusablePlacements(pages.planned, {
    catalog: manifest.pageBlockCatalog,
    workspaceDefinitions: presentation?.reusableBlocks,
    manifest,
    onProgress,
  });
  if (reusablePlacements !== undefined) appendAll(problems, reusablePlacements.problems);
  const listingTagProblems = pages === undefined ? [] : latestPostsTagProblems(pages.planned, manifest);
  const latestPostsWarnings = { count: listingTagProblems.length, ...boundedByBytes(listingTagProblems, 8 * 1024) };
  for (const { message } of latestPostsWarnings.items) onProgress("Warning: " + message);
  if (latestPostsWarnings.truncated) {
    onProgress("Additional Latest Posts tag warnings: " + (latestPostsWarnings.count - latestPostsWarnings.items.length) + ".");
  }

  // `plan` leaves redirects and forms to their own pushes.
  if (areas.has(CHECK_AREA.redirects)) {
    onProgress("Validating the redirect map: paths, targets, statuses, chains, loops, and page paths.");
  }
  const redirects = !areas.has(CHECK_AREA.redirects)
    ? undefined
    : await collectProblems(problems, { area: CHECK_AREA.redirects, file: REDIRECTS_FILE_NAME }, async () =>
      await checkRedirects(workspaceDir, siteId, manifest, pages?.sources));

  const forms = !areas.has(CHECK_AREA.forms)
    ? undefined
    : await collectProblems(problems, { area: CHECK_AREA.forms }, async () => await readWorkspaceForms(workspaceDir));
  if (forms?.length > 0) {
    onProgress(`Validated ${forms.length} form file${forms.length === 1 ? "" : "s"} against the shared field schema.`);
  }

  // A page places a form by key, and the workspace's form files are what a key can name (TR01081). Only
  // when the workspace carries a forms/ directory: one for a site whose forms were created elsewhere still
  // pushes. A directory with no files left in it counts, since that is what deleting the last form leaves.
  const formKeysChecked = forms !== undefined && await workspaceDirectoryExists(workspaceDir, FORMS_DIRECTORY);
  if (pages !== undefined && formKeysChecked) {
    const known = new Set(forms.map((form) => form.key));
    for (const page of pages.planned) {
      for (const finding of unknownFormKeyFindings(placedFormKeys(page.document), known)) {
        appendAll(problems, problemsOf(
          new SiteAuthoringError(
            "pages.form_unknown",
            `'${page.file}' ${describeSiteFinding(finding)}.`,
            { field: page.file, rule: finding.ruleId },
          ),
          { area: CHECK_AREA.pages, file: page.file },
        ));
      }
    }
  }

  return {
    problems, settingsOnly, presentation, footer, navigation, pages, redirects, forms, formKeysChecked,
    tagDestinationWarnings, latestPostsWarnings, reusablePlacements, reusableBlocks: await checkReusable(pages?.planned),
  };
}

/**
 * The redirect map's own rules, and the one rule the workspace can check
 * against itself: a source a workspace page occupies is refused by the site.
 * Paths compare case-insensitively, as the site's citext path column does,
 * and a refusal names the entry where the author wrote it: the validated map
 * is sorted by path, so its index is not the document's.
 */
async function checkRedirects(workspaceDir, siteId, manifest, sources) {
  if (!await workspaceFileExists(workspaceDir, REDIRECTS_FILE_NAME)) {
    // A workspace pulled before redirects existed holds no map, and nothing in
    // it asks for one.
    if (manifest.redirects === undefined) return undefined;
    throw new SiteAuthoringError(
      "redirects.file_missing",
      `No ${REDIRECTS_FILE_NAME} was found, but the pull manifest records a redirect baseline. Run 'taproot-site `
        + "redirects pull' again.",
      { field: REDIRECTS_FILE_NAME },
    );
  }
  const document_ = await readWorkspaceJson(workspaceDir, REDIRECTS_FILE_NAME, WORKSPACE_LIMITS.redirectsBytes);
  const redirects = validateRedirectsDocument(document_, siteId);
  // The pages the next push leaves on the site: each workspace source at the
  // path it declares, and every recorded page no source here claims. A page a
  // source renames frees its old path for a redirect, and so does 'pages
  // delete', which drops the page from the manifest. A folder index occupies
  // its path only while a page stays under it (TR01431), as the site judges it.
  const claimed = new Set((sources ?? []).map((source) => source.file));
  const folderIndexFiles = new Set(manifest.pages
    .filter((entry) => entry?.generated?.kind === GENERATED_PAGE_KIND_FOLDER_INDEX)
    .map((entry) => entry.file));
  const routeKey = (pagePath) => (`/${pagePath}`.replace(/\/+$/u, "") || "/").toLowerCase();
  const occupied = [
    ...(sources ?? []).map((source) => ({ pagePath: source.pagePath, folder: folderIndexFiles.has(source.file) })),
    ...manifest.pages
      .filter((entry) => typeof entry?.path === "string" && !claimed.has(entry.file))
      .map((entry) => ({
        pagePath: normalizePagePath(entry.path),
        folder: entry.generated?.kind === GENERATED_PAGE_KIND_FOLDER_INDEX,
      })),
  ].filter(({ pagePath }) => pagePath !== undefined).map(({ pagePath, folder }) => ({ key: routeKey(pagePath), folder }));
  const listed = occupied.filter(({ folder }) => !folder).map(({ key }) => key);
  const pagePaths = new Set(occupied
    .filter(({ key, folder }) => !folder || key === "/" || listed.some((path) => path.startsWith(`${key}/`)))
    .map(({ key }) => key));
  const authoredIndexByPath = new Map();
  for (const [index, entry] of document_.entries.entries()) {
    const path = normalizeRedirectPath(entry?.path);
    if (path !== undefined && !authoredIndexByPath.has(path.toLowerCase())) {
      authoredIndexByPath.set(path.toLowerCase(), index);
    }
  }
  const problems = [];
  for (const entry of redirects.entries) {
    const key = entry.path.toLowerCase();
    if (!pagePaths.has(key)) continue;
    appendAll(problems, problemsOf(new SiteAuthoringError(
      "redirects.path_occupied",
      `Redirect source '${entry.path}' is a page in this workspace, so it cannot also be a redirect source.`,
      { field: `entries[${authoredIndexByPath.get(key) ?? 0}].path` },
    ), { area: CHECK_AREA.redirects, file: REDIRECTS_FILE_NAME }));
  }
  if (problems.length > 0) {
    const [first] = problems;
    const error = new SiteAuthoringError(first.code, first.message, { field: first.field });
    throw problems.length === 1 ? error : error.withProblems(problems);
  }
  return redirects;
}
