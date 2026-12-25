import { placeDetails } from "../place-structured-data.js";
import { NEW_AUTHORING_PAGE, setStructuredData, translateStructuredDataRefusal } from "../structured-data-api.js";
import { parseAuthoredPageJson, parseStructuredData, requireStructuredDataPlace, STRUCTURED_DATA_FRONT_MATTER_EXAMPLE, validateStructuredData } from "../structured-data.js";
import {
  completedWritesForDescribe,
  describedImagesBlock,
  describeMissingImages,
  evaluateImagePrecheck,
  fitPrecheckToBudget,
  placedImageIdsForPages,
  planImageDescriptions,
  readImageRecords,
} from "../site-health-precheck.js";
import {
  FOLDER_CARD_CONTEXT_RELEASE,
  taprootLacksFolderCardContext,
  taprootLacksPagePersonFields,
  taprootOutdatedError,
} from "../cli-release.js";
import {
  createPage,
  getPage,
  PAGE_STATUS_DRAFT,
  importVideoEmbedPoster,
  isGonePage,
  listSitePages,
  listVideos,
  IMAGE_PROCESSING_STATE_COMPLETE,
  listSiteAuthors,
  posterFromImage,
  translateAuthorRefusal,
  translateCardContextRefusal,
  updatePage,
  withRefusalGuidance,
} from "../api.js";
import {
  AUTHORS_FILE_NAME,
  authorConflictMessage,
  authorKnown,
  parseAuthorReference,
  projectAuthorsForWorkspace,
  readAuthorsDocument,
} from "../authors-contract.js";
import { BATCHED_APPROVAL_SEQUENCE, legalApprovalStep, pageApprovalSequence, VERB_PAGES_PUSH } from "../constants.js";
import { normalizeColumnsBody, validateColumnsBody } from "../_shared/free-form-columns.js";
import { columnProblem } from "../content/validate-document.js";
import { APPEARANCE_FILES, APPEARANCE_SCALAR_FIELDS, appearanceScalarInput } from "../appearance-contract.js";
import { isPlainObject } from "../content/vocabulary.js";
import { appendSurfaceWarnings, plannedSurfaceWarnings } from "../surface-reference-warnings.js";
import { missingThemeSettings, readBoundSettingsDocument } from "./theme-push.js";
import { autolinkWarnings } from "../content/link-warnings.js";
import { appendReusablePlacementReport, checkLiveReusablePlacements, normalizeReusablePlacements, requireSupportedReusablePlacements } from "../reusable-placements.js";
import { authoringV3PageBaseline, hasRecordedAuthoringV3Values } from "../authoring-v3.js";
import { formPresentationHash, liveFormIndexReader, placedFormKeys, withFormIds } from "../form-references.js";
import { workspaceFormKeys } from "../forms-workspace.js";
import { latestPostsTagProblems } from "../latest-posts-tags.js";
import { ApiError } from "../transport.js";
import { waitForProcessing } from "./media-upload.js";
import { refreshAuthorsFile } from "./authors.js";
import { outcomeUnknown, SiteAuthoringError } from "../errors.js";
import { DESCRIPTION_MAXIMUM_LENGTH, DESCRIPTION_WARN_LENGTH, descriptionWarnings } from "../page-metadata.js";
import { pushSiteFindings } from "../site-check-findings.js";
import { stableJson } from "../footer-draft-hash.js";
import { readArticleEndWorkspace } from "../article-end-settings.js";
import { articleEndBaselineAfterWrite, articleEndWriteIntent, preflightArticleEndWrites, translateArticleEndRefusal } from "../page-article-end.js";
import { outgoingTagIntent, preflightPageTagWrites, tagBaselineAfterWrite, translatePageTagRefusal } from "../page-tag-writes.js";
import { formPresentationWriteIntent, preflightFolderCardContexts, preflightPagePresentationWrites, translateFormPresentationRefusal } from "../page-form-presentation.js";
import { CHECK_AREA, appendAll, attachProblemsFile, collectProblems, planStale, problemsOf, refuseProblems, withFullProblems } from "../problems.js";
import { RUNTIME_MIRROR_PATH_REASON, isRuntimeMirrorPath } from "../reserved-paths.js";
import { boundedByBytes, openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { SETTINGS_TYPE_TAPROOT_STYLES } from "../settings-catalog.js";
import {
  changedGeneratedIdentity,
  contentDocuments,
  COVER_IMAGE_UNUSED_MESSAGE,
  documentTemplate,
  folderCardContext,
  generatedMarkdownFault,
  legalMarkdownFault,
  legalIdentity,
  supportsAuthoredTags,
  workspaceDocumentFromPage,
  TEMPLATE_ALBUM,
  TEMPLATE_ARTICLE,
  TEMPLATE_LEGAL,
  TEMPLATE_PLACE_REVIEW,
  generatedPageDescription,
  generatedPageTitle,
  placedVideoIds,
  posterlessVideoEmbeds,
  declaredPublishAt,
  freeFormPersonFromFields,
  requireDisplayAuthor,
  requireKeys,
  requireStructuredDataPerson,
  FRONT_MATTER_KEYS,
  PAGE_TEMPLATES,
  requireArticleEnd,
  requireTemplateName,
  RETIRED_GENERATED_PAGE_KINDS,
  isFreeFormTemplateType,
  isLegalTemplateType,
  sentDisplayAuthor,
  sentDisplayDate,
  sentStructuredDataPerson,
  TEMPLATE_FREE_FORM,
  TEMPLATE_GENERATED,
  templateFrontMatterFault,
  typedDocumentFromJson,
  typedDocumentFromMarkdown,
  requireRecipeStepDocuments,
  TEMPLATE_RECIPE,
  unusedCoverImageId,
  unsupportedRestrictedNode,
  wirePageFields,
  wireTemplate,
} from "../typed-pages.js";
import { reportCanceledSchedules, reportSchedulesToCancel } from "../page-schedules-api.js";
import { planPublishAt, publishAtBaseline, publishAtWarnings } from "../publish-at.js";
import { legalRoleRefusal, testerTermsNonLegalPathRefusal } from "../legal-roles.js";
import { requireDeclaredCardContext } from "../theme-validation.js";
import {
  hasNamedFreeFormSectionContext,
  sharedThemeContextNames,
  validateFreeFormSectionContexts,
} from "../content/free-form-sections.js";
import { CONTENT_ERROR_CODES } from "../content/vocabulary.js";
import {
  displayPagePath,
  deleteWorkspaceFile,
  internalPageObservedRevisionFile,
  MEDIA_MANIFEST_FILE_NAME,
  normalizeAuthoredTagBaseline,
  normalizePageBodyRevision,
  normalizePagePath,
  pageEntryMetadata,
  PAGE_SOURCE_EXTENSIONS,
  PAGE_SOURCE_FORMAT_MARKDOWN,
  PAGE_SOURCE_FORMAT_PROSEMIRROR,
  PAGE_WORKSPACE_MODE_EDITABLE,
  pageSourceFormat,
  pageSourceRegistry,
  PAGES_DIRECTORY,
  readManifest,
  readMediaManifest,
  readObservedPageRecord,
  readWorkspaceFile,
  readWorkspaceJson,
  requireManifestSourceRegistry,
  SAFE_SEGMENT,
  SYSTEM_PAGE_NOT_FOUND_PATH,
  walkWorkspaceFiles,
  WORKSPACE_LIMITS,
  pageContentKey,
  canonicalDocumentHash,
  workspaceContentHash,
  workspaceFileExists,
  workspacePageSourceBodyHash,
  writeManifest,
  writeWorkspaceJson,
  workspaceImageFromReference,
  retiredSourcesByFile,
} from "../workspace.js";

/**
 * `pages push` — create and update pages from the local workspace.
 *
 * The verb runs in two phases, and the split is the point of it. Phase one
 * reads, converts, and *validates every document it will send* without touching
 * the API; phase two sends. The server checks a free-form body only for
 * presence, so a malformed document is accepted, stored, and then fails
 * silently at render — which means a push that validated page three after
 * publishing pages one and two would leave a half-broken site behind. Nothing
 * is sent until everything has passed.
 *
 * **What "everything" means depends on the selection.** With no page path, it
 * is the whole workspace: every authored source is resolved, converted, and
 * validated, and that is the command whose job is to report a page nobody has
 * touched since a contract changed. With page paths, it is those pages. A
 * selection resolves to its source from metadata alone — a manifest entry or a
 * front-matter block — before any document is converted, so an unrelated page
 * carrying an obsolete component shape is never converted at all and cannot
 * block a push it was never part of.
 *
 * Scoping the validation is not scoping the safety. Site binding, manifest
 * integrity, the live create-or-update resolution, system-page rules,
 * target-path uniqueness against the live site, media ownership, and two
 * workspace files claiming one page path all still fail closed for the
 * selection. What narrows is only the set of *other* pages whose bodies this
 * run has an opinion about.
 *
 * Wire facts the body honors:
 * - Home (path `""`) and `404` are seeded system pages: update-only, and their
 *   paths are immutable (`SystemPagePaths.IsPathChangeAllowed`).
 * - A page's template type is immutable after creation, so a source whose
 *   template differs from the live page's is refused rather than sent. The
 *   templates are free-form, article, recipe, album and place review; the
 *   read-only system pages stay out of reach.
 * - Creates are POST and updates are PATCH with a *whole* template, not a patch
 *   mask. Neither is replayed by the transport, so each is issued once and an
 *   ambiguous outcome surfaces as ambiguous.
 */

// Shares of the result's 64 KiB for its lists, whose entries carry page paths
// of any length.
const ITEMS_BYTES = 32 * 1024;
const LIST_BYTES = 8 * 1024;
// A step that names every pushed page stays this small, so a large batch cannot push the result past its bound.
const NEXT_STEP_BYTES = 2 * 1024;
export { outcomeUnknown } from "../errors.js";

/** The creates this workspace sent without hearing back, by page path. */
function pendingCreates(manifest) {
  const recorded = manifest.pendingCreates;
  return recorded !== null && typeof recorded === "object" && !Array.isArray(recorded) ? recorded : {};
}

function pendingCreateFor(manifest, pagePath) {
  return Object.hasOwn(pendingCreates(manifest), pagePath);
}

/** A result list bounded by bytes, as `<name>` plus `<name>Truncated` when cut. */
function reportedList(name, values, budget) {
  const shown = boundedByBytes(values, budget);
  return { [name]: shown.items, ...(shown.truncated ? { [`${name}Truncated`]: true } : {}) };
}
const FRONT_MATTER_FENCE = "---";
const FRONT_MATTER_ENTRY = /^([A-Za-z][A-Za-z0-9_]*)[ \t]*:[ \t]*(.*)$/u;

/**
 * The refusals that mean "this file does not say which page it is".
 *
 * A targeted push records one of these against the file and carries on: a
 * source that declares no page path cannot be the page the selection asked
 * for, so blocking on it is the whole of residual R3. The list is explicit
 * rather than "any error from the read", because a containment refusal, an
 * oversized file, or an unreadable one is not a metadata fault and must still
 * fail closed. A whole-workspace push reports every one of them as before.
 */
const RESOLUTION_METADATA_CODES = new Set([
  "pages.front_matter_missing",
  "pages.front_matter_unterminated",
  "pages.front_matter_invalid",
  "pages.front_matter_unknown",
  "pages.front_matter_duplicate",
  "pages.display_author_invalid",
  "pages.structured_data_inline_json_required",
  "pages.structured_data_person_invalid",
  "pages.metadata_missing",
  "pages.path_missing",
  "pages.path_unsupported",
]);

function documentError(code, message, field) {
  return new SiteAuthoringError(code, message, { field });
}

function structuredDataInlineJsonError(file) {
  return documentError(
    "pages.structured_data_inline_json_required",
    `Write structuredData in '${file}' as one line of inline JSON, such as '${STRUCTURED_DATA_FRONT_MATTER_EXAMPLE}'.`,
    "structuredData",
  );
}

function hasInvalidInlineJson(value) {
  if (value === undefined) return false;
  try {
    JSON.parse(value);
  } catch {
    return true;
  }
  return false;
}

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && (trimmed.startsWith("\"") || trimmed.startsWith("'"))) {
    const quote = trimmed[0];
    if (trimmed.endsWith(quote)) return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * A deliberately tiny front-matter reader: exactly the keys the page contract
 * names (`FRONT_MATTER_KEYS`), and a hard error on anything else. Silently
 * dropping an unrecognized key is how authored metadata disappears without a
 * trace, and the server would never notice.
 */
export function parseFrontMatter(source, file) {
  const lines = source.split(/\r?\n/u);
  if (lines[0]?.trim() !== FRONT_MATTER_FENCE) {
    throw documentError(
      "pages.front_matter_missing",
      `'${file}' must begin with a '---' front-matter block declaring at least a title and a path.`,
      file,
    );
  }
  const closing = lines.findIndex((line, index) => index > 0 && line.trim() === FRONT_MATTER_FENCE);
  if (closing < 0) {
    throw documentError("pages.front_matter_unterminated", `The front-matter block in '${file}' is not closed.`, file);
  }
  // The two faults above are structural: without a delimited block there is
  // nothing here to trust, so they still throw. Everything below is one bad
  // *entry* in a block whose other entries are perfectly readable, and the
  // first of those is carried back rather than thrown — because a file that
  // says `path: about` is a source for `about` even if the next line is
  // nonsense, and dropping it would let a second source for that path be sent
  // as though it were the only one. The caller raises the fault for any page
  // it actually intends to send.
  const values = new Map();
  let tagsLine;
  let previousStructuredDataValue;
  let fault;
  const record = (candidate) => {
    fault ??= candidate;
  };
  for (const [index, line] of lines.slice(1, closing).entries()) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const match = FRONT_MATTER_ENTRY.exec(line);
    if (!match) {
      record(hasInvalidInlineJson(previousStructuredDataValue) ? structuredDataInlineJsonError(file) : documentError(
        "pages.front_matter_invalid",
        `'${file}' has a front-matter line that is not 'key: value'.`,
        file,
      ));
      previousStructuredDataValue = undefined;
      continue;
    }
    const [, key, rawValue] = match;
    previousStructuredDataValue = key === "structuredData" ? rawValue.trim() : undefined;
    if (!FRONT_MATTER_KEYS.has(key)) {
      record(documentError(
        "pages.front_matter_unknown",
        `'${file}' declares unsupported front-matter field '${key}'. `
          + `Supported fields: ${[...FRONT_MATTER_KEYS].join(", ")}.`,
        key,
      ));
      continue;
    }
    // Require an explicit empty value so an unfinished line cannot reset the saved byline (TR01402).
    if (key === "displayAuthor" && rawValue.trim() === "") {
      record(documentError(
        "pages.display_author_invalid",
        `'${file}' declares displayAuthor with no value. Use a site author's handle or write displayAuthor: "" `
          + "to use the owner's default when the owner is a current site member, or to clear the display-author selection otherwise.",
        key,
      ));
      continue;
    }
    if (previousStructuredDataValue === "") {
      record(structuredDataInlineJsonError(file));
      continue;
    }
    const value = key === "articleEnd" || key === "structuredData" ? rawValue.trim() : unquote(rawValue);
    const seen = values.get(key);
    if (seen === undefined) {
      if (key === "tags") tagsLine = index + 1;
      values.set(key, [value]);
      continue;
    }
    record(documentError(
      "pages.front_matter_duplicate",
      `'${file}' declares front-matter field '${key}' twice.`,
      key,
    ));
    seen.push(value);
  }
  // A repeated key is always a fault, but it is not always an *ambiguity*:
  // the same value written twice says exactly one thing. Only genuinely
  // differing values leave nothing to resolve, and those are handed back as
  // candidates rather than dropped, because a file that says either `about`
  // or `elsewhere` is a possible second source for both.
  const fields = new Map();
  const candidates = new Map();
  for (const [key, seen] of values) {
    const distinct = [...new Set(seen)];
    if (distinct.length === 1) fields.set(key, distinct[0]);
    else candidates.set(key, distinct);
  }
  // Which keys are legal depends on the template, so this can only run once
  // every entry has been read. It is a fault on the file like any other bad
  // entry: the path may still be readable.
  let template = TEMPLATE_FREE_FORM;
  if (fields.has("template")) {
    try {
      template = requireTemplateName(fields.get("template"), file);
      if (!fields.has("articleEnd")) {
        if (template === TEMPLATE_GENERATED) record(generatedMarkdownFault(file));
        if (template === TEMPLATE_LEGAL) record(legalMarkdownFault(file));
      }
    } catch (error) {
      record(error);
    }
  }
  if (fields.has("articleEnd")) {
    try {
      requireArticleEnd(template, fields.get("articleEnd"), file, { fromText: true });
    } catch (error) {
      record(error);
    }
  }
  const stray = templateFrontMatterFault(template, [...values.keys()], file);
  if (stray !== undefined) record(stray);
  // A free-form source has no typed document to carry these (TR01465), so they are read, and checked, here.
  let person = {};
  if (template === TEMPLATE_FREE_FORM) {
    try {
      person = freeFormPersonFromFields(fields, file);
    } catch (error) {
      record(error);
    }
  }
  return {
    fields,
    candidates,
    fault,
    person,
    template,
    tagsLine,
    markdownFirstLine: closing + 2,
    markdown: lines.slice(closing + 1).join("\n"),
  };
}

