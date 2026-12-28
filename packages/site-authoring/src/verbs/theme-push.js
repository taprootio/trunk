import {
  ARTICLE_END_FILE,
  articleEndChanges,
  articleEndImageIds,
  readArticleEndPresentation,
  readArticleEndWorkspace,
  reportArticleEndChanges,
  requireSavedArticleEndBands,
  resolveArticleEndWorkspace,
} from "../article-end-settings.js";
import {
  appendReusableBlockReport,
  checkReusableWorkspaceTargets,
  readReusablePresentation,
  readReusableWorkspace,
  reportReusableChanges,
  requireKnownReusableFormPresentation,
  requireRetainedReusableContexts,
  requireReusableSurface,
  resolveReusableWorkspace,
  reusableBlockChanges,
  reusableFormPresentationChanged,
  reusableWorkspaceEvidence,
  reusableWorkspaceReport,
  REUSABLE_BLOCKS_FILE,
} from "../reusable-blocks.js";
import { isReadingLayoutField } from "../_shared/article-appearance.js";
import { FOOTER_ARTWORK_FIELD } from "../_shared/footer-artwork.js";
import { reportPageArtworkWarnings } from "../page-artwork-warnings.js";
import { normalizeFormWidth } from "../_shared/form-placement-presentation.js";
import { getSitePresentation, saveSitePresentation, withRefusalGuidance } from "../api.js";
import {
  APPEARANCE_FOOTER_FIELDS,
  APPEARANCE_SCALAR_FIELDS,
  ARTWORK_SETTINGS,
  appearanceScalarInput,
  buildAppearanceScalarOperations,
  duplicateArtworkProperty,
  refuseRetiredScalarFonts,
  checkTagDestinationTargets,
  checkPlaceTaxonomyTargets,
  normalizeTagDestinations,
  readBreadcrumbArtworkSettings,
  requireArtworkReferences,
  tagDestinationCatalogSlugs,
  footerPresentationOverlay,
} from "../appearance-contract.js";
import { captureChromeResources, describeSkippedLinks } from "../chrome-input.js";
import { completeChromeReport } from "../chrome-report.js";
import { fitChromeAdditions } from "../chrome-additions.js";
import { readWorkspaceContextUsage, readWorkspaceFolderCardContexts } from "../workspace-context-usage.js";
import { appendSurfaceWarnings, createSurfaceCheck } from "../surface-reference-warnings.js";
import {
  contextScopedNames,
  hasContextScopedStatusWarning,
  notCountedLine,
  statusPaintFields,
  statusPaintLines,
  statusWarningPaints,
  usageUnavailableLine,
} from "../status-warning-paints.js";
import { sharedThemeContextNames } from "../content/free-form-sections.js";
import { REFUSAL_UNCLASSIFIED, SURFACE_STANDARD, VERB_THEME_PUSH } from "../constants.js";
import { MISSING_SETTING_MESSAGE, SiteAuthoringError } from "../errors.js";
import { projectFooterSettingsForWorkspace, validateFooterDocument } from "../footer-contract.js";
import {
  advanceFooterManifest,
  clearPendingPresentationSave,
  compareFooterContent,
  computePresentationChangeSetHash,
  hasFooterContentEdits,
  readAppearanceWorkspaceContext,
  readPendingPresentationSave,
  readPresentationBaseline,
  recordPendingPresentationSave,
  reportFooterPreview,
  requireFooterContentPushed,
} from "../footer-workspace.js";
import { parseJsonWithDuplicateGuard } from "../json-guard.js";
import { PLACE_TAXONOMY_FIELD } from "../_shared/place-taxonomy.js";
import { describeJsonDifferences } from "../json-path-diff.js";
import { boundedList, resolveSiteSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import {
  projectSettingsGroup,
  requireKnownAppearanceSettings,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../settings-catalog.js";
import {
  missingThemeFields,
  requireFolderCardContexts,
  requireSurfaceContexts,
  validateAndLintThemePair,
  withChromeWarnings,
} from "../theme-validation.js";
import { effectiveFooterArtwork, reportInertFooterArtwork } from "../footer-artwork-warnings.js";
import { reportInertPageSheetFields } from "../page-sheet-warnings.js";
import { reportInertRuleArrangement } from "../rule-arrangement-warnings.js";
import { missingTagDestinations, reportTagDestinationWarnings } from "../tag-destination-warnings.js";
import { ApiError } from "../transport.js";
import {
  readWorkspaceJson,
  SETTINGS_DIRECTORY,
  WORKSPACE_LIMITS,
  workspaceFileExists,
  writeWorkspaceJson,
} from "../workspace.js";

const SETTINGS_FILES = Object.freeze({
  [SETTINGS_TYPE_TAPROOT_STYLES]: "taproot-styles.json",
  [SETTINGS_TYPE_BRAND]: "brand.json",
  [SETTINGS_TYPE_SITE_HEADER]: "site-header.json",
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: "site-publishing-preferences.json",
});

/**
 * The two theme documents travel as writes beside the scalars: the same
 * `(group, setting, value)` triples `SetSetting` accepts, which is what the
 * atomic save takes (TR00807). Order is the appearance registry's, themes
 * last, so the audit row reads the way the old sequential order did.
 */
const THEME_SETTINGS = Object.freeze(["lightTheme", "darkTheme"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(code, message, field) {
  throw new SiteAuthoringError(code, message, { field });
}

function parseStylesWorkspace(text) {
  return parseJsonWithDuplicateGuard(text, {
    checkDuplicates: ([group, key]) => group === "settings" && (key === undefined || ARTWORK_SETTINGS.has(key)),
    onDuplicate: (_key, [, setting]) => setting === undefined
      ? new SiteAuthoringError("theme.settings_invalid", "The styles document can contain only one 'settings' property.", {
        field: "taproot-styles.settings",
      })
      : duplicateArtworkProperty(setting),
    onInvalid: () => new SyntaxError("Invalid styles JSON."),
    preserveObjectPrototype: true,
    maximumDepth: 64,
  });
}

function parsePublishingWorkspace(text) {
  return parseJsonWithDuplicateGuard(text, {
    checkDuplicates: ([group, key]) => group === "settings" && (key === undefined || key === PLACE_TAXONOMY_FIELD),
    onDuplicate: () => new SiteAuthoringError(
      "theme.setting_invalid",
      "Place taxonomy must contain one value for each category or tag.",
      { field: `site-publishing-preferences.${PLACE_TAXONOMY_FIELD}` },
    ),
    onInvalid: () => new SyntaxError("Invalid site publishing preferences JSON."),
    preserveObjectPrototype: true,
    maximumDepth: 64,
  });
}

const SETTINGS_DOCUMENT_PARSERS = new Map([
  [SETTINGS_TYPE_TAPROOT_STYLES, parseStylesWorkspace],
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, parsePublishingWorkspace],
]);

export async function readBoundSettingsDocument(workspaceDir, siteId, settingsType, expectedEntityId = siteId) {
  const file = `${SETTINGS_DIRECTORY}/${SETTINGS_FILES[settingsType]}`;
  if (!await workspaceFileExists(workspaceDir, file)) {
    fail("theme.settings_missing", `Workspace file '${file}' is missing. Run 'taproot-site pull' first.`, file);
  }
  const parse = SETTINGS_DOCUMENT_PARSERS.get(settingsType) ?? JSON.parse;
  const document = await readWorkspaceJson(workspaceDir, file, WORKSPACE_LIMITS.settingsBytes, parse);
  if (!isPlainObject(document) || !isPlainObject(document.settings)) {
    fail("theme.settings_invalid", `${file} must be the settings document written by pull.`, file);
  }
  if (document.entityId !== expectedEntityId || document.settingsType !== settingsType) {
    const binding = expectedEntityId === siteId ? "site" : "fixture entity";
    const guidance = expectedEntityId === siteId ? " Run pull into this workspace again." : "";
    fail(
      "theme.settings_site_mismatch",
      `${file} is not bound to ${binding} ${expectedEntityId} and settings group ${settingsType}.${guidance}`,
      file,
    );
  }
  return document;
}

export async function readSettingsDocument(workspaceDir, siteId, settingsType, expectedEntityId, { mediaManifest } = {}) {
  const { settings } = await readBoundSettingsDocument(workspaceDir, siteId, settingsType, expectedEntityId);
  return settingsType === SETTINGS_TYPE_TAPROOT_STYLES
    ? readBreadcrumbArtworkSettings(workspaceDir, settings, { mediaManifest })
    : settings;
}

/** The theme paths the styles document lacks, both schemes, in the order theme push reports them. */
export function missingThemeSettings(style) {
  const missing = [];
  for (const scheme of ["light", "dark"]) {
    const name = `${scheme}Theme`;
    if (!Object.hasOwn(style, name)) missing.push(name);
    else missing.push(...missingThemeFields(style[name], scheme));
  }
  return missing;
}

/** The one refusal for absent required settings keys, listing every path; `resolve` shares it with push and validate. */
export function requireNoMissingSettings(missing) {
  if (missing.length === 0) return;
  throw new SiteAuthoringError(
    "theme.settings_missing",
    "Required settings keys are absent from this workspace. Restore them locally, or run 'taproot-site pull' if the workspace is stale; a fresh pull that still omits them means the server projection is incomplete for the listed paths.",
    {
      field: missing[0],
      details: missing.map((field) => ({
        code: "theme.setting_missing",
        field,
        message: MISSING_SETTING_MESSAGE,
      })),
    },
  );
}

function formWidthUnsupported() {
  return new SiteAuthoringError("theme.form_width_unsupported", "Form width is available on Standard sites.", {
    field: "site-publishing-preferences.formBoxWidth",
  });
}

function requireStandardPublishingSurface(publishing, surface) {
  if (surface === undefined || surface === SURFACE_STANDARD) return;
  if (Object.hasOwn(publishing, "formBoxWidth")) {
    throw formWidthUnsupported();
  }
  if (publishing.codeCopyEnabled === true) {
    throw new SiteAuthoringError("theme.code_copy_unsupported", "Code copy is available on Standard sites.", {
      field: "site-publishing-preferences.codeCopyEnabled",
    });
  }
  if (publishing.codeHighlightingEnabled === true) {
    throw new SiteAuthoringError("theme.code_highlighting_unsupported", "Syntax highlighting is available on Standard sites.", {
      field: "site-publishing-preferences.codeHighlightingEnabled",
    });
  }
}

/** The API allows clearing these settings on any site. Check nonempty writes before reporting a dry run. */
function requireStandardAppearanceSurface(scalarOperations, surface) {
  if (surface === undefined || surface === SURFACE_STANDARD) return;
  const operation = scalarOperations.find(({ setting, value }) =>
    value !== "" && (ARTWORK_SETTINGS.has(setting) || isReadingLayoutField(setting)),
  );
  if (operation === undefined) return;
  const field = `taproot-styles.${operation.setting}`;
  if (isReadingLayoutField(operation.setting)) {
    throw new SiteAuthoringError("theme.reading_layout_unsupported", "Reading layout is available on Standard sites.", { field });
  }
  throw new SiteAuthoringError("theme.artwork_unsupported", "Artwork is available on Standard sites.", { field });
}

function requireAppearanceSettingInventory(documents, style, publishing) {
  // Preflight the complete required-key inventory before any value validator
  // can stop at a malformed value in an earlier group. Optional presentation
  // fields retain their empty default.
  const missing = missingThemeSettings(style);
  for (const definition of APPEARANCE_SCALAR_FIELDS) {
    if (!definition.optional && !Object.hasOwn(documents[definition.settingsType], definition.name)) {
      missing.push(definition.path);
    }
  }
  if (!Object.hasOwn(publishing, "footerSettings")) {
    missing.push("site-publishing-preferences.footerSettings");
  } else if (isPlainObject(publishing.footerSettings)) {
    for (const scheme of ["light", "dark"]) {
      if (!Object.hasOwn(publishing.footerSettings, scheme)) missing.push(`footerSettings.${scheme}`);
    }
  }
  requireNoMissingSettings(missing);
}

/**
 * Offline callers validate context names here; push waits for the current state to classify removals. The same holds
 * for artwork references: push and online `plan` judge them against the site in `comparePresentation`, where a field the
 * workspace leaves out keeps the site's value.
 */
export async function validateThemeWorkspace(
  workspaceDir,
  siteId,
  knownImageIds,
  expectedEntityIds,
  { deferContextValidation = false, deferArtworkReferences = false, fixtureExport = false, authoringSurface, mediaManifest } = {},
) {
  const [style, brand, header, publishingDocument] = await Promise.all([
    readSettingsDocument(
      workspaceDir,
      siteId,
      SETTINGS_TYPE_TAPROOT_STYLES,
      expectedEntityIds?.get(SETTINGS_TYPE_TAPROOT_STYLES),
      { mediaManifest },
    ),
    readSettingsDocument(
      workspaceDir,
      siteId,
      SETTINGS_TYPE_BRAND,
      expectedEntityIds?.get(SETTINGS_TYPE_BRAND),
    ),
    readSettingsDocument(
      workspaceDir,
      siteId,
      SETTINGS_TYPE_SITE_HEADER,
      expectedEntityIds?.get(SETTINGS_TYPE_SITE_HEADER),
    ),
    readBoundSettingsDocument(
      workspaceDir,
      siteId,
      SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
      expectedEntityIds?.get(SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES),
    ),
  ]);
  const { settings: publishing } = publishingDocument;
  requireStandardPublishingSurface(publishing, authoringSurface);
  for (const name of ["tagDestinations", "recipeMetadataDestinations"]) {
    if (Object.hasOwn(publishing, name)) {
      publishing[name] = normalizeTagDestinations(publishing[name], `site-publishing-preferences.${name}`);
    }
  }
  const documents = {
    [SETTINGS_TYPE_TAPROOT_STYLES]: style,
    [SETTINGS_TYPE_BRAND]: brand,
    [SETTINGS_TYPE_SITE_HEADER]: header,
    [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: publishing,
  };
  refuseRetiredScalarFonts(style);
  // Fixture export validates again after projecting the source onto the settings catalog.
  if (!fixtureExport) requireKnownAppearanceSettings(documents);
  requireAppearanceSettingInventory(documents, style, publishing);
  const footerPresentation = footerPresentationOverlay(publishing.footerSettings);
  if (!deferContextValidation) {
    requireSurfaceContexts({
      lightTheme: style.lightTheme,
      darkTheme: style.darkTheme,
      headerContext: header.context,
      footerContext: footerPresentation.context,
      listingCardContext: publishing.listingCardContext,
      placeCardContext: publishing.placeCardContext,
      placeVerdictContext: publishing.placeVerdictContext,
      saveButtonContext: publishing.saveButtonContext,
    });
  }
  const themes = await validateAndLintThemePair(style.lightTheme, style.darkTheme);
  const scalarOperations = buildAppearanceScalarOperations(
    documents,
    knownImageIds,
  );
  // Offline validate knows the pulled surface; push also checks the live one in comparePresentation.
  requireStandardAppearanceSurface(scalarOperations, authoringSurface);
  if (!deferArtworkReferences) requireArtworkReferences(style);
  const reusableBlocks = await readReusableWorkspace(workspaceDir, { authoringSurface, knownImageIds, mediaManifest, style });
  const articleEnd = await readArticleEndWorkspace(workspaceDir, authoringSurface, { knownImageIds, mediaManifest, style });
  return { style, brand, header, publishing, publishingDocument, themes, scalarOperations, footerPresentation, reusableBlocks, articleEnd };
}

/**
 * The change set the atomic save receives: every appearance scalar in
 * registry order, then the two encoded themes, plus the footer presentation fields.
 */
function buildChangeSet(validated, reusableBlocks, articleEnd) {
  return {
    settings: [
      ...validated.scalarOperations.map((operation) => ({
        settingsType: operation.settingsType,
        setting: operation.setting,
        value: operation.value,
      })),
      ...THEME_SETTINGS.map((setting) => ({
        settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
        setting,
        value: setting === "lightTheme" ? validated.themes.light : validated.themes.dark,
      })),
    ],
    footerContext: validated.footerPresentation.context,
    footerLogoVariant: validated.footerPresentation.logoVariant,
    ...(reusableBlocks === undefined ? {} : { reusableBlockDefinitions: { blocks: reusableBlocks } }),
    ...(articleEnd === undefined ? {} : { articleEnd, articleEndBandEdit: true }),
  };
}

/**
 * Omit clears of optional style fields the site does not hold. Older servers omit these fields from the response.
 */
function withoutIdleOptionalStyles(changeSet, current) {
  const settings = changeSet.settings.filter(({ setting, value }) => {
    if (value !== "" || (setting !== FOOTER_ARTWORK_FIELD && setting !== "surfaceStyles" && !isReadingLayoutField(setting))) return true;
    const held = current?.styleSettings?.[setting];
    return typeof held === "string" && held !== "";
  });
  return settings.length === changeSet.settings.length ? changeSet : { ...changeSet, settings };
}

/**
 * A Taproot that answers the presentation routes with 404 predates the atomic
 * save. The truthful answer is a refusal that says so: this verb no longer
 * performs the sequential writes an older server would accept, because those
 * are exactly the partial-failure shape the atomic save exists to remove.
 */
function translateServerSupport(error, action) {
  if (
    error instanceof ApiError
    && error.refusalKind() === REFUSAL_UNCLASSIFIED
    && error.httpStatus === 404
  ) {
    return new SiteAuthoringError(
      "theme.server_unsupported",
      `This Taproot does not serve the atomic presentation ${action}. 'theme push' saves the complete change set in `
        + "one transaction and does not fall back to the older sequential writes; use a Taproot that serves "
        + "/v1/sites/{siteId}/presentation, or an older CLI release against this one.",
      { field: "presentation", status: error.status },
    );
  }
  return error;
}

function translateSaveRefusal(error) {
  if (error instanceof ApiError && error.hasField("ExpectedRevision")) {
    return new SiteAuthoringError(
      "theme.concurrent_modification",
      "The site's presentation changed after this workspace was pulled, so the push was refused and nothing was "
        + "written. Keep copies of the edited settings files, run 'taproot-site pull' to refresh the baseline, "
        + "re-apply the edits, and push again; 'theme push --dry-run' shows what differs.",
      { field: "revision", status: error.status },
    );
  }
  return translateServerSupport(error, "save");
}

/**
 * The workspace's copy of exactly the fields the save owns, per settings
 * file, and the site's copy projected the way `pull` writes it — so the paths
 * reported are paths in the files an author edits.
 */
function ownedDocuments(validated, projected) {
  const fieldDefinitions = new Map(
    APPEARANCE_SCALAR_FIELDS.map(field => [`${field.settingsType}:${field.name}`, field]),
  );
  const valueOf = (settingsType, document, name) => {
    const definition = fieldDefinitions.get(`${settingsType}:${name}`);
    const value = definition ? appearanceScalarInput(definition, document[name]) : document[name];
    // The presentation revision treats a cleared divider arrangement as the default art arrangement.
    return name === "horizontalRuleArrangement" && value === "" ? "art" : value;
  };
  const owned = (settingsType, local, remote, names) => ({
    file: `${SETTINGS_DIRECTORY}/${SETTINGS_FILES[settingsType]}`,
    local: Object.fromEntries(names.map((name) => [name, valueOf(settingsType, local, name)])),
    remote: Object.fromEntries(names.map((name) => [name, valueOf(settingsType, remote, name)])),
  });
  const scalarNames = (settingsType, document) =>
    APPEARANCE_SCALAR_FIELDS.filter((field) => field.settingsType === settingsType
      && (!field.onlyIfPresent || Object.hasOwn(document, field.name))).map((field) => field.name);
  const publishingDocument = document => ({
    ...document,
    footerSettings: Object.fromEntries(
      APPEARANCE_FOOTER_FIELDS.map(field => [field.name, document.footerSettings?.[field.name] ?? field.default]),
    ),
  });
  return [
    owned(
      SETTINGS_TYPE_TAPROOT_STYLES,
      validated.style,
      projected[SETTINGS_TYPE_TAPROOT_STYLES],
      [...THEME_SETTINGS, ...scalarNames(SETTINGS_TYPE_TAPROOT_STYLES, validated.style)],
    ),
    owned(SETTINGS_TYPE_BRAND, validated.brand, projected[SETTINGS_TYPE_BRAND], scalarNames(SETTINGS_TYPE_BRAND, validated.brand)),
    owned(
      SETTINGS_TYPE_SITE_HEADER,
      validated.header,
      projected[SETTINGS_TYPE_SITE_HEADER],
      scalarNames(SETTINGS_TYPE_SITE_HEADER, validated.header),
    ),
    owned(
      SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
      publishingDocument(validated.publishing),
      publishingDocument(projected[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]),
      [...scalarNames(SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, validated.publishing), "footerSettings"],
    ),
  ];
}

/** The JSON paths at which each settings file differs from the site, remote first. */
function describeDifferences(validated, projected) {
  return ownedDocuments(validated, projected).map((document_) => {
    const differences = describeJsonDifferences(document_.remote, document_.local);
    return {
      file: document_.file,
      paths: differences.paths,
      ...(differences.truncated ? { truncated: true } : {}),
    };
  });
}

/** The refusal for a workspace pulled before the presentation baseline existed. */
export function presentationPullRequired() {
  return new SiteAuthoringError(
    "theme.pull_required",
    "The pull manifest records no presentation baseline, so this push has no revision to be fenced by. Run "
      + "'taproot-site pull' against a Taproot that serves the atomic presentation save, then retry 'theme push'.",
    { field: "presentation.revision" },
  );
}

/** The refusal for a presentation that moved since the pull, naming where the two differ. */
export function presentationMovedRefusal({ baseline, current, differences }) {
  return new SiteAuthoringError(
    "theme.concurrent_modification",
    `The site's presentation changed after this workspace was pulled (revision ${baseline.revision} → `
      + `${current.revision}), so nothing was written. Keep copies of the edited settings files, run `
      + "'taproot-site pull' to refresh the baseline, re-apply the edits, and push again; the paths below name "
      + "where the workspace and the site now differ.",
    {
      field: "revision",
      alternatives: differences.filter((entry) => entry.paths.length > 0).map((entry) => entry.file),
    },
  ).withDifferences(differences.flatMap((entry) => entry.paths.map((path) => `${entry.file}:${path}`)));
}

/** The context the site holds after this push: a workspace without the field keeps the site's, and "" clears it. */
function effectiveContext(validated, current, name) {
  return validated.publishing[name] ?? current?.sitePublishingPreferences?.[name] ?? "";
}

/** The three place review contexts as the site will hold them (TR01473), in the names the checks take. */
function effectivePlaceContexts(validated, current) {
  return {
    placeCardContext: effectiveContext(validated, current, "placeCardContext"),
    placeVerdictContext: effectiveContext(validated, current, "placeVerdictContext"),
    saveButtonContext: effectiveContext(validated, current, "saveButtonContext"),
  };
}

function checkPublishingDestinations(publishing, previous, manifest, current) {
  if (publishing.tagDestinations !== undefined) {
    checkTagDestinationTargets(
      publishing.tagDestinations,
      previous.tagDestinations,
      manifest,
      undefined,
      tagDestinationCatalogSlugs(current.tagDestinationCatalog),
    );
  }
  if (publishing.recipeMetadataDestinations !== undefined) {
    checkTagDestinationTargets(
      publishing.recipeMetadataDestinations,
      previous.recipeMetadataDestinations,
      manifest,
      undefined,
      undefined,
      true,
    );
  }
  if (publishing.placeTaxonomy !== undefined) {
    checkPlaceTaxonomyTargets(
      publishing.placeTaxonomy,
      previous.placeTaxonomy,
      manifest,
    );
  }
}

async function validatePresentationReferences(style, current, { manifest, workspaceDir, artworkProblems }) {
  // A caller that reports every problem (plan) passes a list; the rest stop at the first refusal.
  try {
    requireArtworkReferences(style, current);
  } catch (error) {
    if (artworkProblems === undefined || !(error instanceof SiteAuthoringError)) throw error;
    artworkProblems.push(error);
  }
  // A folder's card colors live in its page source, which only the workspace can show.
  if (workspaceDir !== undefined) {
    requireFolderCardContexts(style, current, await readWorkspaceFolderCardContexts(workspaceDir, manifest));
  }
}

function previousArticleEndSettings(snapshot, { articleEnd, style }, definitions) {
  const options = articleEnd === undefined ? { definitions, style } : undefined;
  return resolveArticleEndWorkspace(snapshot?.document, options);
}

/**
 * What pushing this validated presentation would do, from one fresh read of
 * the site: the JSON paths that differ, whether the pull's baseline is still
 * current, and whether a save whose response was lost would be replayed.
 * `theme push` and `plan` both decide from this (TR00823).
 */
export async function comparePresentation(
  client,
  siteId,
  validated,
  manifest,
  surface,
  { plannedPages, onProgress = () => {}, workspaceDir, artworkProblems } = {},
) {
  requireStandardPublishingSurface(validated.publishing, surface);
  requireStandardAppearanceSurface(validated.scalarOperations, surface);
  const baseline = readPresentationBaseline(manifest);
  let current;
  try {
    current = await getSitePresentation(client, siteId);
  } catch (error) {
    throw translateServerSupport(error, "read");
  }
  requireSurfaceContexts({
    lightTheme: validated.style.lightTheme,
    darkTheme: validated.style.darkTheme,
    headerContext: validated.header.context,
    footerContext: validated.footerPresentation.context,
    // A workspace without the field keeps the site's choice, so that choice must still be declared.
    listingCardContext: effectiveContext(validated, current, "listingCardContext"),
    ...effectivePlaceContexts(validated, current),
  }, current);
  await validatePresentationReferences(validated.style, current, { manifest, workspaceDir, artworkProblems });
  const stale = baseline !== undefined && baseline.revision !== current.revision;
  // A save this workspace sent and never heard back from (TR00807). When the
  // change set about to go is the same one, a moved revision is not evidence
  // of a concurrent edit: it is what that save leaves behind when it
  // committed. Replaying it under the baseline it was sent with lets the site
  // answer already-current, or apply it if it never committed; anything else
  // it refuses itself. A pending record for a different change set proves
  // nothing about the site and takes the ordinary path.
  const reusable = readReusablePresentation(current);
  if (validated.reusableBlocks === undefined) requireRetainedReusableContexts(reusable.blocks, validated.style);
  if (validated.reusableBlocks !== undefined) {
    requireReusableSurface(surface);
    if (reusable.blocks === undefined) {
      throw new SiteAuthoringError("theme.reusable_blocks_unsupported", "This site did not supply editable reusable blocks.", {
        field: REUSABLE_BLOCKS_FILE,
      });
    }
  }
  const reusableBlocks = resolveReusableWorkspace(validated.reusableBlocks, reusableWorkspaceEvidence(reusable));
  const reusableChanges = reusableBlockChanges(reusableBlocks, reusable.blocks);
  const reusableTargets = checkReusableWorkspaceTargets(validated.reusableBlocks, manifest, plannedPages);
  const articleEndSnapshot = readArticleEndPresentation(current);
  if (validated.articleEnd !== undefined && articleEndSnapshot === undefined) {
    throw new SiteAuthoringError("theme.article_end_unsupported", "This site did not supply editable article-end settings.", {
      field: ARTICLE_END_FILE,
    });
  }
  const definitions = reusableBlocks ?? reusable.blocks;
  const tags = articleEndSnapshot?.tags;
  const previousArticleEnd = previousArticleEndSettings(articleEndSnapshot, validated, definitions);
  const articleEnd = resolveArticleEndWorkspace(validated.articleEnd, { definitions, tags, onProgress });
  const articleChanges = articleEnd === undefined ? undefined : articleEndChanges(
    previousArticleEnd,
    articleEnd, reusable.blocks, definitions, tags,
  );
  const pending = readPendingPresentationSave(manifest);
  const formPresentationChanged = reusableFormPresentationChanged(reusableBlocks, reusable.blocks);
  if (formPresentationChanged) {
    requireKnownReusableFormPresentation(reusableBlocks, reusable.blocks, manifest.reusableBlocks?.formReferences);
    if (current.formPlacementPresentationWritesEnabled !== true) {
      throw new SiteAuthoringError("theme.form_presentation_writes_unavailable",
        "Reusable form presentation is available on Standard sites.", {
          field: REUSABLE_BLOCKS_FILE,
        });
    }
  }
  const sentBefore = candidate => pending !== undefined && pending.changeSetHash === computePresentationChangeSetHash(candidate);
  const fullChangeSet = buildChangeSet(validated, reusableBlocks, articleEnd);
  const fullMarkedChangeSet = { ...fullChangeSet, reusableFormPresentationEdit: true };
  // A lost-response retry keeps a clear the save already made, so the hash is judged on the unfiltered sets first.
  const baseChangeSet = sentBefore(fullChangeSet) ? fullChangeSet : withoutIdleOptionalStyles(fullChangeSet, current);
  const markedChangeSet = sentBefore(fullMarkedChangeSet)
    ? fullMarkedChangeSet
    : { ...baseChangeSet, reusableFormPresentationEdit: true };
  // A committed save may already hold the proposed copy while its response was lost.
  const replayMarked = reusableBlocks !== undefined && pending !== undefined
    && pending.changeSetHash === computePresentationChangeSetHash(markedChangeSet);
  const changeSet = formPresentationChanged || replayMarked ? markedChangeSet : baseChangeSet;
  const changeSetHash = computePresentationChangeSetHash(changeSet);
  const replayable = pending !== undefined && pending.changeSetHash === changeSetHash;
  const projected = Object.fromEntries(SETTINGS_GROUPS.map((group) => [
    group.settingsType, projectSettingsGroup(group, current),
  ]));
  checkPublishingDestinations(validated.publishing, projected[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES], manifest, current);
  const differences = describeDifferences(validated, projected);
  if (reusableChanges !== undefined) {
    const paths = Object.values(reusableChanges).flatMap((rows) => rows.map(({ key }) => `blocks.${key}`));
    differences.push({ file: REUSABLE_BLOCKS_FILE, paths });
  }
  if (articleChanges !== undefined) {
    const paths = [];
    if (articleChanges.current.defaultCta !== articleChanges.proposed.defaultCta) paths.push("defaultCtaKey");
    if (articleChanges.proposed.defaultBandChanged) paths.push("defaultBand");
    if (JSON.stringify(articleChanges.current.rules) !== JSON.stringify(articleChanges.proposed.rules)) paths.push("rules");
    if (paths.length === 0) paths.push("rules");
    differences.push({ file: ARTICLE_END_FILE, paths });
  }
  return {
    baseline,
    current,
    currentFooter: projected[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES].footerSettings,
    stale,
    changeSet,
    changeSetHash,
    pending,
    replayable,
    replaying: stale && replayable,
    differences,
    reusableChanges,
    reusableTargets,
    definitions,
    savedArticleEnd: previousArticleEnd,
    articleChanges,
    changed: differences.some((entry) => entry.paths.length > 0 || entry.truncated === true),
  };
}

function formBorderChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "formBoxBorderColor");
  return operation !== undefined && operation.value !== (current.sitePublishingPreferences?.formBoxBorderColor ?? "");
}

function formWidthChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "formBoxWidth");
  return operation !== undefined && operation.value !== normalizeFormWidth(current.sitePublishingPreferences?.formBoxWidth);
}

function surfaceStylesChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "surfaceStyles");
  return operation !== undefined && operation.value !== (current.styleSettings?.surfaceStyles ?? "");
}

/**
 * Refuses a changed form or surface style on a site that is not Standard. A session made from `TAPROOT_SITE_KEY` may
 * not know the site's surface, so the site's own answer decides (TR01641).
 */
export function requireStandardSiteForStyles({ changeSet: { settings }, current }) {
  if (current.formPlacementPresentationWritesEnabled === true) return;
  if (surfaceStylesChanged(settings, current)) {
    throw new SiteAuthoringError("theme.surface_styles_unsupported", "Surface styles are available on Standard sites.", {
      field: "taproot-styles.surfaceStyles",
    });
  }
  if (formWidthChanged(settings, current)) throw formWidthUnsupported();
  if (formBorderChanged(settings, current)) {
    throw new SiteAuthoringError("theme.form_border_unsupported", "Form border color is available on Standard sites.", {
      field: "site-publishing-preferences.formBoxBorderColor",
    });
  }
}

function reportPushWarnings(themes, onProgress, paints = statusWarningPaints(themes.warnings)) {
  for (const warning of themes.warnings) {
    onProgress(`Espalier warning: ${warning}`);
    for (const line of statusPaintLines(paints, warning)) onProgress(line);
  }
  if (themes.warningsTruncated) {
    const hidden = themes.warningCount - themes.warnings.length;
    onProgress(
      `${hidden} more Espalier warning(s) not shown; resolve the ones above and run theme push --dry-run to see them.`,
    );
  }
  return {
    items: themes.warnings,
    count: themes.warningCount,
    ...(themes.warningsTruncated ? { truncated: true } : {}),
  };
}

async function completePushWarnings(appearance, resources, onProgress, chromeDependencies, usageRead) {
  const { themes } = appearance;
  const { warnings, skippedNavigationLinks } = await completeChromeReport({
    themes,
    appearance,
    resources,
  }, chromeDependencies);
  const bounded = withChromeWarnings(themes, warnings);
  const paints = statusWarningPaints(bounded.warnings, { usage: usageRead?.usage });
  const reported = reportPushWarnings(bounded, onProgress, paints);
  for (const line of [...notCountedLine(usageRead?.skipped), ...usageUnavailableLine(usageRead?.unavailable)]) onProgress(line);
  if (skippedNavigationLinks?.count > 0) onProgress(describeSkippedLinks(skippedNavigationLinks));
  return {
    warnings: reported,
    ...statusPaintFields(bounded.warnings, paints),
    ...(usageRead?.skipped === undefined ? {} : { contextUsageSkipped: usageRead.skipped }),
    ...(skippedNavigationLinks?.count > 0 ? { skippedNavigationLinks } : {}),
  };
}

function matchesPendingSave(pending, { expectedRevision, changeSetHash }) {
  return pending?.expectedRevision === expectedRevision && pending.changeSetHash === changeSetHash;
}

async function saveComparedPresentation(session, comparison) {
  const { client, config, siteId, onProgress } = session;
  const { baseline, changeSet, changeSetHash, pending, replaying } = comparison;
  const expectedRevision = replaying ? pending.expectedRevision : baseline.revision;
  if (replaying) {
    onProgress(
      `Replaying the presentation save recorded${pending.startedAt === undefined ? "" : ` at ${pending.startedAt}`} `
        + "whose response was lost, under the baseline it was sent with: a save that committed is answered as "
        + "already current and nothing is applied twice; one that did not commit is applied.",
    );
  }
  // Recorded before the request so a lost response leaves a record the next
  // run can replay; the manifest write that follows an answer replaces it.
  const pendingSave = { expectedRevision, changeSetHash };
  if (!matchesPendingSave(pending, pendingSave)) {
    await recordPendingPresentationSave(config.workspaceDir, siteId, {
      ...pendingSave,
      startedAt: new Date(session.now()).toISOString(),
    });
  }

  let saved;
  try {
    saved = await withRefusalGuidance(onProgress, "theme push", async () =>
      await saveSitePresentation(client, siteId, {
        expectedRevision,
        ...changeSet,
      }));
  } catch (error) {
    if (error instanceof SiteAuthoringError && error.code === "transport.mutation_ambiguous") {
      onProgress(
        "The save ended without an authoritative response and is recorded as pending. Run 'taproot-site theme "
          + "push' again with the same settings files: a save that committed is answered as already current and "
          + "nothing is applied twice; one that did not is applied.",
      );
      throw translateSaveRefusal(error);
    }
    // Only a fence refusal proves nothing committed; it drops the pending
    // record so a later run compares against the site rather than replaying
    // under a baseline the site already judged. Any other error keeps it: the
    // server commits the presentation before it derives favicon renditions,
    // so an error answered after that commit has moved the revision, and the
    // record is what lets the next run of the same change set be answered as
    // already current instead of refused as someone else's edit.
    if (
      error instanceof ApiError && error.hasField("ExpectedRevision")
    ) {
      await clearPendingPresentationSave(config.workspaceDir, siteId);
    } else {
      onProgress(
        "The save was answered with an error after it may have committed; it stays recorded as pending, and running "
          + "'taproot-site theme push' again with the same settings files settles it either way.",
      );
    }
    throw translateSaveRefusal(error);
  }
  return saved;
}