const STYLES_FILE = APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES];
const SURFACE_FIELD = APPEARANCE_SCALAR_FIELDS.find(field => field.name === "surfaceStyles");

function pageStyles(settings) {
  if (!isPlainObject(settings.surfaceStyles) || !isPlainObject(settings.lightTheme) || !isPlainObject(settings.darkTheme)) return;
  if (missingThemeSettings(settings).length > 0) return;
  return { surfaceStyles: appearanceScalarInput(SURFACE_FIELD, settings.surfaceStyles) };
}

async function optionalSurfaceInput(read) {
  try {
    return await read();
  } catch (error) {
    if (error.code === "apply.plan_stale" || error.code === "plan.workspace_changed") throw error;
    return undefined;
  }
}

// Content alone can push a page. Never require a Design request for this advisory check.
async function pageSurfaceWarnings(session, manifest, pages, reusable) {
  const { config, siteId, onProgress } = session;
  const blocks = reusable.definitions ?? manifest.pageBlockCatalog?.definitions;
  if (!pages.planned.some(page => page.formPresentationHash !== undefined)
      && !(Array.isArray(blocks) && blocks.some(row => row?.section))) return;
  const style = await optionalSurfaceInput(async () => {
    const { settings } = await readBoundSettingsDocument(config.workspaceDir, siteId, SETTINGS_TYPE_TAPROOT_STYLES);
    return pageStyles(settings);
  });
  const articleEnd = await optionalSurfaceInput(() => readArticleEndWorkspace(config.workspaceDir, manifest.authoringSurface));
  return plannedSurfaceWarnings({
    pages, manifest, presentation: { style, articleEnd, reusableBlocks: reusable.definitions }, pagesOnly: true, onProgress,
  });
}

export async function readSharedThemeContexts(workspaceDir, siteId) {
  const document_ = await readWorkspaceJson(workspaceDir, STYLES_FILE, WORKSPACE_LIMITS.settingsBytes);
  if (
    document_ === null
    || typeof document_ !== "object"
    || Array.isArray(document_)
    || document_.settings === null
    || typeof document_.settings !== "object"
    || Array.isArray(document_.settings)
    || document_.settings.lightTheme === null
    || typeof document_.settings.lightTheme !== "object"
    || Array.isArray(document_.settings.lightTheme)
    || document_.settings.darkTheme === null
    || typeof document_.settings.darkTheme !== "object"
    || Array.isArray(document_.settings.darkTheme)
  ) {
    throw documentError(
      "pages.theme_settings_invalid",
      `'${STYLES_FILE}' must be the complete Taproot styles document written by pull.`,
      STYLES_FILE,
    );
  }
  if (document_.entityId !== siteId || document_.settingsType !== SETTINGS_TYPE_TAPROOT_STYLES) {
    throw documentError(
      "pages.theme_settings_site_mismatch",
      `'${STYLES_FILE}' is not bound to site ${siteId} and ${SETTINGS_TYPE_TAPROOT_STYLES}. Run pull again.`,
      STYLES_FILE,
    );
  }
  return sharedThemeContextNames(document_.settings.lightTheme, document_.settings.darkTheme);
}

function unwrapProseMirrorDocument(parsed, file) {
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    const nodeFields = ["type", "attrs", "content", "marks", "text"];
    if (parsed.type === "doc") {
      const fields = parsed.template === TEMPLATE_FREE_FORM ? ["template", ...nodeFields] : nodeFields;
      return requireKeys(parsed, fields, file, "document");
    }
    if (parsed.body?.type === "doc") {
      const fields = parsed.template === TEMPLATE_FREE_FORM ? ["template", "body"] : ["body"];
      requireKeys(parsed, fields, file, "document");
      return requireKeys(parsed.body, nodeFields, file, "document.body");
    }
  }
  throw documentError(
    "pages.document_shape",
    `'${file}' is not a ProseMirror document: expected a top-level object with "type": "doc".`,
    file,
  );
}

function makeResolveImage(mediaManifest, file) {
  return async (reference) => {
    const entry = workspaceImageFromReference(mediaManifest, reference);
    if (entry !== undefined) {
      return {
        imageId: entry.imageId,
        // Page delivery rewriting fills the existing src and urls keys.
        src: typeof entry.src === "string" ? entry.src : "",
        urls: Array.isArray(entry.urls) ? entry.urls : [],
        width: Number.isSafeInteger(entry.width) ? entry.width : 0,
        height: Number.isSafeInteger(entry.height) ? entry.height : 0,
        alt: typeof entry.alt === "string" ? entry.alt : "",
      };
    }
    throw documentError(
      "media.unresolved_reference",
      `'${file}' references media '${reference}', which is not recorded in ${MEDIA_MANIFEST_FILE_NAME}. `
        + "Run 'taproot-site media upload' first.",
      typeof reference === "string" ? reference : file,
    );
  };
}

/**
 * S3 owns `src/content/`. It is imported dynamically so this build stays
 * loadable — and every other verb stays usable — before that slice lands, and
 * so tests can inject the seam directly.
 */
async function loadContentModule(injected) {
  if (injected !== undefined) return injected;
  try {
    return await import("../content/index.js");
  } catch {
    throw new SiteAuthoringError(
      "content.unavailable",
      "The Markdown and ProseMirror content pipeline is not available in this build.",
    );
  }
}

function requireContentFunctions(content) {
  if (
    content === null
    || typeof content !== "object"
    || typeof content.validateDocument !== "function"
    || typeof content.markdownToProseMirror !== "function"
  ) {
    throw new SiteAuthoringError(
      "content.contract_invalid",
      "The content pipeline does not expose validateDocument and markdownToProseMirror.",
    );
  }
  return content;
}

function assertValid(content, document_, file, { mayBeEmpty = false, recipeStep = false } = {}) {
  const outcome = content.validateDocument(document_, { checkLinkValues: !recipeStep });
  const reported = outcome === null || typeof outcome !== "object" ? undefined : outcome.errors;
  if (!Array.isArray(reported)) {
    throw new SiteAuthoringError(
      "content.contract_invalid",
      "The content validator did not return a list of validation errors.",
    );
  }
  const errors = mayBeEmpty ? reported.filter((error) => error?.code !== CONTENT_ERROR_CODES.emptyDocument) : reported;
  if (errors.length === 0) return;
  const first = errors[0] ?? {};
  const locate = (error) => typeof error?.path === "string" && error.path !== "" ? error.path : "doc";
  const describe = (error) =>
    typeof error?.message === "string" ? error.message : "the node or mark is outside the accepted vocabulary.";
  // Every finding travels with the refusal, so a whole-workspace check reports
  // all of a page's problems and not only the first (TR01002).
  throw documentError(
    first.code === CONTENT_ERROR_CODES.rawHtmlForbidden ? CONTENT_ERROR_CODES.rawHtmlForbidden : "pages.document_invalid",
    `'${file}' is not a valid Taproot document: ${errors.length} problem(s), first at ${locate(first)} (${
      typeof first.code === "string" ? first.code : "invalid"
    }): ${describe(first)}`,
    `${file}:${locate(first)}`,
  ).withProblems(errors.map((error) => ({
    code: typeof error?.code === "string" ? error.code : "pages.document_invalid",
    field: `${file}:${locate(error)}`,
    message: describe(error),
  })));
}

function systemPageKind(pagePath) {
  if (pagePath === "") return "home";
  return pagePath.toLowerCase() === SYSTEM_PAGE_NOT_FOUND_PATH ? "notFound" : undefined;
}

function requireText(value, code, message, field) {
  if (typeof value !== "string" || value.trim() === "") throw documentError(code, message, field);
  return value;
}

/**
 * The template a `.pm.json` source declares, read without validating anything
 * else. A file that is not JSON, or is a bare document, reads as free-form here;
 * the conversion step is the one that reports why it cannot be used.
 */
function peekJsonTemplate(text) {
  try {
    const parsed = JSON.parse(text);
    return documentTemplate(parsed);
  } catch {
    return TEMPLATE_FREE_FORM;
  }
}

/**
 * Whether a generated-page source names a kind Taproot retired (TR01308). The
 * site deletes such a page on its next synchronization, but until then it is still listed,
 * so a pulled source of that kind is judged here, before its document is read.
 */
export function isRetiredGeneratedSource(source) {
  if (source.template !== TEMPLATE_GENERATED || typeof source.text !== "string") return false;
  try {
    return RETIRED_GENERATED_PAGE_KINDS.includes(JSON.parse(source.text)?.data?.kind);
  } catch {
    return false;
  }
}

/**
 * Reads one editable page source and resolves the metadata that says *which
 * page it is* — no Markdown conversion, no media resolution, no document
 * vocabulary.
 *
 * The split is what makes a targeted push targeted. Deciding whether a file
 * claims the requested path costs a read and a front-matter parse; deciding
 * whether its body is still valid costs the whole content pipeline, and that
 * is where a page left on an obsolete component contract fails. Resolving
 * identity separately means an unrelated stale page is never converted at all,
 * so it cannot block a push that was never going to send it.
 */
export async function readWorkspacePageSource({ workspaceDir, file, manifestEntry }) {
  const isMarkdown = pageSourceFormat(file) === PAGE_SOURCE_FORMAT_MARKDOWN;
  const bytes = await readWorkspaceFile(workspaceDir, file, WORKSPACE_LIMITS.documentBytes);
  const source = bytes.toString("utf8");

  let markdown;
  let markdownFirstLine;
  let markdownBodyHash;
  let fault;
  let pathCandidates = [];
  let title;
  let declaredDescription;
  let declaredAuthor;
  let declaredPath;
  let declaredPerson = {};
  let template = TEMPLATE_FREE_FORM;
  let fields;
  if (isMarkdown) {
    const frontMatter = parseFrontMatter(source, file);
    template = frontMatter.template;
    fields = frontMatter.fields;
    title = frontMatter.fields.get("title") ?? manifestEntry?.title;
    declaredDescription = frontMatter.fields.get("description") ?? manifestEntry?.description;
    // An empty `author:` names nobody, so it falls back like an absent one
    // rather than overriding the manifest's with nothing (TR01196).
    declaredAuthor = frontMatter.fields.get("author") || manifestEntry?.author;
    declaredPath = frontMatter.fields.has("path") ? frontMatter.fields.get("path") : manifestEntry?.path;
    markdown = frontMatter.markdown;
    markdownFirstLine = frontMatter.markdownFirstLine;
    if (frontMatter.tagsLine !== undefined) {
      const lines = source.split(/(?<=\n)/u);
      lines.splice(frontMatter.tagsLine, 1);
      markdownBodyHash = workspaceContentHash(lines.join(""));
    }
    fault = frontMatter.fault;
    declaredPerson = frontMatter.person;
    pathCandidates = frontMatter.candidates.get("path") ?? [];
  } else {
    if (manifestEntry === undefined) {
      throw documentError(
        "pages.metadata_missing",
        `'${file}' is a raw ProseMirror document with no manifest entry, so its title and path are unknown. `
          + "Author it as Markdown with front-matter, or run 'taproot-site pull' first.",
        file,
      );
    }
    title = manifestEntry.title;
    declaredDescription = manifestEntry.description;
    declaredAuthor = manifestEntry.author;
    declaredPath = manifestEntry.path;
    template = peekJsonTemplate(source);
    // A free-form .pm.json page keeps these in its manifest entry, as it keeps its author (TR01465).
    if (template === TEMPLATE_FREE_FORM) {
      // A hand-edited entry can hold a string such as "false", which would otherwise read as no setting at
      // all; check the raw values like front matter, and record a bad one as this file's fault.
      try {
        // The entry is read as written, so a handle must already be in its stored form ('Jane-Doe' would be dropped).
        if (
          manifestEntry.displayAuthor !== undefined
          && requireDisplayAuthor(manifestEntry.displayAuthor, file) !== manifestEntry.displayAuthor
        ) {
          throw documentError(
            "pages.display_author_invalid",
            `'${file}' has displayAuthor '${String(manifestEntry.displayAuthor).slice(0, 80)}' in its manifest entry. `
              + "Write the handle in lowercase, as 'authors list' shows it, or set it with 'pages meta set'.",
            file,
          );
        }
        if (manifestEntry.structuredDataPerson !== undefined) {
          requireStructuredDataPerson(manifestEntry.structuredDataPerson, file);
        }
        declaredPublishAt(manifestEntry.publishAt, file);
        declaredPerson = entryHeldValues(pageEntryMetadata(manifestEntry));
      } catch (error) {
        fault = error;
      }
    }
  }
  const pagePath = normalizePagePath(declaredPath);
  if (pagePath === undefined) {
    // Not one resolved page, but not nothing either: a file declaring two
    // different paths is a candidate source for each of them, and a push that
    // touches one of those paths must not proceed as though this file were
    // absent. Anything that touches a claim fails closed on the fault below.
    const claims = [...new Set(pathCandidates.map((value) => normalizePagePath(value)))]
      .filter((value) => value !== undefined);
    if (claims.length > 0) return { file, pagePath: undefined, pathClaims: claims, fault };
    // Nothing readable said which page this is, so a deferred entry fault is
    // the real reason resolution failed and is reported in preference to a
    // generic "no path".
    if (fault !== undefined) throw fault;
    throw documentError(
      "pages.path_missing",
      `'${file}' does not declare a usable page path. `
        + "Add 'path:' to its front-matter (use an empty value for the home page).",
      file,
    );
  }
  // The server enforces `\A[A-Za-z0-9][A-Za-z0-9._-]*\z` on every segment
  // (`Validations.ValidatePagePath`). Checking it here is what keeps phase
  // one's promise: without it `path: Hello World` passes validation and fails
  // mid-phase-two, after earlier pages have already been created. Home ("")
  // has no segments and is always legal.
  if (pagePath !== "" && !pagePath.split("/").every((segment) => SAFE_SEGMENT.test(segment))) {
    throw documentError(
      "pages.path_unsupported",
      `'${file}' declares page path '${pagePath}', but Taproot requires every path segment to match `
        + "[A-Za-z0-9][A-Za-z0-9._-]* — start with a letter or digit, and use only letters, digits, "
        + "'.', '_', and '-'.",
      file,
    );
  }

  if (isRuntimeMirrorPath(pagePath)) {
    throw documentError(
      "pages.path_unsupported",
      `'${file}' declares page path '${pagePath}': ${RUNTIME_MIRROR_PATH_REASON}`,
      file,
    );
  }

  return {
    file,
    pagePath,
    title,
    declaredDescription,
    declaredAuthor,
    declaredPerson,
    fault,
    pathClaims: [],
    template,
    fields,
    sourceFormat: isMarkdown ? PAGE_SOURCE_FORMAT_MARKDOWN : PAGE_SOURCE_FORMAT_PROSEMIRROR,
    sourceHash: workspaceContentHash(bytes),
    markdownBodyHash,
    markdown,
    markdownFirstLine,
    text: source,
  };
}