async function pinSavedArticleEndRules(workspaceDir, source, submitted, saved, authoringSurface) {
  const pins = new Map();
  for (const [index, rule] of (source?.rules ?? []).entries()) {
    if (rule.tag === undefined || rule.tagId !== undefined) continue;
    const tagId = submitted?.rules[index]?.tagId;
    if (tagId === undefined || !saved?.rules.some(row => row.template === rule.template && row.tagId === tagId)) {
      throw new SiteAuthoringError("api.article_end_contract", "Taproot did not confirm an article-end rule’s tag.", {
        field: ARTICLE_END_FILE,
      });
    }
    pins.set(`${rule.template}/${rule.tag}`, tagId);
  }
  if (pins.size === 0) return;
  const current = await readArticleEndWorkspace(workspaceDir, authoringSurface);
  if (current === undefined) return;
  let changed = false;
  const rules = current.rules.map(rule => {
    if (rule.tag === undefined || rule.tagId !== undefined) return rule;
    const tagId = pins.get(`${rule.template}/${rule.tag}`);
    if (tagId === undefined) return rule;
    changed = true;
    return { ...rule, tagId };
  });
  if (changed) await writeWorkspaceJson(workspaceDir, ARTICLE_END_FILE, { ...current, rules });
}

async function adoptSavedFooter(workspaceDir, siteId, presentation, publishing, articleEnd, changeSet, authoringSurface) {
  const savedFooter = presentation.sitePublishingPreferences?.footerSettings;
  if (!isPlainObject(savedFooter)) {
    throw new SiteAuthoringError(
      "api.footer_settings_contract",
      "Taproot returned no footer document with the saved presentation.",
      { field: "footerSettings" },
    );
  }
  // The publishing document is rewritten from the site's copy — footer prose,
  // links and imagery always come from there — and both baselines advance
  // from the same response. Committed remotely before either local write, so
  // a failure here leaves a stale baseline that refuses the next push rather
  // than one that overwrites the save.
  const savedReusable = readReusablePresentation(presentation);
  if (changeSet.reusableFormPresentationEdit === true && (savedReusable.blocks === undefined ||
    reusableFormPresentationChanged(changeSet.reusableBlockDefinitions.blocks, savedReusable.blocks))) {
    throw new SiteAuthoringError("api.reusable_blocks_contract",
      "Taproot did not confirm the reusable Form presentation. Pull settings to check the saved definition.",
      { field: REUSABLE_BLOCKS_FILE });
  }
  const projectedFooter = projectFooterSettingsForWorkspace(savedFooter);
  const savedArticleEnd = readArticleEndPresentation(presentation);
  requireSavedArticleEndBands(changeSet.articleEnd, savedArticleEnd?.document);
  await pinSavedArticleEndRules(workspaceDir, articleEnd, changeSet.articleEnd, savedArticleEnd?.document, authoringSurface);
  const { tagDestinations, recipeMetadataDestinations } = presentation.sitePublishingPreferences ?? {};
  const settings = { ...publishing, footerSettings: projectedFooter };
  for (const [name, destinations] of Object.entries({ tagDestinations, recipeMetadataDestinations })) {
    if (destinations !== undefined || settings[name] !== undefined) settings[name] = destinations ?? {};
  }
  await writeWorkspaceJson(
    workspaceDir,
    `${SETTINGS_DIRECTORY}/${SETTINGS_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]}`,
    {
      entityId: siteId,
      settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
      settings,
    },
  );
  await advanceFooterManifest(workspaceDir, siteId, projectedFooter, undefined, {
    presentationRevision: presentation.revision,
    tagDestinations,
    recipeMetadataDestinations,
    authoredTagSlugs: tagDestinationCatalogSlugs(presentation.tagDestinationCatalog),
    reusableBlocks: reusableWorkspaceEvidence(savedReusable),
    articleEndTags: savedArticleEnd?.tags,
    articleEndOwnedImages: savedArticleEnd === undefined ? undefined : articleEndImageIds(savedArticleEnd.document),
  });
  return projectedFooter;
}

function requireCurrentPresentation(comparison, onProgress) {
  if (comparison.stale && !comparison.replaying) {
    // Report the paths that differ before sending a request that could write.
    if (comparison.pending !== undefined) {
      onProgress(
        "The manifest records an earlier save of a different change set whose response was lost; the site may hold "
          + "it. The pull that refreshes the baseline shows what the site holds now.",
      );
    }
    throw presentationMovedRefusal(comparison);
  }
}

function reportPresentationDryRun({ baseline, changed, current, replaying, stale }, onProgress) {
  if (!changed) onProgress("The workspace's presentation matches the site; a theme push would change nothing.");
  if (baseline === undefined) {
    onProgress(
      "The pull manifest records no presentation baseline; a push would refuse until the workspace is re-pulled.",
    );
  } else if (replaying) {
    onProgress(
      `The site's presentation revision moved since this workspace was pulled (${baseline.revision} → `
        + `${current.revision}), and the manifest records a save of this same change set whose response was `
        + "lost; a push would replay it under its original baseline rather than refuse.",
    );
  } else if (stale) {
    onProgress(
      `The site's presentation revision moved since this workspace was pulled (${baseline.revision} → `
        + `${current.revision}); a push would be refused. Keep copies of the edited files, pull, and re-apply.`,
    );
  }
}