/**
 * Refuses to overwrite a live page that moved since this workspace last
 * reconciled with it.
 *
 * TR00622 left one detection gap open deliberately: a remote edit made between
 * this workspace's own push and its next pull was adopted as the new baseline
 * rather than reported, because the bytes a push sends are not comparable with
 * the bytes a read returns and closing it needed a revision on the read
 * contract. This is that revision, so the gap closes here: the site states the
 * revision of each page's stored authoring state, the workspace records the one
 * it last wrote or pulled, and a push into a page carrying a different one is
 * refused before a single mutation is sent.
 *
 * The guard is armed by knowledge, not by policy. A page the workspace has
 * never reconciled with records no revision, and a Taproot that predates the
 * contract reports none; neither is evidence of a concurrent edit, and refusing
 * on absence would make the ordinary first push of a workspace impossible.
 * Both leave this exactly where TR00622 left it, which is where the caller
 * already is.
 */
export function requireReconciledRevision({ file, pagePath, target, entry, observedRevision, deleting = false }) {
  // What the operator was shown by a refused pull outranks what the manifest
  // last reconciled with. Without that, this guard would also refuse the pull
  // conflict's own documented recovery, and the only way out of a conflict
  // would be to abandon the local source.
  const recorded = observedRevision ?? normalizePageBodyRevision(entry?.baseline?.revision);
  const live = target.bodyRevision;
  if (recorded === undefined || live === undefined || recorded === live) return;
  const selector = pagePath || "/";
  // `pages delete` shares the fence (TR01226): the same code, with the way out that fits a delete.
  const outcome = deleting
    ? `No page was deleted. Run 'taproot-site pull' to see what differs and to adopt the site's version, then `
      + "decide again."
    : `No page was pushed. Run 'taproot-site pull' to see what differs and to adopt the site's version, or delete `
      + `'${file}' and pull again to take the site's document as this page's source.`;
  throw new SiteAuthoringError(
    "pages.push_conflict",
    `Page '${selector}' changed on the site since this workspace last reconciled with it: it now reports revision `
      + `${live}, and '${file}' was written against ${recorded}. ${outcome}`,
    { field: file, alternatives: [recorded, live] },
  );
}

/**
 * The same guard for a page's display date, display author and Person setting,
 * which the revision does not cover. It refuses only when this
 * push would change a value that moved on the site since the workspace last saw
 * it: an unset value is left alone by the update, and a pull that showed the
 * operator a conflict has already handed them the site's version. `key` names
 * the value in the target, the baseline and the observed record, and `label`
 * the value in the refusal (TR01402). `sent` is what the push declares for it:
 * a typed document's own value, or a free-form page's source metadata.
 */
function requireReconciledPageValue(key, label, { file, pagePath, target, entry, sent, observed, strictObserved = false }) {
  const live = target[key];
  // A refused pull records the value it showed, and that value is the comparison point whether or not the
  // baseline ever held the key: a page whose value moved again since is refused again, like a moved revision.
  // A record from an older pull that named no value still counts as having shown it, except for the keys that
  // are new (`strictObserved`): a summary that lacked the field never showed it, so the last successful
  // baseline stays the comparison point (TR01465).
  const seen = observed?.[key];
  if (seen === undefined && observed !== undefined && !strictObserved) return;
  const recorded = seen ?? entry?.baseline?.[key];
  // An unknown live value (an older Taproot omitted the field) compares nothing.
  if (sent === undefined || recorded === undefined || live === undefined) return;
  if (live === recorded || live === sent) return;
  // A flag reads as true or false. An empty text value reads as "not set": "none" is a handle a site may use.
  const shown = (value) => typeof value === "boolean" ? String(value) : value ? `'${value}'` : "not set";
  throw new SiteAuthoringError(
    "pages.push_conflict",
    `Page '${pagePath || "/"}' has a different ${label} on the site (${shown(live)}) than the one this `
      + `workspace last reconciled with (${shown(recorded)}), and '${file}' would replace it with `
      + `${shown(sent)}. No page was pushed. Run 'taproot-site pull' to adopt the site's ${label}, or delete `
      + `'${file}' and pull again.`,
    { field: file, alternatives: [String(recorded), String(live)] },
  );
}

/**
 * The refusals that keep a generated page what Taproot made it (TR01195). Only
 * its title, breadcrumb, description and introduction are the owner's, so a
 * push may update an existing generated page and nothing else: it never creates
 * one, moves it, or changes the kind or identity it was pulled with. Checked
 * here, before anything is sent, because the API refuses the same changes only
 * after earlier pages in the push were written.
 *
 * A source with no live page is the caller's to classify (a stale file in a
 * whole-workspace push, a refusal when the path was asked for), so `target` is
 * always a live page here.
 */
function requireGeneratedUpdate({ file, pagePath, target, entry, document_ }) {
  const livePath = normalizePagePath(target.path) ?? target.path;
  if (livePath !== pagePath) {
    throw documentError(
      "pages.generated_move",
      `'${file}' would move the generated page at '${livePath || "/"}' to '${pagePath || "/"}'. A generated page's `
        + "path is set by Taproot from the content it lists: change the content that produces it, not its path.",
      file,
    );
  }
  const recorded = entry?.generated;
  if (recorded === null || typeof recorded !== "object" || Array.isArray(recorded)) {
    // Without the record there is nothing to prove this file is still the page
    // it was pulled as, and an edit to its identity would pass for an owner's.
    throw documentError(
      "pages.generated_identity",
      `'${file}' is a generated-page source, but this workspace has no record of which generated page it was pulled `
        + "as, so its identity cannot be checked. Run 'taproot-site pull' to record it, then push again.",
      file,
    );
  }
  const changed = changedGeneratedIdentity(recorded, document_.data);
  if (changed.length > 0) {
    throw documentError(
      "pages.generated_identity",
      `'${file}' changes ${changed.join(", ")}, which say what this generated page is and which the site manages. `
        + "Only customTitle, breadcrumbTitle, customDescription and introductionBody are yours to edit: restore "
        + "the pulled values, or delete the file and pull again.",
      `${file}:data.${changed[0]}`,
    );
  }
}

function requirePendingLegalPathVacant(source, manifestEntry, target) {
  if (source.template !== TEMPLATE_LEGAL || manifestEntry?.pageId !== undefined || target === undefined) return;
  throw documentError(
    "pages.source_conflict",
    `The site already has a page at '/${source.pagePath}'. Back up this draft and pull the existing page before editing it.`,
    source.file,
  );
}

/**
 * The metadata checks that are *not* part of deciding which page a source is.
 *
 * They are separate because a file that declares `path: about` is a source for
 * `about` whether or not it also declares a title, and the duplicate-source
 * rule has to see it either way. Folding this into path resolution let a
 * titleless second source drop out of a targeted push as "unresolved", so the
 * other `about` source was sent as though it were the only one — the guess
 * one source per page exists to refuse.
 */
export function requireCompletePageMetadata(source) {
  if (source.fault !== undefined) throw source.fault;
  requireText(source.title, "pages.title_missing", `'${source.file}' does not declare a title.`, source.file);
  return source;
}

/**
 * Turns one resolved page source into the canonical ProseMirror document the
 * wire carries — converting Markdown through the bounded subset and resolving
 * its media, or unwrapping an authored document.
 */
export async function convertWorkspacePageSource(options) {
  return (await convertedWorkspacePageSource(options)).document;
}

function plannedStructuredData(document, structuredData, isNewPage) {
  const template = documentTemplate(document);
  const hasOptionalPlace = template === TEMPLATE_ARTICLE || template === TEMPLATE_ALBUM;
  const placeId = template === TEMPLATE_PLACE_REVIEW ? document.data.placeId
    : hasOptionalPlace ? document.data.place : undefined;
  if (structuredData !== undefined && template === TEMPLATE_GENERATED) {
    throw documentError("structured_data.target_invalid", "Use pages structured-data set for a generated page.", "structuredData");
  }
  // An omitted Article or Album place can inherit the existing version's association.
  if (isNewPage || !hasOptionalPlace || placeId !== undefined) requireStructuredDataPlace(structuredData, placeId);
  return { structuredData, placeId };
}

async function convertedWorkspacePageSource({ source, mediaManifest, content: injectedContent, isNewPage = false }) {
  const content = requireContentFunctions(await loadContentModule(injectedContent));
  const { file } = source;
  if (source.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN) {
    const resolveImage = makeResolveImage(mediaManifest, file);
    // Only a free-form page collects every section decoration and background problem (TR01427).
    const recoverSectionProblems = source.template === TEMPLATE_FREE_FORM;
    const convert = async (markdown, firstLine = source.markdownFirstLine) => {
      const converted = await content.markdownToProseMirror(markdown, { resolveImage, firstLine, recoverSectionProblems });
      return unwrapProseMirrorDocument(
        converted === null || typeof converted !== "object" ? undefined : converted.doc,
        file,
      );
    };
    try {
      const document = source.template === TEMPLATE_FREE_FORM
        ? await convert(source.markdown)
        : await typedDocumentFromMarkdown({
          template: source.template,
          fields: source.fields,
          markdown: source.markdown,
          file,
          convert,
          convertStep: (markdown, firstLine) => content.markdownToProseMirror(markdown, { resolveImage, recipeStep: true, firstLine }),
          firstLine: source.markdownFirstLine,
          resolveImage,
        });
      const structuredData = source.fields.has("structuredData")
        ? parseStructuredData(source.fields.get("structuredData"), "page")
        : undefined;
      return { document: normalizeReusablePlacements(document), ...plannedStructuredData(document, structuredData, isNewPage) };
    } catch (error) {
      // A lone refusal is rethrown as raised, so the file is attached to its problems here.
      throw attachProblemsFile(error, file);
    }
  }
  const parsed = parseAuthoredPageJson(source.text, () => documentError("pages.document_shape", `'${file}' is not valid JSON.`, file));
  let structuredData;
  if (parsed !== null && typeof parsed === "object" && Object.hasOwn(parsed, "structuredData")) {
    structuredData = validateStructuredData(parsed.structuredData, "page");
    delete parsed.structuredData;
  }
  if (source.template !== TEMPLATE_FREE_FORM) {
    const document = typedDocumentFromJson(parsed, file);
    const sourceBodyHash = supportsAuthoredTags(source.template)
      ? workspacePageSourceBodyHash(structuredData === undefined ? parsed : { ...parsed, structuredData })
      : undefined;
    return { document: normalizeReusablePlacements(document), sourceBodyHash, ...plannedStructuredData(document, structuredData, isNewPage) };
  }
  if (parsed !== null && typeof parsed === "object" && Object.hasOwn(parsed, "articleEnd")) {
    requireArticleEnd(TEMPLATE_FREE_FORM, parsed.articleEnd, file);
  }
  if (parsed !== null && typeof parsed === "object" && Object.hasOwn(parsed, "tags")) {
    throw documentError("pages.tags_unsupported", `'${file}' declares tags, which the free-form template does not accept.`, "tags");
  }
  // Dropping one of these silently would publish the page under the member's own byline, or still publish its
  // Person (TR01402, TR01465). The two person keys belong in the manifest entry.
  for (const [key, flag] of [["publishAt", "--publish-at"], ["displayAuthor", "--display-author"], ["structuredDataPerson", "--structured-data-person"]]) {
    if (parsed !== null && typeof parsed === "object" && Object.hasOwn(parsed, key)) {
      throw documentError(
        "pages.document_shape",
        `'${file}' declares ${key}, which the free-form template does not accept in its document.`
          + ` Set it with 'pages meta set <path> ${flag}'.`,
        key,
      );
    }
  }
  return {
    document: normalizeReusablePlacements(normalizeColumnsBody(unwrapProseMirrorDocument(parsed, file)).body),
    ...plannedStructuredData(parsed, structuredData, isNewPage),
  };
}

/**
 * Reads and converts one editable page source in a single step, for the
 * offline fixture validator.
 *
 * Live push no longer takes this path. It resolves every source's identity
 * first — `readWorkspacePageSource` for all of them, then one cross-file
 * duplicate-path pass — and converts only what it is going to send, so a
 * fixture's file-at-a-time walk and a push's selection no longer share an
 * error order. A fixture binds every page it declares and validates them all,
 * so the distinction costs it nothing.
 */
export async function validateWorkspacePageSource({
  workspaceDir,
  file,
  manifestEntry,
  mediaManifest,
  content: injectedContent,
}) {
  const source = requireCompletePageMetadata(await readWorkspacePageSource({ workspaceDir, file, manifestEntry }));
  return {
    ...source,
    document: await convertWorkspacePageSource({ source, mediaManifest, content: injectedContent }),
  };
}

async function validateFolderCardContext(document_, { workspaceDir, siteId, file, getSharedThemeContexts }) {
  const cardContext = folderCardContext(document_);
  if (cardContext !== "") {
    const contexts = typeof getSharedThemeContexts === "function"
      ? await getSharedThemeContexts()
      : await readSharedThemeContexts(workspaceDir, siteId);
    // No contexts means the theme itself failed validation and was reported as its own problem.
    requireDeclaredCardContext(contexts, cardContext, {
      subject: `'${file}'`,
      clearWith: "set cardContext to an empty string",
      field: file,
    });
  }
}

/**
 * Validates a parsed page document through the same content and named-context
 * contracts used by live push. Offline fixtures invoke this directly after
 * parsing; live push invokes it at its historical point after identity checks.
 */
export async function validateWorkspacePageDocument({
  workspaceDir,
  siteId,
  file,
  document: document_,
  content: injectedContent,
  getSharedThemeContexts,
}) {
  const content = requireContentFunctions(await loadContentModule(injectedContent));
  if (documentTemplate(document_) === TEMPLATE_RECIPE) {
    requireRecipeStepDocuments(document_.data.instructionSections ?? [], file);
  }
  requireSupportedReusablePlacements(document_, file);
  const unusedCover = unusedCoverImageId(document_);
  if (unusedCover !== undefined) {
    throw documentError(
      "pages.cover_image_unused",
      `${COVER_IMAGE_UNUSED_MESSAGE} '${file}' selects cover image ${unusedCover}, but no image in the page's own `
        + "content uses it: place that image in the body, introduction or album images, or remove coverImage.",
      `${file}:coverImageId`,
    );
  }
  await validateFolderCardContext(document_, { workspaceDir, siteId, file, getSharedThemeContexts });
  for (const { doc, path, mayBeEmpty, restricted, recipeStep } of contentDocuments(document_)) {
    const location = path === "" ? file : `${file}:${path}`;
    const columns = validateColumnsBody(doc, { allowColumns: documentTemplate(document_) === TEMPLATE_FREE_FORM });
    if (columns.errors.length > 0) {
      const issues = columns.errors.map(columnProblem);
      const [first] = issues;
      throw documentError("pages.document_invalid", `'${location}' ${first.message}`, `${location}:${first.path}`)
        .withProblems(issues.map(({ code, path, message }) => ({ code, field: `${location}:${path}`, message })));
    }
    assertValid(content, doc, location, { mayBeEmpty, recipeStep });
    const unsupported = restricted ? unsupportedRestrictedNode(doc) : undefined;
    if (unsupported !== undefined) {
      throw documentError(
        "pages.node_unsupported_for_template",
        `'${location}' uses the '${unsupported}' node, which a ${documentTemplate(document_)} introduction `
          + "does not accept. Put that content in a free-form page or an article, or remove it.",
        location,
      );
    }
    if (hasNamedFreeFormSectionContext(doc)) {
      const contexts = typeof getSharedThemeContexts === "function"
        ? await getSharedThemeContexts()
        : await readSharedThemeContexts(workspaceDir, siteId);
      // No contexts means the theme itself failed validation and was reported
      // as its own problem; a context cannot be checked against it.
      if (contexts === undefined) continue;
      const contextErrors = validateFreeFormSectionContexts(doc, contexts).errors;
      if (contextErrors.length > 0) {
        const first = contextErrors[0];
        throw documentError(
          first.code,
          `'${location}' has an invalid section context at ${first.path}: ${first.message}`,
          `${location}:${first.path}`,
        );
      }
    }
  }
}

/**
 * The pages that place a video the site's library does not hold; every
 * library video is ready to play. Pages that will not be sent are not asked about.
 */
export async function placedVideoProblems(client, siteId, planned) {
  const placements = new Map();
  for (const page of planned) {
    if (page.unchanged) continue;
    for (const videoId of placedVideoIds(page.document)) {
      if (!placements.has(videoId)) placements.set(videoId, page.file);
    }
  }
  if (placements.size === 0) return [];

  const library = await listVideos(client, siteId);
  const knownIds = new Set(library.videos.map((video) => video.videoId));
  const problems = [];
  for (const [videoId, file] of placements) {
    if (knownIds.has(videoId)) continue;
    appendAll(problems, problemsOf(
      library.truncated
        ? documentError(
          "pages.video_library_unverifiable",
          `'${file}' places video ${videoId}, which is not among the first ${library.videos.length} videos of this `
            + "site's library, and the library is larger than one push can check. Reduce the library or place the video "
            + "from the editor.",
          file,
        )
        : documentError(
          "pages.video_unknown",
          `'${file}' places video ${videoId}, which is not in this site's video library. Upload it with `
            + "'taproot-site media upload' and use the videoId it reports.",
          file,
        ),
      { area: CHECK_AREA.pages, file },
    ));
  }
  return problems;
}

/**
 * The pages that place a form the site does not have, or has archived, and the
 * site's forms by key for the wire (TR01216). A page is stored with the form's id,
 * so a key that names no active form cannot be sent at all. Pages that will not be
 * sent are not asked about, and a push that places no form reads nothing. `readLocalFormKeys`, when given,
 * reads the workspace's own form files (TR01081), only once a key turns out to be one the site lacks, so the
 * refusal can say whether the key's file is there to push.
 */
export async function placedFormProblems(planned, readFormIndex, readLocalFormKeys) {
  const placements = new Map();
  for (const page of planned) {
    if (page.unchanged) continue;
    for (const key of placedFormKeys(page.document)) {
      if (!placements.has(key)) placements.set(key, page.file);
    }
  }
  if (placements.size === 0) return { problems: [], idByKey: new Map() };

  const index = await readFormIndex();
  const problems = [];
  let localFormKeys;
  let localRead = false;
  for (const [key, file] of placements) {
    if (index.idByKey.has(key)) continue;
    if (!localRead && !index.archivedKeys.has(key) && readLocalFormKeys !== undefined) {
      localFormKeys = await readLocalFormKeys();
      localRead = true;
    }
    appendAll(problems, problemsOf(
      index.archivedKeys.has(key)
        ? documentError(
          "pages.form_archived",
          `'${file}' places the form '${key}', which is archived. Restore the form under Site → Forms or remove it `
            + "from the page.",
          file,
        )
        : documentError(
          "pages.form_unknown",
          localFormKeys?.has(key) === false
            ? `'${file}' places the form '${key}', which this site does not have, and the workspace has no forms/${key}.json. `
              + "Add the form file and run 'taproot-site forms push', or fix the key."
            : `'${file}' places the form '${key}', which this site does not have. Run 'taproot-site forms push' to create `
              + "it, or fix the key.",
          file,
        ),
      { area: CHECK_AREA.pages, file },
    ));
  }
  return { problems, idByKey: index.idByKey };
}

/**
 * Gives each `video-embed` block that has no poster the provider's thumbnail,
 * copied into the site's images by the server (TR01109). One request per provider
 * and id for the whole push. A refusal leaves that block without a poster, since
 * an embed plays without one, and the push goes on; pages that will not be sent
 * are not touched. Offline `validate` never reaches this.
 */
async function copyVideoEmbedPosters(client, siteId, planned, { onProgress, now }) {
  const posters = new Map();
  for (const page of planned) {
    if (page.unchanged) continue;
    for (const embed of posterlessVideoEmbeds(page.document)) {
      const key = `${embed.provider}:${embed.videoId}`;
      if (!posters.has(key)) {
        onProgress(`Copying the ${embed.provider} thumbnail for video ${embed.videoId} into the site's images.`);
        try {
          const imported = await importVideoEmbedPoster(client, siteId, embed.provider, embed.videoId);
          // The copy is processed like an upload; a poster that cannot be delivered is no poster.
          // It is an embed poster, which no library lists, so its state is read by id.
          const observed = await waitForProcessing(client, siteId, [imported.imageId], { onProgress, now, byId: true });
          const image = observed.get(imported.imageId);
          if (image?.processingState !== IMAGE_PROCESSING_STATE_COMPLETE) {
            throw new SiteAuthoringError("media.processing_failed", "Taproot could not process the copied thumbnail.");
          }
          posters.set(key, posterFromImage(image));
        } catch (error) {
          if (!(error instanceof SiteAuthoringError)) throw error;
          onProgress(`'${page.file}' keeps no poster for ${embed.provider} video ${embed.videoId}: ${error.message}`);
          posters.set(key, undefined);
        }
      }
      const poster = posters.get(key);
      if (poster !== undefined) embed.setPoster(poster);
    }
  }
}

/** `authors.json`, or undefined when it is absent, unreadable, or another site's. */
async function readRecordedAuthors(workspaceDir, siteId) {
  try {
    if (!await workspaceFileExists(workspaceDir, AUTHORS_FILE_NAME)) return undefined;
    return readAuthorsDocument(
      await readWorkspaceJson(workspaceDir, AUTHORS_FILE_NAME, WORKSPACE_LIMITS.authorsBytes),
      siteId,
    );
  } catch {
    return undefined;
  }
}

/**
 * Reads the site's live author listing for an online run (TR01196), in the
 * shape `readAuthorsDocument` gives, so a name added since `authors.json` was
 * written is found. `write` keeps the workspace copy current; `plan` leaves the
 * workspace alone and passes false. A site that cannot be asked (an older
 * Taproot, a credential without the content capability) answers `undefined`,
 * which proves nothing either way.
 */
export function liveAuthorsRefresher({ client, workspaceDir, siteId, write, onProgress }) {
  return async () => {
    onProgress(`An author is not in ${AUTHORS_FILE_NAME}; asking the site who can be named.`);
    let listing;
    try {
      listing = await listSiteAuthors(client, siteId);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      onProgress("The site's authors could not be read, so the author is left for the site to check.");
      return undefined;
    }
    const document_ = projectAuthorsForWorkspace(siteId, listing);
    if (write) await writeWorkspaceJson(workspaceDir, AUTHORS_FILE_NAME, document_);
    return readAuthorsDocument(document_, siteId);
  };
}

/** The values a free-form .pm.json page keeps in its manifest entry, each only when the entry declares it. */
function entryHeldValues(metadata) {
  return Object.fromEntries(["publishAt", "displayAuthor", "structuredDataPerson"]
    .filter((key) => metadata[key] !== undefined)
    .map((key) => [key, metadata[key]]));
}

/**
 * What a free-form .pm.json manifest entry holds once a write is answered: the site's display author handle, and
 * the Person setting only when it is left out. That is the form a pull writes, so the entry, the key and the next
 * pull agree (TR01465).
 */
function entryPersonAfterWrite(page, summary) {
  const structuredDataPerson = summary.structuredDataPerson ?? page.declaredPerson.structuredDataPerson;
  return {
    ...publishAtBaseline(page.publishAt, summary),
    ...(summary.displayAuthor === "" ? {} : { displayAuthor: summary.displayAuthor }),
    ...(structuredDataPerson === false ? { structuredDataPerson: false } : {}),
  };
}

// A bare approval could select unrelated drafts and cannot approve legal pages.
function requiresNamedApproval(targeted, applied, legalFiles) {
  return targeted || applied.some(entry => legalFiles.has(entry.file));
}

function appliedPageEntry(page, summary, onProgress) {
  const path = displayPagePath(summary.path);
  const { bylineResolution } = summary;
  const displayAuthor = bylineResolution === undefined
    ? summary.displayAuthor || page.declaredPerson.displayAuthor || "" : summary.displayAuthor;
  reportSavedByline(summary, path, onProgress);
  return {
    file: page.file,
    path,
    pageId: summary.pageId,
    action: page.action,
    status: summary.status,
    ...(page.author === "" ? {} : { author: page.author }),
    ...(displayAuthor === "" ? {} : { displayAuthor }),
    ...(bylineResolution === undefined ? {} : { bylineResolution }),
  };
}

function summarizeBylineWrites(applied) {
  const bylineFallbacks = applied.filter((entry) => entry.bylineResolution?.usedMemberFallback).length;
  return bylineFallbacks > 0
    ? { bylineFallbacks, bylinesCreated: applied.filter((entry) => entry.bylineResolution?.created).length }
    : {};
}

async function savePushState(dirty, session, manifest, applied) {
  if (dirty) await writeManifest(session.config.workspaceDir, manifest);
  if (applied.some((entry) => entry.bylineResolution?.created)) {
    await refreshAuthorsFile(session, "The pages were saved");
  }
}

function reportSavedByline(summary, path, onProgress) {
  const receipt = summary.bylineResolution;
  if (!receipt?.handle) return;

  const source = receipt.created ? " (created the page owner's default author)"
    : receipt.usedMemberFallback ? " (the page owner's default author)" : "";
  onProgress(`Byline for '${path}': '${receipt.handle}'${source}.`);
}

/**
 * Decides what a page says about its author before anything is sent
 * (TR01196). `declared` is what the source (or, for a `.pm.json` page, its
 * manifest entry) names; `recorded` is the author the site held when the
 * workspace last reconciled with the page.
 *
 * Pages are authorless by default and an author is never replaced, so:
 * nothing declared sends nothing; the author the site already has sends
 * nothing and passes; a different one is refused here, where the site would
 * refuse it only after earlier pages were written; and a new one is sent once
 * the site is known to have it.
 *
 * "Known to have it" is asked of `authors.json` first, but a miss there is only
 * as good as the day the file was written. An online run (`refreshAuthors`)
 * asks the site once and refuses only what the site's own list lacks; an
 * offline one cannot ask, so it sends nothing and flags the name as unverified
 * rather than refusing a person who may have been added since.
 */
async function resolvePageAuthor({ file, pagePath, declared, recorded, markdown, knownAuthors, refreshAuthors }) {
  if (declared === undefined || declared === "") return { author: "", sendAuthor: false };
  const reference = parseAuthorReference(declared);
  if (reference === undefined) {
    throw documentError(
      "pages.author_invalid",
      `'${file}' names author '${String(declared).slice(0, 80)}', which is neither a site author's handle (such as `
        + "jane-doe) nor a member's email address.",
      file,
    );
  }
  const current = parseAuthorReference(recorded)?.value ?? "";
  if (reference.value === current) return { author: reference.value, sendAuthor: false };
  if (current !== "") {
    throw documentError(
      "pages.author_conflict",
      authorConflictMessage({
        shown: displayPagePath(pagePath),
        file,
        held: current,
        wanted: reference.value,
        markdown,
      }),
      file,
    );
  }
  let known = authorKnown(await knownAuthors(), reference.value);
  let unverified = false;
  if (known !== true) {
    if (refreshAuthors === undefined) {
      unverified = known === false;
    } else {
      const fresh = await refreshAuthors();
      known = authorKnown(fresh, reference.value);
      if (known === false) {
        throw documentError(
          "pages.author_unknown",
          `'${file}' names author '${reference.value}', who is not among the site's authors or the members who can `
            + "create pages. Run 'taproot-site authors list' to see who can be named, or 'taproot-site authors add' "
            + "to create a site author.",
          file,
        );
      }
    }
  }
  return { author: reference.value, sendAuthor: true, unverified };
}

/**
 * Checks a declared display author against the site's authors (TR01402), as
 * `resolvePageAuthor` checks a new author: `authors.json` first, then, online,
 * the site's own list once, refusing only a handle the site really lacks. An
 * offline run cannot ask, so it flags the handle as unverified. The empty value
 * requests the default and a value the site already holds needs no check.
 */
async function checkDisplayAuthor({ file, declared, held, knownAuthors, refreshAuthors }) {
  if (declared === undefined || declared === "" || declared === held) return {};
  let known = authorKnown(await knownAuthors(), declared);
  if (known === true) return {};
  if (refreshAuthors === undefined) return known === false ? { unverified: true } : {};
  known = authorKnown(await refreshAuthors(), declared);
  if (known === false) {
    throw documentError(
      "pages.display_author_unknown",
      `'${file}' names displayAuthor '${declared}', who is not one of the site's authors. Run 'taproot-site authors `
        + "list' to see the handles, or 'taproot-site authors add' to create a site author.",
      file,
    );
  }
  return {};
}

/**
 * Phase one over the workspace's page sources (TR01002): resolve which file is
 * each page's one source, convert and validate it, and decide create, update,
 * or unchanged — collecting every problem rather than stopping at the first.
 *
 * `livePages` is what the sources are checked against. A push passes the
 * site's own list with `online`; the offline workspace check passes the pull
 * manifest's pages, which is what the site held when the workspace was pulled,
 * and skips the two guards only a live read can arm (a moved revision or
 * display date). `getSharedThemeContexts` names the theme's contexts when
 * the caller has already validated the theme.
 */