async function readThemeUsage(validated, comparison, resources, content, onProgress) {
  // Use one pre-save workspace walk for both placement references and context usage.
  const surfaces = createSurfaceCheck({ presentation: validated, theme: comparison, manifest: resources.manifest, onProgress });
  const needsContexts = hasContextScopedStatusWarning(validated.themes.warnings);
  let usageRead;
  if (needsContexts || surfaces.needsPages) usageRead = await readWorkspaceContextUsage({
    surfaces,
    workspaceDir: resources.workspaceDir,
    siteId: resources.siteId,
    // The candidate theme's full shared list, so a page naming a context only the candidate defines still counts.
    themeContexts: sharedThemeContextNames(validated.style.lightTheme, validated.style.darkTheme),
    reusableDefinitions: validated.reusableBlocks,
    manifest: resources.manifest,
    mediaManifest: resources.mediaManifest,
    header: validated.header,
    footerSettings: validated.publishing?.footerSettings,
    listingCardContext: effectiveContext(validated, comparison.current, "listingCardContext"),
    ...effectivePlaceContexts(validated, comparison.current),
    content,
    contexts: contextScopedNames(validated.themes.warnings),
  }).catch(() => undefined);
  return { surfaceWarnings: surfaces.finish(usageRead), usageRead: needsContexts ? usageRead : undefined };
}