export async function planPages({
  workspaceDir,
  siteId,
  manifest,
  mediaManifest,
  content,
  files,
  livePages,
  online,
  requestedPaths,
  getSharedThemeContexts,
  refreshAuthors,
  legalDrafts = false,
  platformLegalSite = false,
  readLegalPage,
  readFormPresentationPage,
  readFormIndex,
  onProgress = () => {},
}) {
  const problems = [];
  const area = { area: CHECK_AREA.pages };
  const targeted = requestedPaths !== undefined;
  // Generated-page sources whose page no longer exists on the site, found in a
  // whole-workspace run: reported, and nothing is sent for them.
  const staleGenerated = [];
  // Manifest integrity is never scoped: a registry that contradicts itself
  // describes some other workspace, so nothing in it can be planned.
  await collectProblems(problems, area, () => requireManifestSourceRegistry(pageSourceRegistry(manifest)));
  if (problems.length > 0) {
    return { targeted, sources: [], selected: [], planned: [], unresolved: [], staleGenerated, problems };
  }
  const live = livePages.filter((summary) => !isGonePage(summary));
  const liveById = new Map(live.map((summary) => [summary.pageId, summary]));
  const liveByPath = new Map(live.map((summary) => [normalizePagePath(summary.path) ?? summary.path, summary]));
  const manifestByFile = new Map(
    manifest.pages.filter((entry) => typeof entry?.file === "string").map((entry) => [entry.file, entry]),
  );
  // Keyed by identity as well as by file, because the two do not always agree.
  // `pull` writes a `.pm.json` and records it under that name; the documented
  // way to switch a page to Markdown is to delete it and author a `.md` beside
  // it — which leaves the page's manifest entry reachable by `pageId` and by
  // nothing else.
  const manifestByPageId = new Map(
    manifest.pages.filter((entry) => typeof entry?.pageId === "string").map((entry) => [entry.pageId, entry]),
  );
  let sharedThemeContexts;
  // What the workspace last recorded about who can be named (TR01196). Absent
  // is the common case and means a reference cannot be checked offline, which
  // is never a reason to refuse it.
  let recordedAuthors;
  let recordedAuthorsRead = false;
  const getRecordedAuthors = async () => {
    if (!recordedAuthorsRead) {
      recordedAuthorsRead = true;
      recordedAuthors = await readRecordedAuthors(workspaceDir, siteId);
    }
    return recordedAuthors;
  };
  // At most one live read per run, however many pages name a new author.
  let liveAuthorsRead;
  const getLiveAuthors = refreshAuthors === undefined
    ? undefined
    : () => {
      liveAuthorsRead ??= refreshAuthors();
      return liveAuthorsRead;
    };

  // Resolution: which file is each page path's one authoritative source.
  // This reads metadata only — a manifest entry, or a front-matter block —
  // so no document is converted, no media reference is resolved, and no
  // component contract is checked until the selection is known.
  const sources = [];
  const claimants = [];
  const unresolved = [];
  // Sources of generated pages the site has since retired, which pull keeps
  // apart from the live pages (TR01195). Never sent; reported, not refused,
  // unless a push names that path.
  const retiredByFile = retiredSourcesByFile(manifest);
  for (const file of files) {
    const manifestEntry = manifestByFile.get(file);
    const retired = manifestEntry === undefined ? retiredByFile.get(file) : undefined;
    if (retired !== undefined) {
      const retiredPath = normalizePagePath(retired.path) ?? retired.path;
      // A page created since at the same path has its own source, which is the
      // one a push by that path sends.
      if (targeted && requestedPaths.has(retiredPath) && !liveByPath.has(retiredPath)) {
        throw documentError(
          "pages.generated_create",
          `'${file}' was the source of a generated page that the site no longer has, and a push cannot create `
            + "one. Delete the file.",
          file,
        );
      }
      // Reported on a targeted run too, since `discovered` counts the file (TR01433).
      staleGenerated.push({ file, path: displayPagePath(retiredPath) });
      onProgress(`'${file}' is the source of a generated page the site no longer has; nothing is sent for it.`);
      continue;
    }
    try {
      const source = await readWorkspacePageSource({ workspaceDir, file, manifestEntry });
      if (source.pagePath === undefined) {
        // A file whose page identity is ambiguous. A whole-workspace check
        // reports it; a targeted one refuses only if the selection touches a
        // path it might be.
        if (targeted) claimants.push(source);
        else appendAll(problems, problemsOf(source.fault ?? missingPathError(file), { ...area, file }));
        continue;
      }
      sources.push(source);
    } catch (error) {
      if (!(error instanceof SiteAuthoringError)) throw error;
      // A source whose metadata cannot be read declares no page path, so it
      // cannot be the page a selection asked for: a targeted push names it and
      // carries on. Anything that is not a metadata fault — a containment
      // refusal, an oversized file, an unreadable one — still fails closed.
      if (targeted && RESOLUTION_METADATA_CODES.has(error.code)) {
        unresolved.push({ file, code: error.code });
        onProgress(`'${file}' declares no readable page path (${error.code}); it is outside this selection.`);
        continue;
      }
      if (targeted) throw error;
      appendAll(problems, problemsOf(error, { ...area, file }));
    }
  }

  // Two editable sources for one page path. Whichever check touches that path
  // refuses: choosing between them is exactly the ambiguity one source per
  // page exists to remove, and it is also how the documented format change —
  // remove the old source, author the other beside it — is proved to have
  // actually removed the old one.
  const sourcesByPath = new Map();
  const conflicted = new Set();
  for (const source of sources) {
    const existing = sourcesByPath.get(source.pagePath);
    if (existing === undefined) {
      sourcesByPath.set(source.pagePath, source);
      continue;
    }
    if (!targeted || requestedPaths.has(source.pagePath)) {
      conflicted.add(source.pagePath);
      appendAll(problems, problemsOf(
        documentError(
          "pages.path_conflict",
          `'${source.file}' and '${existing.file}' both claim page path '${source.pagePath}'.`,
          source.pagePath,
        ),
        { ...area, file: source.file },
      ));
      continue;
    }
    onProgress(
      `'${source.file}' and '${existing.file}' both claim page path '${source.pagePath}'; `
        + "neither is in this selection.",
    );
  }

  const selected = (targeted ? sources.filter((source) => requestedPaths.has(source.pagePath)) : sources)
    .filter((source) => !conflicted.has(source.pagePath));
  if (targeted) {
    // Before deciding what the selection resolved to: a file that might be
    // one of the selected pages makes the selection unprovable, so its own
    // fault is what this push reports.
    const claimant = claimants.find((source) => source.pathClaims.some((claim) => requestedPaths.has(claim)));
    if (claimant !== undefined) throw claimant.fault;
    const matched = new Set([...selected.map((source) => source.pagePath), ...conflicted]);
    const missing = [...requestedPaths].filter((pagePath) => !matched.has(pagePath)).sort();
    if (missing.length > 0) {
      // The homepage normalizes to the empty path, which the result emitters
      // drop as falsy; name it by its documented '/' spelling so the stable
      // error contract keeps a field for every unknown path.
      throw new SiteAuthoringError(
        "pages.page_not_found",
        `No workspace page was found for page path '${missing[0] || "/"}'.`,
        { field: missing[0] || "/" },
      );
    }
    onProgress(
      `Selected ${selected.length} of ${sources.length} page source(s) by path; `
        + "only the selection is validated and sent.",
    );
  } else {
    onProgress(`Validating every one of the ${sources.length} page source(s) in this workspace.`);
  }

  // Phase one proper: convert and validate the selection. Each source's first
  // refusal is collected and the next source is checked; nothing is sent
  // until the whole list is empty.
  const planned = [];
  for (const source of selected) {
    await collectProblems(problems, { ...area, file: source.file }, async () => {
      const { file, pagePath, title, declaredDescription } = source;
      onProgress(`Validating '${file}'.`);
      const manifestEntry = manifestByFile.get(file);
      let observedRecord;
      let legalRevisionGuard;
      requireCompletePageMetadata(source);

      const target = manifestEntry?.pageId !== undefined
        ? liveById.get(manifestEntry.pageId)
        : liveByPath.get(pagePath);
      if (manifestEntry?.pageId === undefined && target !== undefined && pendingCreateFor(manifest, pagePath)) {
        throw documentError(
          "pages.create_unconfirmed",
          `An earlier push tried to create page '${pagePath || "/"}' from '${file}' without hearing back, and the site now has a `
            + "page at that path. It may be that create or someone else's page, so nothing will write over it: run "
            + "'taproot-site pull' to record the site's page, then reconcile it with this source and push again.",
          file,
        );
      }
      requirePendingLegalPathVacant(source, manifestEntry, target);
      // A generated source the site no longer has, or whose kind Taproot retired
      // (TR01308; the site deletes the page on its next synchronization), is
      // judged before its document is read: it is reported stale like any
      // other and never refused as an unknown kind that blocks the push.
      const generated = source.template === TEMPLATE_GENERATED;
      const retiredKind = generated && isRetiredGeneratedSource(source);
      if (generated && (target === undefined || retiredKind)) {
        if (targeted) {
          throw documentError(
            "pages.generated_create",
            retiredKind
              ? `'${file}' is the source of a generated page of a kind Taproot no longer publishes, and a push `
                + "cannot send one. Delete the file."
              : `'${file}' is a generated-page source, but the site has no generated page for it. Taproot creates `
                + "generated pages from the site's content; a push cannot create one. If the page no longer exists, "
                + "delete this file and run 'taproot-site pull'.",
            file,
          );
        }
        // The site retired this page (its folder or its kind is gone),
        // which is Taproot's doing, not a mistake in the workspace: it cannot
        // block the pages that do exist.
        staleGenerated.push({ file, path: displayPagePath(pagePath) });
        onProgress(
          `'${file}' is a generated-page source, but the site has no generated page at '${pagePath || "/"}' any more; `
            + "nothing is sent for it. Delete the file, or run 'taproot-site pull' to refresh the workspace.",
        );
        return;
      }
      const { document: document_, sourceBodyHash, structuredData, placeId } = await convertedWorkspacePageSource({
        source, mediaManifest, content, isNewPage: target === undefined && (online || manifest.pagesTruncated !== true),
      });
      if (documentTemplate(document_) === TEMPLATE_LEGAL && target === undefined && manifestEntry?.pageId !== undefined) {
        throw documentError("pages.legal_missing", `'${file}' tracks a legal page that the site no longer lists. Pull and reconcile it before creating another page.`, file);
      }
      // The file-keyed entry is gone whenever the file was renamed or replaced —
      // which is exactly what the pull, delete the `.pm.json`, author a `.md`
      // flow does. Falling back through the page's own identity keeps the
      // fields the workspace never restated; without it the whole-object
      // UpdatePage sends "" and false and silently clears both.
      const targetEntry = target === undefined ? undefined : manifestByPageId.get(target.pageId);
      const baseline = targetEntry?.baseline;
      const tagBaseline = normalizeAuthoredTagBaseline(baseline);
      const tagIntent = outgoingTagIntent(document_.tags, tagBaseline?.authoredTagSlugs);
      const description = generated
        // The manifest's title and description are what the site reported; the owner's are in the document.
        ? generatedPageDescription(document_.data, declaredDescription ?? targetEntry?.description ?? "")
        : declaredDescription ?? targetEntry?.description ?? "";
      const sentTitle = generated ? generatedPageTitle(document_.data, title) : title;
      const sentDescription = typeof description === "string" ? description : "";
      // A Markdown source carries its author in the front matter its hash
      // already covers; only a .pm.json page keeps one in the manifest, where
      // the key has to see it. Absent, the key is the one it always was.
      const markdownSource = source.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN;
      const markdownDocumentHash = !markdownSource
        ? ""
        : document_.tags === undefined
        ? canonicalDocumentHash(document_)
        : workspacePageSourceBodyHash(document_);
      // A page's display author and Person setting (TR01465): a typed document carries its own, a free-form page's
      // come from its source metadata (front matter, or the manifest entry for a .pm.json page).
      const freeFormPage = documentTemplate(document_) === TEMPLATE_FREE_FORM;
      const declaredPerson = freeFormPage
        ? source.declaredPerson ?? {}
        : { displayAuthor: document_.displayAuthor, structuredDataPerson: document_.structuredDataPerson };
      // Only a free-form .pm.json page keeps them in the manifest entry, where the key has to see them. A Markdown
      // source's front matter is already in the hash, and the entry of a page switched to Markdown is ignored.
      const keyedInEntry = freeFormPage && !markdownSource;
      const keyPerson = keyedInEntry ? declaredPerson : {};
      const contentKeyFor = (author, inputHash = source.markdownBodyHash ?? source.sourceHash, override) => pageContentKey(
        inputHash,
        pageEntryMetadata({
          title: sentTitle,
          path: pagePath,
          description: sentDescription,
          author: markdownSource ? "" : author,
          ...keyPerson,
          ...override,
        }),
        markdownDocumentHash,
      );
      // A generated page has no author, so its key is final here. Every other
      // page's key waits for the author resolved below.
      let contentKey = contentKeyFor("");
      const bodyMatches = (author) => {
        if (baseline?.contentKey === contentKey) return true;
        if (
          sourceBodyHash === undefined || sourceBodyHash !== baseline?.sourceBodyHash
          || (document_.tags === undefined && !Array.isArray(tagBaseline?.authoredTagSlugs))
        ) return false;
        // Tag-bearing JSON can keep its body and metadata through edits to the tag labels.
        return baseline.contentKey === contentKeyFor(author, sourceBodyHash)
          || (baseline.sourceHash !== undefined && baseline.contentKey === contentKeyFor(author, baseline.sourceHash));
      };
      // The source and everything sent with it match what the site last agreed
      // to, so sending again would only turn an approved page back into a draft.
      // Not when the operator was shown a conflict for this page (the record
      // exists to let this push reassert the source), and not when the source
      // moved or changed format, which the send re-registers in the manifest.
      const isUnchanged = (record, author = "") => target !== undefined
        && tagIntent === undefined
        && record === undefined
        && targetEntry?.file === file
        && targetEntry.sourceFormat === source.sourceFormat
        && bodyMatches(author);
      // An untouched generated page is not this push's to judge. Taproot
      // moves its revision and its path on its own (a folder that
      // gained a post), and refusing the whole push for a page nothing here
      // sends would make one renamed page block every other edit.
      let untouchedGenerated = false;
      if (generated) {
        const observedFile = internalPageObservedRevisionFile(target.pageId);
        if (observedFile !== undefined) await workspaceFileExists(workspaceDir, observedFile);
        untouchedGenerated = isUnchanged(await readObservedPageRecord(workspaceDir, target.pageId));
        if (!untouchedGenerated) {
          requireGeneratedUpdate({ file, pagePath, target, entry: manifestEntry ?? targetEntry, document_ });
        }
      }
      const workspaceSystemKind = systemPageKind(pagePath);
      if (target === undefined) {
        if (workspaceSystemKind !== undefined) {
          throw documentError(
            "pages.system_page_missing",
            `'${file}' claims the system ${workspaceSystemKind === "home" ? "home" : "404"} page, `
              + "which is seeded by Taproot and can only be updated. No such page exists on this site.",
            // The homepage's field carries its documented '/' spelling, the
            // same normalization every not-found in this package now uses.
            pagePath || "/",
          );
        }
      } else {
        const livePath = normalizePagePath(target.path) ?? target.path;
        if (systemPageKind(livePath) !== undefined && livePath !== pagePath) {
          throw documentError(
            "pages.system_path_immutable",
            `'${file}' would move the system ${systemPageKind(livePath) === "home" ? "home" : "404"} page `
              + `from '${livePath}' to '${pagePath}'. System page paths are immutable.`,
            file,
          );
        }
        const sourceTemplate = documentTemplate(document_);
        if (target.templateType !== PAGE_TEMPLATES[sourceTemplate].wireType) {
          throw documentError(
            "pages.template_immutable",
            `'${file}' is a ${sourceTemplate} source, but page '${livePath}' has template type `
              + `${target.templateType}. A page's template type is immutable after creation: author the page `
              + "with the template it already has, or create a new page at another path.",
            file,
          );
        }
        // The record this push may spend has to be removable after the send:
        // a directory or a symlink at its path is refused here, before any
        // page is written, rather than discovered after the site has changed.
        const observedRecordFile = internalPageObservedRevisionFile(target.pageId);
        if (observedRecordFile !== undefined) await workspaceFileExists(workspaceDir, observedRecordFile);
        const observed = await readObservedPageRecord(workspaceDir, target.pageId);
        observedRecord = observed;
        if (online && !untouchedGenerated) {
          const guard = {
            file,
            pagePath,
            target,
            entry: manifestByPageId.get(target.pageId),
            observedRevision: observed?.revision,
          };
          if (sourceTemplate === TEMPLATE_LEGAL) legalRevisionGuard = guard;
          else {
            if (tagIntent === undefined) requireReconciledRevision(guard);
            requireReconciledPageValue("displayDate", "display date", {
              ...guard, sent: freeFormPage ? undefined : document_.displayDate, observed,
            });
            requireReconciledPageValue("displayAuthor", "display author", {
              ...guard, sent: declaredPerson.displayAuthor, observed, strictObserved: freeFormPage,
            });
            requireReconciledPageValue("structuredDataPerson", "structuredDataPerson setting", {
              ...guard, sent: declaredPerson.structuredDataPerson, observed, strictObserved: true,
            });
          }
        }
      }

      const articleEndWrite = online ? articleEndWriteIntent({
        file, document: document_, target, baseline, observed: observedRecord,
      }) : undefined;

      const schedulePlan = planPublishAt({ freeFormPage, declaredPerson, document_, baseline, target });

      // The duplicate-source check above only catches two workspace files
      // fighting over one path. This catches the other half: a path some *live*
      // page already holds. Renaming onto it, or creating at it, is a duplicate
      // the server refuses — and without this it refuses mid-phase-two, after
      // earlier pages have been written. A page matching itself is the ordinary
      // update and is left alone.
      const holder = liveByPath.get(pagePath);
      if (!untouchedGenerated && holder !== undefined && holder.pageId !== target?.pageId) {
        throw documentError(
          "pages.path_taken",
          `'${file}' claims page path '${pagePath}', which page ${holder.pageId} already holds on this site. `
            + "Choose another path, or point this file at that page by pulling first.",
          file,
        );
      }

      await validateWorkspacePageDocument({
        workspaceDir,
        siteId,
        file,
        document: document_,
        content,
        getSharedThemeContexts: getSharedThemeContexts ?? (async () => {
          sharedThemeContexts ??= await readSharedThemeContexts(workspaceDir, siteId);
          return sharedThemeContexts;
        }),
      });

      const formHash = formPresentationHash(document_);
      const formPresentationWrite = online ? await formPresentationWriteIntent({
        file, hash: formHash, target, baseline, observed: observedRecord, readEditablePage: readFormPresentationPage, readFormIndex,
      }) : undefined;

      // Online, the listing says whom the site credits now; the baseline is
      // only whom it credited at the last reconcile. Discarding a draft in the
      // app can drop an author the CLI assigned, and the push must then ask
      // again rather than trust the record. A page that credits someone this
      // credential may not name keeps the recorded author (TR01196).
      const recordedAuthor = targetEntry?.baseline?.author;
      const heldAuthor = online && target !== undefined
        ? target.authorRef || (target.hasAuthor ? recordedAuthor : "")
        : recordedAuthor;
      const authorship = generated
        ? { author: "", sendAuthor: false }
        : await resolvePageAuthor({
          file,
          pagePath,
          declared: source.declaredAuthor ?? targetEntry?.author,
          recorded: heldAuthor,
          markdown: markdownSource,
          knownAuthors: getRecordedAuthors,
          refreshAuthors: getLiveAuthors,
        });
      const displayAuthor = generated
        ? {}
        : await checkDisplayAuthor({
          file,
          declared: declaredPerson.displayAuthor,
          held: online && target !== undefined ? target.displayAuthor : baseline?.displayAuthor,
          knownAuthors: getRecordedAuthors,
          refreshAuthors: getLiveAuthors,
        });
      contentKey = contentKeyFor(authorship.author);
      // An author the site no longer holds is a change to send, however the
      // source compares with the record.
      const unchanged = isUnchanged(observedRecord, authorship.author)
        && [articleEndWrite, formPresentationWrite, schedulePlan.publishAtWrite].every((write) => write === undefined)
        && !(online && target !== undefined && authorship.sendAuthor);
      if (documentTemplate(document_) === TEMPLATE_LEGAL && !unchanged && online) {
        if (legalRevisionGuard !== undefined) requireReconciledRevision(legalRevisionGuard);
        if (!legalDrafts) {
          throw documentError("pages.legal_grant_required", "Legal draft changes require an explicit site grant. Run 'taproot-site login --legal-drafts', then 'taproot-site --legal-drafts pages push'. If TAPROOT_SITE_KEY is set, unset it first.", file);
        }
        if (target !== undefined) {
          const recorded = targetEntry?.legal;
          const livePath = normalizePagePath(target.path) ?? target.path;
          const livePage = await readLegalPage(target);
          const liveDocument = workspaceDocumentFromPage(livePage, target.templateType);
          const identity = legalIdentity(document_.data);
          const same = (other) => other !== undefined && other.documentKey === identity.documentKey && other.documentRole === identity.documentRole;
          if (targetEntry === undefined || normalizePagePath(targetEntry.path) !== pagePath || livePath !== pagePath
              || !same(recorded) || documentTemplate(liveDocument) !== TEMPLATE_LEGAL || !same(legalIdentity(liveDocument.data))) {
            throw documentError("pages.legal_identity", `'${file}' changes or lacks the recorded legal document key, role or path. Pull and reconcile the page before editing.`, file);
          }
        }
      }
      // Check changed sources after the identity fence so a changed legal identity is named first (TR01433).
      if (!unchanged) {
        const refusal = documentTemplate(document_) === TEMPLATE_LEGAL
          ? legalRoleRefusal(legalIdentity(document_.data), pagePath, file, { platformLegalSite })
          : testerTermsNonLegalPathRefusal(pagePath, file);
        if (refusal !== undefined) throw refusal;
      }
      // Only for a page this push sends: a description stored before the limit
      // existed must not block a push that leaves it alone (TR01194). A
      // generated page's derived description is not the owner's to shorten;
      // its customDescription is checked with the document.
      if (!generated && !unchanged && [...sentDescription].length > DESCRIPTION_MAXIMUM_LENGTH) {
        throw documentError(
          "pages.description_too_long",
          `'${file}' has a ${[...sentDescription].length}-character description; it may be at most `
            + `${DESCRIPTION_MAXIMUM_LENGTH}, and search results show about ${DESCRIPTION_WARN_LENGTH}.`,
          file,
        );
      }
      // Use the declared or saved display author for the missing-reviewer check (TR01402).
      // An explicit empty value leaves the default to the site.
      const declaredDisplayAuthor = declaredPerson.displayAuthor;
      const siteDisplayAuthor = (online && target !== undefined ? target.displayAuthor : baseline?.displayAuthor) ?? "";
      const reviewAuthorMissing = documentTemplate(document_) === TEMPLATE_PLACE_REVIEW
        && authorship.author === ""
        && (declaredDisplayAuthor ?? siteDisplayAuthor) === ""
        // The site's own flag decides for a page it already has, so a display author cleared by this
        // push shows its warning on the next run, once the site reports the page without a credit.
        && (online && target !== undefined
          ? target.reviewAuthorMissing === true
          : targetEntry?.pageId === undefined || targetEntry.reviewAuthorMissing === true);
      // Whether the page leaves its Person out once this push is applied: what it declares, else what the site
      // reports, else what the workspace last recorded (a Markdown source keeps the live value only in its
      // baseline). Only the place-review check reads it (TR01465).
      const structuredDataPersonOmitted = (declaredPerson.structuredDataPerson
        ?? (online && target !== undefined ? target.structuredDataPerson : undefined)
        ?? (markdownSource ? undefined : targetEntry?.structuredDataPerson)
        ?? baseline?.structuredDataPerson) === false;
      planned.push({
        file,
        pagePath,
        title: sentTitle,
        // Only the owner's own description is warned about for length: the derived one is not theirs to shorten.
        declaredDescription: generated ? document_.data.customDescription : declaredDescription,
        metadataDescriptionKnown: generated || typeof declaredDescription === "string",
        contentKey,
        unchanged,
        description: sentDescription,
        author: authorship.author,
        sendAuthor: authorship.sendAuthor,
        reviewAuthorMissing,
        structuredDataPersonOmitted,
        // The resolved declaration, which a bare free-form document cannot show (TR01465).
        declaredPerson,
        // What a free-form .pm.json page's key is made of, so the push can re-key it once the entry holds what the
        // site now reports.
        ...(keyedInEntry
          ? {
            keyInputs: {
              inputHash: source.markdownBodyHash ?? source.sourceHash,
              metadata: { title: sentTitle, path: pagePath, description: sentDescription, author: authorship.author },
              documentHash: markdownDocumentHash,
            },
          }
          : {}),
        ...(authorship.unverified === true ? { authorUnverified: true } : {}),
        ...(displayAuthor.unverified === true ? { displayAuthorUnverified: true } : {}),
        document: document_,
        sourceFormat: source.sourceFormat,
        sourceHash: source.sourceHash,
        sourceBodyHash,
        ...(structuredData === undefined ? {} : { structuredData }),
        ...(placeId === undefined ? {} : { placeId }),
        requiresStructuredDataValidation: structuredData !== undefined || target?.hasBoundPlaceStructuredData === true,
        tagIntent,
        ...(articleEndWrite === undefined ? {} : { articleEndWrite }),
        ...schedulePlan,
        ...publishAtOnlyMark({
          keyedInEntry,
          publishAtWrite: schedulePlan.publishAtWrite,
          // Anything else this push sends; `observedRecord` marks a source being reasserted over the site's version.
          others: [tagIntent, articleEndWrite, formPresentationWrite, observedRecord, authorship.sendAuthor],
          baseline,
          keyWithAgreedTime: () =>
            contentKeyFor(authorship.author, undefined, { publishAt: baseline?.publishAt }),
        }),
        ...(formHash === undefined ? {} : { formPresentationHash: formHash }),
        ...(formPresentationWrite === undefined ? {} : { formPresentationWrite }),
        observedAuthoringV3Values: hasRecordedAuthoringV3Values(observedRecord),
        ...(tagIntent === undefined || target === undefined ? {} : {
          tagUpdate: { target, tagBaseline, bodyRevision: baseline?.revision },
        }),
        pageId: target?.pageId,
        storedStatus: target?.hasDraft ? PAGE_STATUS_DRAFT : target?.status,
        // The live revision this page would be sent against; `plan` binds it
        // into its hash so a concurrent edit invalidates the plan.
        revision: target?.bodyRevision,
        templateType: PAGE_TEMPLATES[documentTemplate(document_)].wireType,
        action: target === undefined ? "created" : "updated",
      });
    });
  }

  // Both claimants of a contested path, so a caller can say neither was counted (the problem names only the later one).
  const conflictedFiles = sources.filter((source) => conflicted.has(source.pagePath)).map((source) => source.file);
  return { targeted, sources, selected, planned, unresolved, staleGenerated, problems, conflictedFiles };
}