export async function themePush(invocation, chromeDependencies) {
  const resolved = await resolveSiteSession(invocation);
  const { config, siteId } = resolved;
  const dryRun = invocation.dryRun === true;
  const appearanceContext = await readAppearanceWorkspaceContext(config.workspaceDir, siteId);
  const validated = await validateThemeWorkspace(
    config.workspaceDir,
    siteId,
    appearanceContext.knownImageIds,
    undefined,
    {
      deferContextValidation: true,
      deferArtworkReferences: true,
      authoringSurface: config.authoringSurface ?? appearanceContext.manifest?.authoringSurface,
      mediaManifest: appearanceContext.mediaManifest,
    },
  );
  const { publishing, scalarOperations } = validated;
  // The save's response replaces the workspace footer document, so refuse
  // while it still carries footer-content edits that footer push has not
  // saved. Context-only differences are theme push's own to write.
  if (!dryRun) requireFooterContentPushed(appearanceContext.footer, publishing.footerSettings);
  const proposedFooter = dryRun && hasFooterContentEdits(appearanceContext.footer, publishing.footerSettings)
    // Shape and images only: the chrome inventory classifies page targets, and footer push checks membership.
    ? validateFooterDocument(publishing.footerSettings, { knownImageIds: appearanceContext.knownImageIds })
    : undefined;
  const baseline = readPresentationBaseline(appearanceContext.manifest);
  if (!dryRun && baseline === undefined) {
    throw presentationPullRequired();
  }
  const session = await resolved.open();
  const { client, onProgress } = session;
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_THEME_PUSH);
  onProgress(`Validated the complete light/dark theme pair and ${scalarOperations.length} appearance settings.`);
  let comparison;
  let resources;
  let usageRead;
  let surfaceWarnings;
  let saved;
  try {
    // Both modes check the complete proposed context state against the site.
    comparison = await withRefusalGuidance(
      onProgress,
      "theme push",
      async () =>
        await comparePresentation(client, siteId, validated, appearanceContext.manifest, session.surface, {
          onProgress,
          workspaceDir: config.workspaceDir,
        }),
    );
    requireStandardSiteForStyles(comparison);
    if (!dryRun) requireCurrentPresentation(comparison, onProgress);

    // Keep the optional snapshot on this side of the save. Report completion
    // never reads settings or manifests after the response has arrived.
    resources = await captureChromeResources({ ...appearanceContext, siteId, workspaceDir: config.workspaceDir });
    ({ surfaceWarnings, usageRead } = await readThemeUsage(validated, comparison, resources, invocation.content, onProgress));
    if (!dryRun) saved = await saveComparedPresentation(session, comparison);
  } catch (error) {
    reportPushWarnings(validated.themes, onProgress);
    throw error;
  }
  const { current, stale, pending, replayable, replaying, differences, changed, reusableChanges, reusableTargets, articleChanges } = comparison;
  reportReusableChanges(reusableChanges, onProgress);
  reportInertPageSheetFields(validated.style, onProgress);
  reportPageArtworkWarnings(
    validated,
    { current, manifest: appearanceContext.manifest, mediaManifest: resources.mediaManifest },
    onProgress,
  );
  reportInertRuleArrangement(validated.style, onProgress, current.styleSettings);
  const reusableBlocks = await reusableWorkspaceReport(validated.reusableBlocks, validated.style, reusableTargets, onProgress);

  const { manifest } = appearanceContext;
  const finish = result => {
    const withBlocks = appendReusableBlockReport(result, reusableBlocks, onProgress, reusableChanges);
    return appendSurfaceWarnings(reportArticleEndChanges(withBlocks, articleChanges, onProgress), surfaceWarnings);
  };

  if (dryRun) {
    const proposedPublishing = { ...current.sitePublishingPreferences, ...publishing };
    const tagDestinationWarnings = reportTagDestinationWarnings(missingTagDestinations(proposedPublishing, manifest), onProgress);
    const footerContent = proposedFooter === undefined
      ? undefined
      : compareFooterContent(appearanceContext.footer, comparison.currentFooter, proposedFooter);
    const pushWarnings = await completePushWarnings(
      validated,
      {
        ...resources,
        footerSettings: proposedFooter ?? comparison.currentFooter,
        presentation: current,
        badgeSettings: proposedPublishing,
      },
      onProgress,
      chromeDependencies,
      usageRead,
    );
    for (const entry of differences) {
      if (entry.paths.length === 0 && entry.truncated !== true) continue;
      onProgress(`${entry.file} differs at: ${entry.paths.join(", ")}${entry.truncated ? ", and more" : ""}.`);
    }
    // A dry run judges the footer and the layers as the push would leave them.
    reportInertFooterArtwork(effectiveFooterArtwork(validated.style, current), proposedFooter ?? comparison.currentFooter, onProgress);
    if (footerContent !== undefined) {
      reportFooterPreview(footerContent, onProgress);
      onProgress("Run footer push to save footer content before a live theme push.");
    }
    reportPresentationDryRun({ baseline, changed, current, replaying, stale }, onProgress);
    onProgress("Dry run: nothing was written.");
    const result = fitChromeAdditions(successResult(VERB_THEME_PUSH, siteId, {
      dryRun: true,
      revision: {
        ...(baseline === undefined ? {} : { baseline: baseline.revision }),
        current: current.revision,
        stale: baseline === undefined ? undefined : stale,
      },
      ...(pending === undefined ? {} : {
        pendingSave: {
          ...(pending.startedAt === undefined ? {} : { startedAt: pending.startedAt }),
          sameChangeSet: replayable,
        },
      }),
      changed,
      differences,
      ...(footerContent === undefined ? {} : { footerContent }),
      ...(tagDestinationWarnings === undefined ? {} : { tagDestinationWarnings }),
      ...pushWarnings,
    }));
    return finish(result);
  }

  const { presentation, applied } = saved;
  const projectedFooter = await adoptSavedFooter(
    config.workspaceDir, siteId, presentation, publishing, validated.articleEnd, comparison.changeSet, session.surface,
  ).catch((error) => {
    reportPushWarnings(validated.themes, onProgress);
    throw error;
  });
  // A live push judges what the site now holds, so a footer switched off elsewhere still shows the note.
  reportInertFooterArtwork(presentation.styleSettings?.footerArtwork, projectedFooter, onProgress);
  const pushWarnings = await completePushWarnings(
    {
      ...validated,
      footerPresentation: { context: projectedFooter.context, logoVariant: projectedFooter.logoVariant },
    },
    { ...resources, footerSettings: projectedFooter, presentation },
    onProgress,
    chromeDependencies,
    usageRead,
  );
  onProgress(
    applied
      ? "Saved the complete presentation in one transaction: surface contexts and logo choices, appearance settings, and both "
        + "themes."
      : "The site already held this presentation; nothing was written and the baseline was refreshed.",
  );

  // A retained width travels with the atomic save even when another setting was edited.
  const widthChanged = formWidthChanged(comparison.changeSet.settings, current);
  const surfacesChanged = surfaceStylesChanged(comparison.changeSet.settings, current);
  const written = [
    ...APPEARANCE_FOOTER_FIELDS.map(field => `footerSettings.${field.name}`),
    ...comparison.changeSet.settings.filter(({ setting }) => setting !== "formBoxWidth" || widthChanged)
      .filter(({ setting }) => setting !== "surfaceStyles" || surfacesChanged)
      .map(({ settingsType, setting }) => `${settingsType}.${setting}`),
  ];
  const result = fitChromeAdditions(successResult(VERB_THEME_PUSH, siteId, {
    applied,
    revision: presentation.revision,
    written: boundedList(written, 100),
    ...pushWarnings,
  }));
  return finish(result);
}