/**
 * Marks a page whose new publishAt is all this push would change, which leaves its schedule in place (TR01623). Only a
 * free-form .pm.json page can tell: its time is in the manifest entry, apart from the file's bytes. For any other page
 * the mark is left off.
 */
function publishAtOnlyMark({ keyedInEntry, publishAtWrite, others, baseline, keyWithAgreedTime }) {
  if (!keyedInEntry || publishAtWrite === undefined) return {};
  return { publishAtOnly: others.every((value) => !value) && baseline?.contentKey === keyWithAgreedTime() };
}

/**
 * A page about to lose its schedule has no schedule left to compare its file's time with. One whose file has a new time
 * may keep it, unless something else in it is known to have changed.
 */
function mayKeepSchedule(page) {
  return page.unchanged || page.action !== "updated"
    || (page.publishAtWrite !== undefined && page.publishAtOnly !== false);
}

/**
 * The pages a path-scoped push leaves waiting for approval: those sent now, and selected pages whose earlier draft is
 * still on the site, so a retry after a partial failure names both (TR01485 F10).
 */
function pagesWaitingForApproval(planned, saved, livePages) {
  // A save that changed only a scheduled page's publishAt leaves it approved.
  const sent = new Set(saved.filter((page) => page.hasDraft).map((page) => page.file));
  return planned.filter((page) => page.unchanged
    ? livePages.find((live) => live.pageId === page.pageId)?.hasDraft === true
    : sent.has(page.file));
}

/**
 * What follows a path-scoped push. A bare `approve` would take unrelated workspace drafts, so the step names the pages
 * left waiting, and a legal page goes to the app, which `approve` refuses (TR01485 F10). A batch too large to name
 * within `NEXT_STEP_BYTES` gets the batched step instead.
 */
function targetedApprovalStep(waiting) {
  const legal = waiting.filter((page) => isLegalTemplateType(page.templateType));
  const ordinary = waiting.filter((page) => !isLegalTemplateType(page.templateType));
  const named = ordinary.length > 0 ? pageApprovalSequence(ordinary.map((page) => displayPagePath(page.pagePath))) : undefined;
  return [
    named !== undefined && Buffer.byteLength(named, "utf8") > NEXT_STEP_BYTES ? BATCHED_APPROVAL_SEQUENCE : named,
    legal.length > 0 ? legalApprovalStep(legal.length) : undefined,
  ].filter(Boolean).join("; ");
}

/** The commands that schedule pages again, or where to find them when there are too many to list. */
function rescheduleSteps(canceled, budget) {
  if (canceled === undefined) return undefined;
  const steps = canceled.items.map((item) => item.nextStep).join("; ");
  return canceled.itemsTruncated || Buffer.byteLength(steps, "utf8") > budget
    ? "schedule each page that lost its schedule again, with its command from the progress output"
    : steps;
}

/**
 * What follows a push: any approval, then the command that schedules each page this push took off its schedule. A
 * bare `approve` leaves such pages alone, but naming one approves it, so a named approval drops them (TR01623).
 */
function pushNextStep({ targeted, planned, applied, livePages, legalFiles, imagesSet }, saved, canceled) {
  const lost = new Set([...saved, ...livePages].filter((page) => page.canceledPublishAt).map((page) => page.pageId));
  const waiting = pagesWaitingForApproval(planned, saved, livePages).filter((page) => !lost.has(page.pageId));
  let approval;
  if (waiting.length > 0 && (targeted || applied.length > 0 || imagesSet)) {
    approval = requiresNamedApproval(targeted, applied, legalFiles) ? targetedApprovalStep(waiting) : "approve";
  } else if (imagesSet) approval = "deploy --staging";
  const budget = NEXT_STEP_BYTES - Buffer.byteLength(approval ?? "", "utf8");
  return [approval, rescheduleSteps(canceled.canceledSchedules, budget)].filter(Boolean).join("; ") || undefined;
}

function missingPathError(file) {
  return documentError(
    "pages.path_missing",
    `'${file}' does not declare a usable page path. Add 'path:' to its front-matter (use an empty value for the home page).`,
    file,
  );
}

/**
 * The generated-page sources whose page the site no longer has, as a result
 * field (TR01195). Reported rather than refused: the site retired the page, and
 * nothing is sent for the file.
 */
export function staleGeneratedSourcesField(staleGenerated) {
  return staleGenerated.length === 0
    ? {}
    : { staleGeneratedSources: { total: staleGenerated.length, ...reportedList("items", staleGenerated, LIST_BYTES) } };
}

/** The live target and any tag write that apply must still find after earlier steps. */
export function plannedPageWriteIdentity(page) {
  return [
    page.pageId ?? "",
    page.revision ?? "",
    page.action,
    page.authoringV3 === true,
    // The write would cancel this schedule, so one the plan did not name makes the plan stale (TR01623).
    { cancels: page.schedule },
    ...(page.structuredData === undefined ? [] : [{ structuredData: page.structuredData }]),
    ...[page.articleEndWrite, page.formPresentationWrite].filter((write) => write !== undefined),
    ...(page.tagIntent === undefined ? [] : [
      page.tagIntent.names,
      page.tagFields?.expectedAuthoredTagRevision ?? "",
      page.tagFields?.expectedBodyRevision ?? "",
    ]),
  ];
}

export async function structuredDataWriteProblems(client, siteId, sending) {
  const problems = [];
  for (const page of sending) {
    if (!page.requiresStructuredDataValidation) continue;
    await collectProblems(problems, { area: CHECK_AREA.pages, file: page.file }, () =>
      setStructuredData(client, siteId, "page", page.pageId ?? NEW_AUTHORING_PAGE, page.structuredData, {
        expectedRevision: page.revision,
        validateOnly: true,
        // An empty Article or Album place detaches it. An omitted place keeps the current association.
        proposedPlaceId: page.placeId ?? (page.pageId === undefined ? "" : undefined),
      }));
  }
  return problems;
}

// The most page paths one compatibility refusal names; the rest are counted.
const COMPATIBILITY_PAGES_NAMED = 10;

/**
 * The new fields this page would send (TR01465): `structuredDataPerson` on any template that takes it, and
 * `displayAuthor` on a free-form page (the byline templates have always sent theirs). A page this push skips as
 * unchanged sends nothing, so declaring a key it already holds is not a send. A page that is sent writes every
 * key it declares, so declared and sent are the same thing here.
 */
function newPersonFieldsSent(page) {
  if (page.unchanged) return [];
  return [
    ...(page.declaredPerson?.structuredDataPerson === undefined ? [] : ["structuredDataPerson"]),
    ...(isFreeFormTemplateType(page.templateType) && page.declaredPerson?.displayAuthor !== undefined
      ? ["displayAuthor"]
      : []),
  ];
}

function namedPaths(paths) {
  const more = paths.length - COMPATIBILITY_PAGES_NAMED;
  return `${paths.slice(0, COMPATIBILITY_PAGES_NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/**
 * The compatibility gate for pages (TR01465): `cli.taproot_outdated` when the sign-in exchange reported a latest
 * release older than the one that accepts the page Person fields and this run would send one, else undefined. The
 * CLI ships separately from the API, so an API that was not rolled out would ignore the fields (or, for a
 * free-form display author, store it without publishing it). Raised before the first write, after only the reads
 * that work out the planned pages. `plan` reports it as a problem, and `apply` raises it before it compares the
 * plan hash.
 */
function pagePersonCompatibilityRefusal(session, planned) {
  const reported = session?.release?.latestVersion;
  if (!taprootLacksPagePersonFields(reported)) return undefined;
  const pathsByField = new Map();
  for (const page of planned) {
    for (const field of newPersonFieldsSent(page)) {
      pathsByField.set(field, [...(pathsByField.get(field) ?? []), displayPagePath(page.pagePath)]);
    }
  }
  if (pathsByField.size === 0) return undefined;
  return taprootOutdatedError(
    [...pathsByField.keys()],
    `The push would send ${[...pathsByField].map(([field, paths]) => `${field} for ${namedPaths(paths)}`).join("; ")}.`,
    reported,
  );
}

/**
 * The same gate for the card colors a folder names (TR01474): a Taproot that predates them would take the page and
 * ignore `cardContext`, so the colors would never apply. Clearing sends an empty name, which an older Taproot cannot
 * hold, so only a named context is refused.
 */
export function folderCardContextCompatibilityRefusal(session, planned) {
  const reported = session?.release?.latestVersion;
  if (!taprootLacksFolderCardContext(reported)) return undefined;
  const paths = planned
    .filter((page) => !page.unchanged && folderCardContext(page.document) !== "")
    .map((page) => displayPagePath(page.pagePath));
  if (paths.length === 0) return undefined;
  return taprootOutdatedError(
    ["cardContext"],
    `The push would send cardContext for ${namedPaths(paths)}.`,
    reported,
    FOLDER_CARD_CONTEXT_RELEASE,
  );
}

/** The first compatibility refusal for the pages a run would send, or undefined. */
export function pageCompatibilityRefusal(session, planned) {
  return pagePersonCompatibilityRefusal(session, planned) ?? folderCardContextCompatibilityRefusal(session, planned);
}

/** What a dry run or a plan reports for one planned page. */
export function plannedPageItem(page) {
  return { file: page.file, path: displayPagePath(page.pagePath), action: page.unchanged ? "unchanged" : page.action };
}

/**
 * The pre-staging image check (TR01371): one read of the site's records for every image the selected pages place,
 * taken once after the push's problems are refused and before anything is written. A failed read never fails the
 * push. `apply` already holds the plan, so it carries no check.
 */
async function startImagePrecheck(invocation, client, siteId, planned) {
  if (invocation.plannedPages !== undefined) return undefined;
  const pages = placedImageIdsForPages(planned);
  return { pages, state: await readImageRecords(client, siteId, pages.flatMap((page) => page.imageIds)) };
}

/**
 * The flagged push's report of what it would set (a dry run) or did set, with the skip reason of every other
 * candidate, plus the warning that a failed read left images unchecked. Absent without the flag, and under apply.
 */
function describedImagesFor(precheck, plan, outcome, onProgress) {
  if (outcome === undefined) {
    outcome = {
      set: plan.filter((item) => item.description !== undefined).map((item) => ({ imageId: item.imageId, description: item.description })),
      skipped: plan.filter((item) => item.description === undefined).map((item) => ({ imageId: item.imageId, reason: item.reason })),
    };
  }
  const unread = outcome.skipped.filter((item) => item.reason === "not_read").length;
  if (precheck.state.reason !== undefined) {
    onProgress(
      `Warning: --describe-missing-images could not read every image record (${precheck.state.reason.code}); `
        + `${unread} image(s) were skipped as not_read.`,
    );
  }
  return describedImagesBlock(outcome, precheck.state);
}

/**
 * Adds `siteHealthPrecheck` to the result, built from the records as they are now (so a later step that updates
 * them in place is reflected), printing its progress lines, and fitted to the output bound.
 */
export function withImagePrecheck(result, precheck, onProgress) {
  if (precheck === undefined) return result;
  const block = evaluateImagePrecheck(precheck.state, precheck.pages, onProgress);
  // A block the result already carries (the describe flag's `describedImages`) shrinks with the new one, after it.
  const { describedImages, ...base } = result;
  const blocks = { siteHealthPrecheck: block, ...(describedImages === undefined ? {} : { describedImages }) };
  return {
    ...base,
    ...fitPrecheckToBudget(base, blocks, [
      "siteHealthPrecheck.notInSiteLibrary",
      "siteHealthPrecheck.imageFindings",
      "describedImages.set",
      "describedImages.skipped",
    ]),
  };
}

function pushTemplate(page, idByKey, session) {
  const template = wireTemplate(withFormIds(page.document, idByKey));
  // A Taproot that predates folder card colors would ignore the field, so no request carries it. Only an empty
  // one can reach here: a name was already refused (TR01474).
  if (taprootLacksFolderCardContext(session?.release?.latestVersion)) delete template.generatedPageData?.cardContext;
  return template;
}

function requirePlannedPageWrites(plannedPages, planned, problems) {
  // Under apply, the workspace read ledger has already held every source and
  // manifest to the plan. What it cannot see is the site: every page the plan
  // would send must still be the page, revision and action it listed, and
  // nothing it did not list may be sent. A planned page can still turn out
  // unchanged, when an upload deduplicates to the image it already shows, and
  // is then skipped.
  if (plannedPages !== undefined) {
    const byFile = new Map(planned.map((page) => [page.file, page]));
    for (const [file, expected] of plannedPages) {
      const page = byFile.get(file);
      if (page === undefined || stableJson(plannedPageWriteIdentity(page)) !== expected) {
        throw withFullProblems(planStale(`'${file}'`, file), problems);
      }
    }
    const unplanned = planned.find((page) => !page.unchanged && !plannedPages.has(page.file));
    if (unplanned !== undefined) throw planStale(`'${unplanned.file}'`, unplanned.file);
  }
}

export async function pagesPush(invocation) {
  const session = await openSession(invocation);
  const { client, config, siteId, now, onProgress } = session;
  const dryRun = invocation.dryRun === true;
  // One advisory line before this verb does any work, and only when the
  // exchange said the platform is paused. It changes nothing else: the write
  // still runs and its refusal still classifies as platform_paused (TR00692).
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_PAGES_PUSH);
  // Both manifests are bound to the site before anything is planned or sent:
  // every id in them is site-scoped, and a workspace pulled from another site
  // reads as entirely valid until phase two is already writing.
  const manifest = await readManifest(config.workspaceDir, siteId);
  if (manifest.settingsOnly === true) {
    throw new SiteAuthoringError(
      "pages.pull_required",
      "Run a full 'taproot-site pull' before pushing pages.",
      { field: "settingsOnly", exitCode: 2 },
    );
  }
  const mediaManifest = await readMediaManifest(config.workspaceDir, siteId);
  const content = requireContentFunctions(await loadContentModule(invocation.content));
  const requestedPaths = Array.isArray(invocation.pagePaths)
    ? new Set(invocation.pagePaths.map((value) => {
      const normalized = normalizePagePath(value);
      if (normalized === undefined) {
        throw new SiteAuthoringError(
          "pages.page_path_invalid",
          `'${typeof value === "string" ? value : String(value)}' is not a usable page path.`,
          { field: typeof value === "string" ? value : undefined, exitCode: 2 },
        );
      }
      return normalized;
    }))
    : undefined;
  // Refused before any request: a registry that contradicts itself describes
  // some other workspace, and a selection cannot make that safe.
  requireManifestSourceRegistry(pageSourceRegistry(manifest));

  // The shared list, so the set `pull` refuses to write over is exactly the set
  // this walks: a file one counted and the other ignored would be a page pushed
  // from a workspace nothing proved the ownership of.
  const files = await walkWorkspaceFiles(config.workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS);
  if (files.length === 0) {
    throw new SiteAuthoringError(
      "pages.none_found",
      `No Markdown or ProseMirror page files were found under '${PAGES_DIRECTORY}/' in the workspace.`,
      { field: PAGES_DIRECTORY },
    );
  }

  return await withRefusalGuidance(onProgress, "push", async () => {
    onProgress("Listing the site's pages to resolve creates from updates.");
    const { pages: livePages, truncated } = await listSitePages(client, siteId, { onProgress });
    if (truncated) {
      // Every create-or-update decision below is made against this list. A
      // partial one turns a tracked page into a create, which the server then
      // refuses for a duplicate path — mid-phase-two, after earlier pages have
      // already been written.
      throw new SiteAuthoringError(
        "pages.live_list_truncated",
        "The site has more pages than this CLI can enumerate, so an update cannot be told from a create. "
          + "No page was pushed.",
        { field: PAGES_DIRECTORY },
      );
    }
    const readEditablePage = (target) => getPage(client, target.pageId, target.hasDraft ? PAGE_STATUS_DRAFT : target.status);
    const readFormIndex = liveFormIndexReader(client, siteId);
    const plan = await planPages({
      workspaceDir: config.workspaceDir,
      siteId,
      manifest,
      mediaManifest,
      content,
      files,
      livePages,
      online: true,
      legalDrafts: session.legalDrafts === true,
      platformLegalSite: session.legalDraftPlatformSite === true,
      readLegalPage: readEditablePage,
      readFormPresentationPage: readEditablePage,
      readFormIndex,
      requestedPaths,
      refreshAuthors: liveAuthorsRefresher({
        client,
        workspaceDir: config.workspaceDir,
        siteId,
        // A dry run writes nothing, authors.json included.
        write: !dryRun,
        onProgress,
      }),
      onProgress,
    });
    const { planned, targeted, unresolved, staleGenerated } = plan;
    const reusablePlacements = await checkLiveReusablePlacements(client, siteId, planned, onProgress);
    const surfaceWarnings = await pageSurfaceWarnings(session, manifest, plan, reusablePlacements);
    appendAll(plan.problems, reusablePlacements.problems);
    const tagCapabilities = await preflightPageTagWrites(client, siteId, plan, invocation.pageTagCapabilities);
    const articleEndCapabilities = await preflightArticleEndWrites(client, siteId, plan, invocation.pageArticleEndCapabilities ?? tagCapabilities);
    await preflightPagePresentationWrites(client, siteId, plan, manifest, readFormIndex,
      invocation.pageFormPresentationCapabilities ?? articleEndCapabilities ?? tagCapabilities);
    await preflightFolderCardContexts(client, siteId, plan);
    appendAll(plan.problems, latestPostsTagProblems(planned, manifest, { sendingOnly: true }));
    // A page that places a video names it by id, and only the library knows
    // whether that id is one of this site's videos. Asked once for the whole
    // push, before anything is written, so a page cannot be sent that
    // publishing would then refuse.
    appendAll(plan.problems, await placedVideoProblems(client, siteId, planned));
    // Likewise a form: pages store its id, which only the site's own forms can supply.
    const placedForms = await placedFormProblems(planned, readFormIndex, () => workspaceFormKeys(config.workspaceDir));
    appendAll(plan.problems, placedForms.problems);

    requirePlannedPageWrites(invocation.plannedPages, planned, plan.problems);
    // What this run actually looked at, so automation can tell a targeted
    // push from a whole-workspace one without inferring it from counts.
    const selection = {
      selection: targeted ? "targeted" : "workspace",
      ...(targeted
        ? reportedList("selectedPaths", [...requestedPaths].sort().map((pagePath) => pagePath || "/"), LIST_BYTES)
        : {}),
      discovered: files.length,
    };
    // Warned about only for pages this push sends, so an unchanged page is not
    // re-reported every time.
    const sending = planned.filter((page) => !page.unchanged);
    const compatibility = pageCompatibilityRefusal(session, planned);
    if (compatibility !== undefined) throw compatibility;
    const warnings = {
      ...autolinkWarnings(sending, onProgress),
      ...descriptionWarnings(sending, onProgress),
      // The shared structure rule, so a push says what validate would about the pages it sends (TR01465).
      ...pushSiteFindings(sending, onProgress),
    };
    const refusalSummary = dryRun ? "pages push --dry-run found problems and sent nothing" : "pages push sent nothing";
    refuseProblems(plan.problems, refusalSummary);
    // Apply already validated these writes before media upload and checked the plan's page identities above.
    if (invocation.plannedPages === undefined) {
      refuseProblems(await structuredDataWriteProblems(client, siteId, sending), refusalSummary);
    }
    const placeQuestions = [];
    const seenPlaceIds = new Set();
    for (const page of sending) {
      if (page.placeId && !seenPlaceIds.has(page.placeId)) {
        seenPlaceIds.add(page.placeId);
        placeQuestions.push(await placeDetails(session, page.placeId));
      }
    }
    const guidedPlaces = placeQuestions.length === 0 ? {} : reportedList("placeDetails", placeQuestions, LIST_BYTES);
    if (dryRun) {
      const precheck = await startImagePrecheck(invocation, client, siteId, planned);
      const describedImages = invocation.describeMissingImages === true && precheck !== undefined
        ? describedImagesFor(precheck, planImageDescriptions(precheck.state, precheck.pages), undefined, onProgress)
        : undefined;
      const toCancel = await reportSchedulesToCancel(client, siteId, planned, { now, onProgress });
      const keptSchedules = publishAtWarnings(planned.filter(mayKeepSchedule), onProgress, { beforePush: true });
      onProgress("Dry run: nothing was sent.");
      const result = withImagePrecheck(successResult(VERB_PAGES_PUSH, siteId, {
        dryRun: true,
        ...guidedPlaces,
        pages: {
          total: planned.length,
          unchanged: planned.filter((page) => page.unchanged).length,
          wouldCreate: planned.filter((page) => !page.unchanged && page.action === "created").length,
          wouldUpdate: planned.filter((page) => !page.unchanged && page.action === "updated").length,
          ...selection,
          validated: planned.length,
          ...staleGeneratedSourcesField(staleGenerated),
          ...reportedList("items", planned.map(plannedPageItem), ITEMS_BYTES),
        },
        ...warnings,
        ...toCancel,
        ...keptSchedules,
        ...(describedImages === undefined ? {} : { describedImages }),
      }), precheck, onProgress);
      return appendSurfaceWarnings(appendReusablePlacementReport(result, reusablePlacements.report, onProgress), surfaceWarnings);
    }
    // Before the video posters are copied, so a poster this push places is outside the check; the stored report
    // after staging covers it.
    const precheck = await startImagePrecheck(invocation, client, siteId, planned);
    await copyVideoEmbedPosters(client, siteId, planned, { onProgress, now });

    // Phase two: send. The manifest is written back even if a later page fails,
    // so a retry updates the pages this run created rather than duplicating them.
    const applied = [];
    // Each saved page as the site answered, which says whether the save canceled its schedule (TR01623).
    const saved = [];
    let canceled = {};
    let manifestDirty = false;
    // The page whose request is in flight, so a failure names it and not the next one.
    let attempting;
    try {
      for (const page of planned) {
        if (page.unchanged) {
          onProgress(`Skipping '${page.pagePath}': '${page.file}' is unchanged since the last pull or push.`);
          continue;
        }
        onProgress(`${page.action === "created" ? "Creating" : "Updating"} '${page.pagePath}' from '${page.file}'.`);
        const template = pushTemplate(page, placedForms.idByKey, session);
        const fields = {
          path: page.pagePath,
          title: page.title,
          shortDescription: page.description,
          template,
          ...wirePageFields(page.document, page.declaredPerson),
          ...page.tagFields,
          ...page.articleEndWrite,
          ...page.publishAtWrite,
          ...page.formPresentationWrite,
          ...(page.structuredData === undefined ? {} : { structuredDataPatchJson: JSON.stringify(page.structuredData) }),
          ...(page.requiresStructuredDataValidation && page.revision !== undefined
            ? { expectedBodyRevision: page.revision } : {}),
          // Only a name the site has not been told: repeating the author a page
          // already has would let a later change of that person's permissions
          // refuse a push that changes nothing about authorship.
          ...(page.sendAuthor ? { author: page.author } : {}),
        };
        // A create whose answer is lost may still have made the page. Recorded
        // first, so a later push or plan that finds a page at this path refuses
        // to treat it as this workspace's own until a pull adopts it.
        if (page.action === "created") {
          manifest.pendingCreates = { ...pendingCreates(manifest), [page.pagePath]: page.file };
          await writeManifest(config.workspaceDir, manifest);
        }
        attempting = page;
        let summary;
        try {
          summary = page.action === "created"
            ? await createPage(client, { siteId, ...fields }, page.authoringV3)
            : await updatePage(client, page.pageId, { pageId: page.pageId, ...fields }, page.authoringV3);
        } catch (error) {
          const formError = translateFormPresentationRefusal(translateStructuredDataRefusal(error), page);
          throw translateCardContextRefusal(
            translateAuthorRefusal(translatePageTagRefusal(translateArticleEndRefusal(formError, page), page), page.file),
            page.file,
          );
        }
        attempting = undefined;
        manifestDirty = true;
        if (page.action === "created") {
          delete manifest.pendingCreates[page.pagePath];
          if (Object.keys(manifest.pendingCreates).length === 0) delete manifest.pendingCreates;
        }
        applied.push(appliedPageEntry(page, summary, onProgress));
        saved.push({ ...summary, file: page.file });
        // `entry?.` because a hand-edited manifest can hold a null in the list,
        // and a raw TypeError here would collapse to an opaque `site.failed`
        // *after* pages had already been created — the one place in this verb
        // where a crash costs more than a refusal.
        const existing = manifest.pages.find((entry) => entry?.pageId === summary.pageId)
          ?? manifest.pages.find((entry) => entry?.pageId === undefined && entry?.file === page.file);
        const record = existing ?? {};
        // The author the site holds now: what it reports, else what was just
        // accepted, else what this workspace already knew it held.
        const heldAuthor = summary.authorRef
          || (page.sendAuthor ? page.author : parseAuthorReference(record.baseline?.author)?.value ?? "");
        const bodyBaseline = articleEndBaselineAfterWrite(record.baseline, page, summary);
        // A free-form .pm.json page records its person values in the manifest entry, as a pull would write them,
        // so a clear or a restore this push sent is dropped from the entry and the key is the absent-form one.
        const entryPerson = page.keyInputs === undefined ? undefined : entryPersonAfterWrite(page, summary);
        const baselineStructuredDataPerson = summary.structuredDataPerson ?? record.baseline?.structuredDataPerson;
        const formHash = bodyBaseline.revision === undefined ? undefined
          : bodyBaseline.revision === summary.bodyRevision ? page.formPresentationHash : record.baseline?.formPresentationHash;
        Object.assign(record, {
          pageId: summary.pageId,
          resourceId: summary.resourceId || record.resourceId || "",
          path: summary.path,
          title: page.title,
          description: page.description,
          status: summary.status,
          templateType: page.templateType,
          hasDraft: summary.hasDraft,
          // The registry: this file, in this format, is now the page's one
          // authoritative source, whatever the entry said before. That is what
          // makes the documented format change — remove the old source, author
          // the other beside it — stick after a single push.
          file: page.file,
          sourceFormat: page.sourceFormat,
          workspaceMode: PAGE_WORKSPACE_MODE_EDITABLE,
          // The page's remote body is now derived from exactly these bytes.
          // No remote *hash* is recorded: a read re-projects image delivery and
          // re-serializes component data, so a hash of what was sent is not
          // comparable with a hash of what a pull would read, and the next pull
          // establishes that half from what it actually reads.
          //
          // The revision is different in kind and is recorded here. It is the
          // site's own statement about the stored state this mutation just
          // wrote, so it is directly comparable with the revision the next read
          // reports — which is what lets the *next* push tell "nobody else
          // touched this page" from "someone did", without a pull in between.
          // Absent against a Taproot that predates the contract, and then
          // dropped rather than carried forward: this push moved the stored
          // state, so whatever was recorded describes a version that no longer
          // exists, and keeping it would refuse the *next* push over a change
          // this workspace made itself.
          baseline: {
            sourceHash: page.sourceHash,
            ...(page.sourceBodyHash === undefined ? {} : { sourceBodyHash: page.sourceBodyHash }),
            contentKey: entryPerson === undefined
              ? page.contentKey
              : pageContentKey(
                page.keyInputs.inputHash,
                pageEntryMetadata({ ...page.keyInputs.metadata, ...entryPerson }),
                page.keyInputs.documentHash,
              ),
            ...tagBaselineAfterWrite(record.baseline, page, summary),
            ...bodyBaseline,
            ...(formHash === undefined ? {} : { formPresentationHash: formHash }),
            ...authoringV3PageBaseline(page.document),
            // Recorded for the pages whose push sends a date, so the next push
            // can tell a date the site changed from one it already holds.
            ...(sentDisplayDate(page.templateType) ? { displayDate: summary.displayDate } : {}),
            ...publishAtBaseline(page.publishAt, summary),
            // Recorded from the handle the write's answer returns, so a second
            // push with no pull between compares with what the site holds now.
            ...(sentDisplayAuthor(page.templateType) ? { displayAuthor: summary.displayAuthor } : {}),
            // The setting the answer reports, or the one already recorded when an older replica says nothing (TR01465).
            ...(sentStructuredDataPerson(page.templateType) && baselineStructuredDataPerson !== undefined
              ? { structuredDataPerson: baselineStructuredDataPerson }
              : {}),
            ...(heldAuthor === "" ? {} : { author: heldAuthor }),
          },
          pendingApproval: summary.hasDraft,
        });
        // What the source names, kept beside the site's own for a .pm.json
        // page, whose manifest entry is the only place it is written down.
        if (documentTemplate(page.document) === TEMPLATE_LEGAL) record.legal = legalIdentity(page.document.data);
        if (summary.reviewAuthorMissing === undefined) delete record.reviewAuthorMissing;
        else record.reviewAuthorMissing = summary.reviewAuthorMissing && page.author === "";
        if (page.author === "") delete record.author;
        else record.author = page.author;
        // A page now authored as Markdown, or typed, keeps these in its source and baseline only.
        delete record.displayAuthor;
        delete record.structuredDataPerson;
        delete record.publishAt;
        if (entryPerson !== undefined) Object.assign(record, entryPerson);
        if (existing === undefined) manifest.pages.push(record);
        // The override this page's record permitted has now been taken, and
        // the baseline above records what the site holds because of it.
        // Keeping the record would let a *later* push overwrite somebody
        // else's edit without anyone having been shown it. Removed after the
        // manifest record is written, so a failure here can never leave a
        // successful mutation unrecorded; the record's shape was checked
        // before anything was sent.
        const observedRevisionFile = internalPageObservedRevisionFile(summary.pageId);
        if (observedRevisionFile !== undefined) {
          await deleteWorkspaceFile(config.workspaceDir, observedRevisionFile);
        }
      }
    } catch (error) {
      // Each page is its own request, so a failure partway leaves earlier
      // pages written. Name every page's outcome; the manifest below records
      // the written ones, so a retry updates rather than duplicates them.
      // The labels are bounded, so the failure and the count of what was not
      // sent come first and the written pages after.
      if (error instanceof SiteAuthoringError) {
        // A create the site refused outright made nothing, so it leaves no marker.
        if (attempting?.action === "created" && !outcomeUnknown(error)) {
          delete manifest.pendingCreates[attempting.pagePath];
          if (Object.keys(manifest.pendingCreates).length === 0) delete manifest.pendingCreates;
          manifestDirty = true;
        }
        const sent = new Set(applied.map((entry) => entry.file));
        const unsent = planned.filter((page) => !page.unchanged && !sent.has(page.file) && page !== attempting);
        error.withCompletedWrites([
          ...(attempting === undefined
            ? []
            // An ambiguous or unreadable answer may have committed; the next pull or plan tells.
            : [`page ${attempting.pagePath || "/"}: ${outcomeUnknown(error) ? "unknown" : "failed"}`]),
          ...(unsent.length === 0 ? [] : [`${unsent.length} more page(s): not sent`]),
          ...(error.completedWrites ?? []),
          ...applied.map((entry) => `page ${entry.path || "/"}: ${entry.action}`),
        ]);
      }
      throw error;
    } finally {
      try {
        await savePushState(manifestDirty, session, manifest, applied);
      } finally {
        // Here so that a push that fails partway still names what its saved pages lost.
        // An unchanged page may have lost its schedule to an earlier push, and still needs a new one.
        const unchangedIds = new Set(planned.filter((page) => page.unchanged).map((page) => page.pageId));
        canceled = await reportCanceledSchedules(
          client, siteId, [...saved, ...livePages.filter((page) => unchangedIds.has(page.pageId))], { now, onProgress });
      }
    }
    const lostFiles = new Set(saved.filter((page) => page.canceledPublishAt).map((page) => page.file));
    const keptSchedules = publishAtWarnings(planned.filter((page) => !lostFiles.has(page.file)), onProgress);

    // The flag sets missing image defaults only now, after the pages are saved, so a refused push sets nothing. A
    // failure here fails the command, and the pages saved above stay saved.
    let describedImages;
    if (invocation.describeMissingImages === true && precheck !== undefined) {
      const plan = planImageDescriptions(precheck.state, precheck.pages);
      let outcome;
      try {
        outcome = await describeMissingImages({ client, siteId, state: precheck.state, plan });
      } catch (error) {
        if (error?.describeOutcome !== undefined && typeof error.withCompletedWrites === "function") {
          error.withCompletedWrites(completedWritesForDescribe({
            outcome: error.describeOutcome,
            savedPages: applied.map((entry) => `page ${entry.path || "/"}: ${entry.action}`),
          }));
        }
        throw error;
      }
      describedImages = describedImagesFor(precheck, plan, outcome, onProgress);
      if (outcome.set.length > 0) {
        onProgress(`Set the default description of ${outcome.set.length} image(s). Deploy to update published usages.`);
      }
    }
    // With nothing set the next step is what it always was. After images were set, a page still holding a draft
    // (sent now, or sent earlier and not approved) is approved first: deploying would stage the older approved content.
    const imagesSet = describedImages !== undefined && describedImages.set.total > 0;
    const legalFiles = new Set(planned.filter(page => isLegalTemplateType(page.templateType)).map(page => page.file));
    const nextStep = pushNextStep({ targeted, planned, applied, livePages, legalFiles, imagesSet }, saved, canceled);

    // Pages are authorless unless a source names an author, and an owner
    // otherwise finds the missing byline only after publishing (TR01196).
    const authorless = applied.filter((entry) =>
      entry.action === "created" && !legalFiles.has(entry.file) && entry.author === undefined && entry.displayAuthor === undefined);
    if (authorless.length > 0) {
      onProgress(
        `${authorless.length} page(s) were created without an author, so they publish with no byline. To credit one, `
          + "add 'author: <handle or email>' to its front matter or run 'taproot-site pages meta set <path> --author "
          + "<handle or email>', then push again; 'taproot-site authors list' shows who can be named.",
      );
    }
    const result = withImagePrecheck(successResult(VERB_PAGES_PUSH, siteId, {
      ...guidedPlaces,
      pages: {
        total: planned.length,
        unchanged: planned.filter((page) => page.unchanged).length,
        created: applied.filter((entry) => entry.action === "created").length,
        updated: applied.filter((entry) => entry.action === "updated").length,
        ...selection,
        validated: planned.length,
        ...summarizeBylineWrites(applied),
        ...(unresolved.length > 0
          ? { unresolved: unresolved.length, ...reportedList("unresolvedItems", unresolved, LIST_BYTES) }
          : {}),
        ...staleGeneratedSourcesField(staleGenerated),
        ...reportedList("items", applied, ITEMS_BYTES),
        ...(authorless.length > 0
          ? {
            authorless: {
              total: authorless.length,
              ...reportedList("items", authorless.map(({ file, path }) => ({ file, path })), LIST_BYTES),
            },
          }
          : {}),
      },
      ...warnings,
      ...keptSchedules,
      ...canceled,
      // `pages push` writes drafts. Nothing reaches an audience until `approve`
      // stages them and `deploy` publishes the site.
      // Nothing to approve when every page was unchanged and nothing was sent.
      ...(nextStep === undefined ? {} : { nextStep }),
      ...(describedImages === undefined ? {} : { describedImages }),
    }), precheck, onProgress);
    return appendSurfaceWarnings(appendReusablePlacementReport(result, reusablePlacements.report, onProgress), surfaceWarnings);
  });
}
