import { parseStructuredData } from "../structured-data.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  getNavigation,
  getPage,
  getSettingsGroup,
  getSitePresentation,
  getSiteRedirectMap,
  listSiteAuthors,
  isGonePage,
  listSitePages,
  PAGE_STATUS_DRAFT,
  PAGE_STATUS_UNKNOWN,
  requireAuthoredTagSnapshot,
  withRefusalGuidance,
} from "../api.js";
import {
  LIMITS,
  REFUSAL_CAPABILITY_MISSING,
  REFUSAL_UNCLASSIFIED,
  SURFACE_DOCS_PRESENTATION,
  VERB_PULL,
} from "../constants.js";
import { libraryForWorkspace, tagDestinationCatalogSlugs } from "../appearance-contract.js";
import { ARTICLE_END_FILE, articleEndImageIds, readArticleEndPresentation } from "../article-end-settings.js";
import { validateAuthoredTagNames } from "../_shared/authored-tag-names.js";
import {
  AUTHORS_FILE_NAME,
  normalizeAuthorHandle,
  parseAuthorReference,
  projectAuthorsForWorkspace,
} from "../authors-contract.js";
import { isCanonicalUuid, sanitizeDiagnostic, SiteAuthoringError } from "../errors.js";
import { appearanceManifestEntry, footerManifestEntry, presentationManifestEntry } from "../footer-workspace.js";
import { describeJsonDifferences, reportableDifferencePaths } from "../json-path-diff.js";
import { projectRedirectMapForWorkspace, REDIRECTS_FILE_NAME } from "../redirects-contract.js";
import { navigationManifestEntry } from "../navigation-workspace.js";
import { redirectsManifestEntry } from "../redirects-workspace.js";
import { projectNavigationForWorkspace } from "./nav-push.js";
import { parseFrontMatter, readWorkspacePageSource } from "./pages-push.js";
import { pulledPublishAt, sitePublishAt } from "../publish-at.js";
import { boundedByBytes, boundedList, openSession, successResult } from "../session.js";
import {
  projectSettingsGroup,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../settings-catalog.js";
import { ApiError } from "../transport.js";
import {
  projectReusableBlocks,
  readReusablePresentation,
  REUSABLE_BLOCKS_FILE,
  reusableWorkspaceEvidence,
} from "../reusable-blocks.js";
import { normalizeReusablePlacements } from "../reusable-placements.js";
import { getSitePageBlockCatalog } from "../page-block-catalog.js";
import { formPresentationHash, placesFormIds, readFormIndex, withFormKeys } from "../form-references.js";
import { MARKETING_MANIFEST_KEY } from "../marketing-workspace.js";
import {
  generatedIdentity,
  legalIdentity,
  isFreeFormTemplateType,
  isLegalTemplateType,
  isAuthorableTemplateType,
  isGeneratedTemplateType,
  projectAuthoredTagSnapshot,
  sentDisplayAuthor,
  sentDisplayDate,
  sentStructuredDataPerson,
  supportsAuthoredTagWireType,
  TEMPLATE_LEGAL,
  withStructuredDataPerson,
  workspaceDocumentFromPage,
  siteShareImage,
} from "../typed-pages.js";
import {
  displayPagePath,
  canonicalDocumentHash,
  deleteWorkspaceFile,
  ensureWorkspaceRoot,
  inspectArtifactSiteBinding,
  inspectManifestSiteBinding,
  internalPageBaselineFile,
  internalPageObservedRevisionFile,
  MANIFEST_FILE_NAME,
  MANIFEST_VERSION,
  MEDIA_MANIFEST_FILE_NAME,
  NAVIGATION_FILE_NAME,
  normalizePageBodyRevision,
  normalizePagePath,
  PAGE_SOURCE_EXTENSIONS,
  pageContentKey,
  pageEntryMetadata,
  PAGE_SOURCE_FORMAT_MARKDOWN,
  PAGE_WORKSPACE_MODE_EDITABLE,
  PAGE_WORKSPACE_MODE_METADATA_ONLY,
  PAGES_DIRECTORY,
  isDiscoverablePageSource,
  pageSourceFormat,
  pageSourceRegistry,
  readObservedPageRecord,
  readWorkspaceFile,
  readWorkspaceJson,
  SETTINGS_DIRECTORY,
  walkWorkspaceFiles,
  WORKSPACE_LIMITS,
  workspaceContentHash,
  workspaceFileExists,
  workspaceFileNameForPage,
  workspacePageSourceBodyHash,
  readManifest,
  readMediaManifest,
  writeManifest,
  serializeManifest,
  writeWorkspaceFile,
  writeWorkspaceJson,
} from "../workspace.js";

/**
 * `pull` — snapshot pages, navigation, and settings into the local workspace.
 *
 * The snapshot is what makes the push verbs safe. Without it, `pages push`
 * cannot tell a new page from an edit of an existing one, and `nav push` cannot
 * report what a whole-tree replace is about to remove. So `pull` writes a
 * manifest recording the `pageId`, `resourceId`, path, and status of every page
 * it saw, alongside the FREE_FORM bodies as `.pm.json` and the readable
 * settings groups as JSON.
 *
 * Everything is written beneath `config.workspaceDir`, which `loadSiteConfig`
 * has already proved resolves inside the configuration directory, and every
 * individual write is re-checked for containment. Server-supplied page paths
 * decide file *names* but never file *locations*: a path that is not plainly
 * safe — or that two pages would map to the same name — falls back to the page
 * id, and the manifest, not the file name, remains the authority on which page
 * a file is.
 *
 * **One source per page.** A page whose manifest entry already names a source
 * file that is still on disk keeps it. Pull refreshes remote state around that
 * file; it never mints a second editable one beside it. Writing
 * `pages/about.pm.json` next to an authored `pages/about.md` is what made the
 * safest agent loop — pull, edit, push one path — self-conflicting: the next
 * push saw two sources for one path and refused, every single pull.
 *
 * Markdown is deliberately one-way, so for a Markdown-tracked page the remote
 * body has nowhere in `pages/` to go. It is kept as internal state instead
 * (see `internalPageBaselineFile`), together with the hashes that let the next
 * pull tell an unchanged remote from one that moved underneath the author. A
 * remote body that changed cannot be expressed as Markdown at all, so pull
 * reports it as a conflict rather than pretending the workspace is current —
 * and reports it *before* writing anything under `pages/`, so a refused pull
 * leaves the workspace exactly as it found it.
 */

const MAXIMUM_REPORTED = 200;
// Paths and file names run long, so the retired list is bounded by bytes as well as count (TR01433).
const RETIRED_SOURCES_BYTES = 4 * 1024;
// A settings group the credential's envelope does not reach is a narrower
// snapshot, not a failed pull. The server names that shortfall as a
// capability denial (TR00691), and an older server answers a bare 403; both
// mean the same thing here. Any other classified refusal — a rejected
// credential, the rollout switch, a plan ceiling — always propagates.
const UNAVAILABLE_SETTINGS_STATUSES = new Set([403, 404]);
const APPEARANCE_SETTINGS_TYPES = Object.freeze([
  SETTINGS_TYPE_TAPROOT_STYLES,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
]);

/** The well-formed `retiredGeneratedSources` records of a previous manifest. */
function retiredSourceRecords(value) {
  return (Array.isArray(value) ? value : []).filter((record) =>
    record !== null && typeof record === "object" && typeof record.pageId === "string"
    && typeof record.file === "string" && typeof record.path === "string"
    && pageSourceFormat(record.file) !== undefined && isDiscoverablePageSource(record.file)
  ).map(({ pageId, file, path }) => ({ pageId, file, path }));
}

/**
 * Whether a .pm.json page's settings in the manifest (title, path, description,
 * and a free-form page's display author and Person setting) moved since the
 * last pull or push agreed on them (`pages meta set`, TR01194, TR01465). The
 * recorded content key covers exactly those and the source bytes.
 */
function metadataEditedLocally(source, templateType) {
  const { contentKey, sourceHash, sourceBodyHash } = source.baseline ?? {};
  return source.sourceFormat !== PAGE_SOURCE_FORMAT_MARKDOWN
    && !isGeneratedTemplateType(templateType)
    && contentKey !== undefined
    && sourceHash !== undefined
    && pageContentKey(sourceHash, source.metadata) !== contentKey
    && (sourceBodyHash === undefined || pageContentKey(sourceBodyHash, source.metadata) !== contentKey);
}

/**
 * A baseline recording the author the site holds now (TR01196). The reference
 * compared against before an author is sent, so it has to move with every pull,
 * kept edits included.
 */
function withHeldAuthor(baseline, author) {
  if (baseline === undefined) return author === "" ? undefined : { author };
  const { author: _previous, ...rest } = baseline;
  return author === "" ? rest : { ...rest, author };
}

/**
 * Says so when a kept `pages meta set --author` names someone other than the
 * author the site now holds. The edit stays (a pull never discards the
 * operator's work), but a push of it would be refused as pages.author_conflict,
 * so the way out is named here instead of at the push (TR01196).
 */
function reportPendingAuthorDisagreement(source, summary, onProgress) {
  const pending = parseAuthorReference(source.metadata?.author)?.value ?? "";
  const held = parseAuthorReference(summary.authorRef)?.value ?? "";
  if (pending === "" || held === "" || pending === held) return;
  const shown = summary.path === "" ? "/" : summary.path;
  onProgress(
    `Kept the local author '${pending}' of '${source.file}', but the site credits '${held}', and an author is never `
      + `replaced from the CLI. Run 'taproot-site pages meta set ${shown} --author ${held}' to match the site; `
      + "to credit someone else, change it in the app.",
  );
}

/**
 * The refusal for a remote body this workspace cannot represent.
 *
 * It names both revisions and both ways out, because the alternative — pulling
 * anyway — is a workspace that quietly claims to be current and a next push
 * that reverts whatever the site gained. Every conflicted page is listed in
 * `alternatives` so an agent does not have to re-run the pull once per page.
 */
function pullConflict(conflicts) {
  const first = conflicts[0];
  const selector = first.pagePath || "/";
  const remaining = conflicts.length - 1;
  const local = first.metadataOnly
    ? " and this workspace's local page settings for it (title, path, description, display author or Person "
      + "setting; pages meta set)"
    : first.localChanged
    ? " and in this workspace"
    : "";
  return new SiteAuthoringError(
    "pages.pull_conflict",
    `Page '${selector}' changed on the site${local} since the last `
      + `pull, and '${first.file}' cannot be rewritten from the site's document. Nothing under '${PAGES_DIRECTORY}/' `
      + `was changed, and the site's version is preserved at '${first.baselineFile}'. Either run `
      + `'taproot-site pages push ${selector}' to make the site match '${first.file}', or delete '${first.file}' `
      + `and pull again to adopt the site's version as this page's source`
      + (first.metadataOnly ? ", which also drops those local page settings." : ".")
      + (pageSourceFormat(first.file) === PAGE_SOURCE_FORMAT_MARKDOWN ? " For site-only settings such as attrs.surfaceStyle, pull into a clean workspace and reapply your edits to the .pm.json copy." : "")
      + (remaining > 0 ? ` ${remaining} other tracked page(s) are in the same state.` : "")
      // Last, so the diagnostic bounds itself: the message is cut at
      // LIMITS.diagnosticScalars, and twenty long paths must never cut off the
      // recovery the refusal exists to state.
      + ` ${describeDifferenceSummary(first.differences, first.changedPersonValues)}${describeOtherPages(conflicts.slice(1))}`,
    { field: first.file, alternatives: conflicts.map((entry) => entry.file) },
    // Deliberately not `?? []`: an empty list is the claim "compared, and the
    // body is identical", which is what an agent reads as "look at the title,
    // path, or description instead". A comparison that could not be made at all
    // must leave the field absent rather than make that claim.
  ).withDifferences(reportableDifferencePaths(first.differences));
}

/** The values of the other pages that a push would replace and that no preserved copy shows, also with `--quiet`. */
function describeOtherPages(conflicts) {
  return conflicts.filter((entry) => entry.changedPersonValues.length > 0)
    .map((entry) => ` For '${entry.file}', the site now has ${entry.changedPersonValues.join(" and ")}.`).join("");
}

/**
 * One sentence naming what actually moved, for the conflict that reports it.
 *
 * "This page changed on the site" is true and useless: on the SHY production
 * home page the whole change was an image's `src` and `urls`, re-projected on
 * every read, and nothing in the refusal said so. The paths do not decide
 * anything — the revision already did — but they are what tells an operator
 * whether the site gained real content or merely a new signed URL.
 */
function describeDifferenceSummary(differences, changedPersonValues = []) {
  // A free-form page's display author and Person setting are not in its document, so they are named here (TR01465).
  const named = changedPersonValues.length === 0 ? "" : `The site now has ${changedPersonValues.join(" and ")}. `;
  if (differences === undefined) {
    return `${named}This workspace kept no copy of the site's previous version, so there is nothing to compare it against.`;
  }
  if (differences.paths.length === 0) {
    if (differences.truncated) {
      return `${named}The two documents were too large to compare completely; no difference was found in the part compared.`;
    }
    return named === ""
      ? "The site's document is identical to the copy this workspace last reconciled with, so the change is in the "
        + "page's settings, such as its title, path or description, rather than its body."
      : `${named}The site's document is identical to the copy this workspace last reconciled with.`;
  }
  return `${named}Differs at: ${differences.paths.join(", ")}${differences.truncated ? ", and more" : ""}.`;
}

/**
 * Whether a workspace file still holds exactly the site's document, or
 * `undefined` when parsing failed and no comparison could be completed.
 *
 * Compared the way `remoteHash` is computed — canonically — and deliberately
 * not byte for byte. `FreeFormData.body` is a `google.protobuf.Struct`, so two
 * reads of an unchanged page may serialize their members in different orders;
 * a byte comparison would read that as an authored edit, and the *next* remote
 * change would then raise a conflict naming a local edit that never happened,
 * whose offered remedy is to push the untouched file over the real one.
 *
 * A file that cannot be parsed is certainly not what pull wrote, so it counts
 * as authored and is kept rather than refreshed over.
 */
function holdsRemoteDocument(sourceBytes, remoteHash, sourceBodyHash) {
  try {
    return (sourceBodyHash ?? canonicalDocumentHash(JSON.parse(sourceBytes.toString("utf8")))) === remoteHash;
  } catch {
    return undefined;
  }
}

/** A page document, or `undefined` when the bytes are not one. */
function parsePageDocument(bytes) {
  try {
    const parsed = JSON.parse(bytes.toString("utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function sourceWithTags(document, tags) {
  return tags === undefined ? document : { ...document, tags };
}

function sourceWithoutTags(document) {
  const { tags: _tags, ...body } = document;
  return body;
}

function serializePage(document) {
  return Buffer.from(`${JSON.stringify(document, undefined, 2)}\n`, "utf8");
}

function savedTagBaseline(baseline) {
  return baseline?.authoredTagRevision === undefined ? {} : {
    authoredTagRevision: baseline.authoredTagRevision,
    authoredTagSlugs: baseline.authoredTagSlugs,
  };
}

function projectedPageTags(page, summary, onProgress) {
  const snapshot = requireAuthoredTagSnapshot(page);
  const projection = projectAuthoredTagSnapshot(snapshot);
  if ("reason" in projection) {
    onProgress(sanitizeDiagnostic(
      `Page '${displayPagePath(summary.path)}' has authored tags this workspace cannot represent. ${projection.reason} `
        + "Omit tags from the source for a body-only push that preserves the site's tag assignments.",
    ));
    return projection;
  }
  return { ...projection, revision: snapshot.revision };
}

function markdownSourceArticleEnd(sourceBytes, file) {
  const { fields, candidates, fault } = parseFrontMatter(sourceBytes.toString("utf8"), file);
  if (fault?.code === "pages.article_end_invalid" || candidates.has("articleEnd")) return undefined;
  const stated = fields.get("articleEnd");
  return stated === undefined || stated === "true" ? true : stated === "false" ? false : undefined;
}

/**
 * Whether a refusal must name the site's share image. Markdown can name its own by a path, which cannot be compared with
 * the site's id here, so it is named when either side has one. A source that cannot be read must not stop the pull.
 */
function mayDifferInShareImage(page, templateType, source, sourceBytes) {
  const { shareImageId } = siteShareImage(page);
  if (personValuesInManifest(templateType, source)) return shareImageId !== source.metadata?.shareImageId;
  if (shareImageId !== undefined) return true;
  try {
    return (parseFrontMatter(sourceBytes.toString("utf8"), source.file).fields.get("shareImage") ?? "") !== "";
  } catch {
    return false;
  }
}

/** The site's share image as a refusal names it, when it may differ from the one in the workspace. */
function shareImageValue(page, templateType, source, sourceBytes) {
  return mayDifferInShareImage(page, templateType, source, sourceBytes) ? [`shareImageId ${siteShareImage(page).shareImageId ?? "none"}`] : [];
}

/** The site's share image, "" for none. Only a free-form page has one that its document does not show. */
function observedShareImageId(page, freeFormPage) {
  return freeFormPage ? siteShareImage(page).shareImageId ?? "" : undefined;
}

function shareImageRecord({ observedShareImageId: shareImageId }) {
  return shareImageId === undefined ? {} : { shareImageId };
}

function markdownSourceTags(sourceBytes, file) {
  const { fields, candidates, fault } = parseFrontMatter(sourceBytes.toString("utf8"), file);
  if (fault?.field === "tags") throw fault;
  if (candidates.has("tags")) {
    throw new SiteAuthoringError("pages.front_matter_duplicate", `'${file}' declares tags twice.`, { field: "tags" });
  }
  if (!fields.has("tags")) return undefined;
  try {
    return JSON.parse(fields.get("tags"));
  } catch {
    throw new SiteAuthoringError("pages.tags_invalid", `Use a one-line JSON array of tag names in '${file}'.`, {
      field: "tags",
    });
  }
}

function sameTagSlugs(left, right) {
  return Array.isArray(right) && left.length === right.length && left.every((slug, index) => slug === right[index]);
}

function tagPullConflict(source, projection) {
  const live = boundedList(projection.names, 4);
  const names = live.items.map((name) => JSON.stringify([...name].slice(0, 40).join("")));
  const suffix = live.truncated ? " and more" : "";
  const shown = names.length === 0 ? "no authored tags" : `${names.join(", ")}${suffix}`;
  return new SiteAuthoringError(
    "pages.tag_pull_conflict",
    `Authored tags changed for '${source.file}'. Back up your changes, align its tags with the site's list, then `
      + `run 'taproot-site pull' again at the same path before reapplying changes. The site has ${shown}.`,
    { field: source.file, alternatives: live.items },
  );
}

/** The local source and the saved tag baseline after a retained page reconciles. */
function reconcileTrackedTags({ source, projection, sourceBytes, localDocument, markdown, localChanged, conflicted }) {
  const tags = localDocument?.tags;
  const saved = savedTagBaseline(source.baseline);
  if (projection === undefined || conflicted) return { tags, baseline: saved };
  if ("reason" in projection) return { tags, baseline: {} };
  if (!markdown && localDocument === undefined) return { tags, baseline: saved };

  const localTags = markdown ? markdownSourceTags(sourceBytes, source.file) : tags;
  const baseline = (slugs) => ({ authoredTagRevision: projection.revision, authoredTagSlugs: slugs });
  if (localTags === undefined) return { tags, baseline: baseline(null) };

  const local = validateAuthoredTagNames(localTags);
  if ("reason" in local) {
    throw new SiteAuthoringError("pages.tags_invalid", `'${source.file}', ${local.field}. ${local.reason}`, {
      field: local.field,
    });
  }
  if (projection.revision === saved.authoredTagRevision) return { tags, baseline: saved };
  if (sameTagSlugs(local.slugs, projection.slugs)) return { tags, baseline: baseline(local.slugs) };
  if (sameTagSlugs(local.slugs, saved.authoredTagSlugs)) {
    return markdown || localChanged
      ? { tags, baseline: saved }
      : { tags: projection.names, baseline: baseline(projection.slugs) };
  }
  throw tagPullConflict(source, projection);
}

/**
 * The document this workspace last reconciled with, if it still holds one.
 *
 * Two places can hold it. Internal state holds it for a page whose own source
 * could not be rewritten from the site's document — every Markdown-tracked
 * page, and any ProseMirror source carrying unpushed edits. For a ProseMirror
 * source pull last refreshed, the source file *is* what pull wrote, so it is
 * the previous version; but only while it has not been edited since, because
 * an edited file is a mixture of local and remote work and diffing it would
 * attribute the author's own changes to the site.
 *
 * Every failure is "nothing to compare against", the way
 * `readObservedPageRevision` treats damaged internal state. This read exists to
 * make a message more legible and decides nothing; pull writes the preserved
 * body pretty-printed and under no per-file cap of its own, so a body large
 * enough to trip `documentBytes` on the way back in is reachable — and a throw
 * there would replace the `pages.pull_conflict` the caller is raising (skipping
 * the observed-revision write that keeps the recovery push reachable), or fail
 * an ordinary non-conflicting refresh outright. The conflict is still raised,
 * and reports that this workspace kept no copy of the previous version.
 */
async function readPreviousRemoteDocument({ workspaceDir, baselineFile, sourceBytes, markdown, localChanged }) {
  try {
    if (await workspaceFileExists(workspaceDir, baselineFile)) {
      const bytes = await readWorkspaceFile(workspaceDir, baselineFile, WORKSPACE_LIMITS.documentBytes);
      const preserved = parsePageDocument(bytes);
      if (preserved !== undefined) return preserved;
    }
  } catch {
    return undefined;
  }
  if (markdown || localChanged) return undefined;
  return parsePageDocument(sourceBytes);
}

/** The JSON paths at which the site's document moved, when that is knowable. */
async function describeRemoteMovement({ workspaceDir, baselineFile, sourceBytes, markdown, localChanged, body, taggedTemplate }) {
  const previous = await readPreviousRemoteDocument({
    workspaceDir,
    baselineFile,
    sourceBytes,
    markdown,
    localChanged,
  });
  return previous === undefined
    ? undefined
    : describeJsonDifferences(taggedTemplate ? sourceWithoutTags(previous) : previous, body);
}

function bodyStatusFor(summary) {
  if (summary.hasDraft) return PAGE_STATUS_DRAFT;
  if (summary.status !== PAGE_STATUS_UNKNOWN) return summary.status;
  throw new SiteAuthoringError(
    "api.page_status",
    `Taproot returned page '${summary.pageId}' without a readable status, so its body cannot be requested.`,
    { field: summary.pageId },
  );
}

/**
 * Assigns one workspace file to every free-form page, before a single byte is
 * written.
 *
 * A page that already has a tracked source keeps it, whatever format it is in.
 * That is the whole of the one-source rule as pull sees it, and it is settled
 * here rather than at write time so the names a pull is about to use are known
 * before any of them is claimed.
 *
 * For the rest, two different pages can prefer the same file name — the home
 * page (path `""`) and a page whose path is literally `index` both want
 * `pages/index.pm.json` — and a later write would silently clobber the earlier
 * one, leaving one page's body on disk under the other's name and only one of
 * the two reachable from `pages push`. So names are settled up front against a
 * claimed set, with each page's own `pages/<pageId>.pm.json` reserved as a
 * fallback nothing else may take. That guarantees a unique file per page,
 * because page ids are unique.
 *
 * The order is deliberate rather than the server's: the seeded home page claims
 * `index` first — its path is immutable, so it is the one name that can never
 * move — and everything else settles in page-id order. The same site therefore
 * produces the same file names on every pull, whatever order the listing
 * arrives in. The manifest remains the authority on which page a file is.
 */
function assignPageFiles(pages, tracked, kept = new Set()) {
  // `kept` holds files this pull must not write over: the sources of retired
  // generated pages, which may hold unpushed edits (TR01195).
  // Names compare case-insensitively: pages/ABOUT.pm.json and pages/about.pm.json are one file on macOS and Windows.
  const key = (file) => file.toLowerCase();
  const reserved = new Set([...pages.map((summary) => `${PAGES_DIRECTORY}/${summary.pageId}.pm.json`), ...kept].map(key));
  const keptKeys = new Set([...kept].map(key));
  const claimed = new Set();
  const assigned = new Map();
  for (const summary of pages) {
    const source = tracked.get(summary.pageId);
    if (source === undefined) continue;
    claimed.add(key(source.file));
    assigned.set(summary.pageId, source.file);
  }
  const homeFirst = [...pages].sort((left, right) => {
    const leftRank = normalizePagePath(left.path) === "" ? 0 : 1;
    const rightRank = normalizePagePath(right.path) === "" ? 0 : 1;
    if (leftRank !== rightRank) return leftRank - rightRank;
    if (left.pageId === right.pageId) return 0;
    return left.pageId < right.pageId ? -1 : 1;
  });
  for (const summary of homeFirst) {
    if (assigned.has(summary.pageId)) continue;
    const fallback = `${PAGES_DIRECTORY}/${summary.pageId}.pm.json`;
    const preferred = `${PAGES_DIRECTORY}/${workspaceFileNameForPage(summary.path, summary.pageId)}.pm.json`;
    const available = preferred === fallback || (!claimed.has(key(preferred)) && !reserved.has(key(preferred)));
    const file = available ? preferred : fallback;
    // The page-id fallback is unique by construction, so the only way it is
    // already taken is a tracked source that was renamed onto another page's
    // reserved name by hand. Guessing which page owns it is exactly the
    // ambiguity this task exists to remove.
    if (claimed.has(key(file)) || keptKeys.has(key(file))) {
      throw new SiteAuthoringError(
        "pages.source_conflict",
        `Page ${summary.pageId} has no free workspace file: '${file}' is already the tracked source of another `
          + "page. Rename or remove that file, then run 'taproot-site pull' again.",
        { field: file },
      );
    }
    claimed.add(key(file));
    assigned.set(summary.pageId, file);
  }
  return assigned;
}

/**
 * The manifest entries for pages whose tracked source is still on disk.
 *
 * A tracked file that is gone is not an error: removing it and authoring the
 * other format beside it is the documented way to change a page's source
 * format, and this is the half of that transition pull sees. The page falls
 * back to an ordinary pulled `.pm.json`, and `pages push` re-registers
 * whichever source actually claims the path.
 */
async function resolveTrackedSources(workspaceDir, pages, registry, onProgress) {
  const tracked = new Map();
  for (const summary of pages) {
    const entry = registry.get(summary.pageId);
    if (entry === undefined) continue;
    // One file cannot be two pages' source. Keeping either entry would hash
    // and refresh one file against two unrelated baselines and let a later
    // push send it to whichever page the manifest lookup happened to resolve;
    // ignoring both sends each page back through the collision-safe naming
    // below, which is what rewrites the ambiguity out of the manifest.
    if (entry.duplicateSource || entry.duplicateIdentity) {
      // Only the manifest is rewritten here. These files are authored content,
      // so pull will not delete them — and one still carrying front matter for
      // an affected path becomes a second source for it the moment the
      // reassigned documents land beside it. The two ambiguities are opposite
      // relationships, so they get their own wording: naming a page's extra
      // sources as "the source of more than one page" would send the author
      // looking for the wrong thing.
      onProgress(
        entry.duplicateIdentity
          ? `Page ${summary.pageId} is recorded with more than one source (${entry.sourceFiles.join(", ")}); this `
            + "pull gives it a single fresh file instead. None of those files is tracked any more: delete the ones "
            + "you do not want, or the next push refuses with pages.path_conflict."
          : `'${entry.file}' is recorded as the source of more than one page; this pull assigns each of them its own `
            + `file instead. '${entry.file}' is no longer tracked: delete it, or the next push refuses with `
            + "pages.path_conflict.",
      );
      continue;
    }
    if (!await workspaceFileExists(workspaceDir, entry.file)) {
      onProgress(`Tracked source '${entry.file}' is gone; page '${summary.path}' will be pulled as a document.`);
      continue;
    }
    if (entry.baselineDiscarded) {
      onProgress(
        `The recorded baseline for '${entry.file}' is unreadable; this pull re-establishes it from the site.`,
      );
    }
    tracked.set(summary.pageId, entry);
  }
  return tracked;
}

/**
 * Reads the previous manifest's source registry, tolerating damaged tracked
 * entries but protecting unsaved drafts whose metadata has no server identity.
 *
 * `pull` repairs damaged tracked entries instead of stranding the workspace.
 * It is also the only verb that reads a manifest it is about to replace:
 * a version-4 manifest still records the `pageId → file` mapping this needs,
 * and honoring it is what repairs an existing workspace in one pull instead of
 * by hand. Every other verb keeps refusing an old manifest outright — the site
 * binding is checked before this runs, so a foreign manifest never reaches it.
 *
 * What it does *not* honor is a comparison recorded under the superseded
 * scheme; see `withoutSupersededRemoteHashes`.
 */
async function readSourceRegistry(workspaceDir, siteId) {
  if (!await workspaceFileExists(workspaceDir, MANIFEST_FILE_NAME)) return { registry: new Map(), pending: [] };
  let parsed;
  try {
    parsed = await readWorkspaceJson(workspaceDir, MANIFEST_FILE_NAME, WORKSPACE_LIMITS.manifestBytes);
  } catch {
    return { registry: new Map(), pending: [] };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) || parsed.siteId !== siteId) {
    return { registry: new Map(), pending: [] };
  }
  const manifest = withoutRetiredReadOnlyProjections(parsed);
  // A new source's metadata lives only in its pending entry until its first save.
  const pending = [];
  for (const entry of Array.isArray(manifest.pages) ? manifest.pages : []) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry) || isCanonicalUuid(entry.pageId)) continue;
    if (!["file", "title", "path"].some((field) => Object.hasOwn(entry, field))) continue;
    pending.push(entry);
  }
  const registry = pageSourceRegistry(manifest);
  return {
    registry: parsed.manifestVersion === MANIFEST_VERSION ? registry : withoutSupersededRemoteHashes(registry),
    pending,
  };
}

/** The manifest is read back under a byte bound, so a pull that would write a larger one is refused first. */
export function requireManifestRoom(pending, live, pageBlockCatalog) {
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
  // A pulled page entry also carries a baseline hash and authored fields; 512 bytes covers them.
  const estimate = pending.reduce((total, entry) => total + bytes(entry), 0)
    + live.reduce((total, summary) => total + bytes(summary) + 512, 0)
    + (pageBlockCatalog === undefined ? 0 : Buffer.byteLength(JSON.stringify({ pageBlockCatalog }, null, 2), "utf8"));
  if (estimate > WORKSPACE_LIMITS.manifestBytes) {
    throw new SiteAuthoringError(
      "pull.manifest_too_large",
      `The pull manifest would exceed ${WORKSPACE_LIMITS.manifestBytes} bytes. `
        + "Save or remove pending entries, then run 'taproot-site pull' again. Nothing was changed.",
    );
  }
}

function pendingRefusal(entry, reason) {
  const field = sanitizeDiagnostic(entry.file, MANIFEST_FILE_NAME);
  const label = sanitizeDiagnostic(entry.path, field);
  return new SiteAuthoringError(
    "pages.source_conflict",
    `The pending page entry '${label}' has no server page id and ${reason}. Pull would discard its saved metadata. `
      + "Save the draft with 'taproot-site pages push' first (a legal page needs 'taproot-site login --legal-drafts', "
      + "then 'taproot-site --legal-drafts pages push'), or back up and move its source file and manifest "
      + "entry before running 'taproot-site pull' again. Nothing was changed.",
    { field },
  );
}

/**
 * Refuses, before any request, a pending entry pull cannot carry as it is: no file on disk, no usable path,
 * or a path or file another pending entry already uses.
 */
async function requireCarriablePendingEntries(workspaceDir, pending) {
  const seenPaths = new Set();
  const seenFiles = new Set();
  const effectivePaths = new Map();
  for (const entry of pending) {
    // Like pages push, only an entry with no pageId at all is a pending draft.
    if (entry.pageId !== undefined) {
      const field = sanitizeDiagnostic(entry.file, MANIFEST_FILE_NAME);
      throw new SiteAuthoringError(
        "pages.source_conflict",
        `The page entry '${sanitizeDiagnostic(entry.path, field)}' has a pageId that is not a canonical page id. Remove the `
          + "pageId to keep the entry as a draft, or replace it with the page's real id, then run 'taproot-site pull' again. "
          + "Nothing was changed.",
        { field },
      );
    }
    const file = typeof entry.file === "string" ? entry.file : undefined;
    if (file === undefined || !await workspaceFileExists(workspaceDir, file)) {
      throw pendingRefusal(entry, "has no source file on disk");
    }
    if (pageSourceFormat(file) === undefined || !isDiscoverablePageSource(file)) {
      throw pendingRefusal(entry, "names a file that is not a page source");
    }
    const paths = await pendingEffectivePaths(workspaceDir, entry);
    if (paths.length === 0) throw pendingRefusal(entry, "has no usable path");
    if (paths.some((path) => seenPaths.has(path)) || seenFiles.has(file.toLowerCase())) {
      throw pendingRefusal(entry, "shares its path or source file with another pending entry");
    }
    for (const path of paths) seenPaths.add(path);
    seenFiles.add(file.toLowerCase());
    effectivePaths.set(entry, paths);
  }
  return effectivePaths;
}

/** The page paths a pending source claims: a Markdown source's front matter wins over its entry, as in pages push. */
async function pendingEffectivePaths(workspaceDir, entry) {
  if (pageSourceFormat(entry.file) !== PAGE_SOURCE_FORMAT_MARKDOWN) {
    const path = normalizePagePath(entry.path);
    return path === undefined ? [] : [path];
  }
  try {
    const source = await readWorkspacePageSource({ workspaceDir, file: entry.file, manifestEntry: entry });
    return source.pagePath === undefined ? source.pathClaims : [source.pagePath];
  } catch {
    return [];
  }
}

/**
 * The pending entries this pull carries into the new manifest, unchanged, with their files.
 *
 * Once the page list is read, an entry is carried only when nothing can claim its path or file: no live page
 * holds its path, no tracked source is the same file, and the listing was complete. Anything else refuses
 * before a byte is written, so the saved metadata is never discarded.
 */
function requireNoPendingCollisions(pending, { live, tracked, truncated, retiredFiles, effectivePaths }) {
  if (pending.length === 0) return;
  if (truncated) throw pendingRefusal(pending[0], "cannot be checked against a page list this pull could not read in full");
  const livePaths = new Set(live.map((summary) => normalizePagePath(summary.path) ?? summary.path));
  const takenFiles = new Set([...[...tracked.values()].map((source) => source.file), ...retiredFiles].map((file) => file.toLowerCase()));
  for (const entry of pending) {
    if (effectivePaths.get(entry).some((path) => livePaths.has(path))) throw pendingRefusal(entry, "has a path a page on the site holds");
    if (takenFiles.has(entry.file.toLowerCase())) throw pendingRefusal(entry, "shares its source file with another page");
  }
}

const PENDING_SAVE_REMINDER = "Save kept pending pages with 'taproot-site pages push'.";
const PENDING_LEGAL_REMINDER = "A legal page needs 'taproot-site login --legal-drafts', then 'taproot-site --legal-drafts pages push'.";

/** What a pull tells the author about the pending entries it kept. */
async function describeKeptPending(workspaceDir, entries, effectivePaths) {
  const items = [];
  let legal = false;
  // One source at a time: each read can be as large as a document.
  for (const entry of entries) {
    try {
      legal ||= (await readWorkspaceJson(workspaceDir, entry.file, WORKSPACE_LIMITS.documentBytes))?.template === TEMPLATE_LEGAL;
    } catch {
      // A Markdown source or an unreadable one is not a legal document.
    }
    // The path a targeted push will find: a Markdown source's front matter wins over its entry.
    items.push({ file: entry.file, path: displayPagePath(effectivePaths.get(entry)?.[0] ?? entry.path ?? "") });
  }
  return {
    count: items.length,
    items,
    reminder: legal ? `${PENDING_SAVE_REMINDER} ${PENDING_LEGAL_REMINDER}` : PENDING_SAVE_REMINDER,
  };
}

/** Keeps the count and shrinks the item list until the block fits the bytes the rest of the result leaves. */
function fitKeptPending(block, byteBudget) {
  const shown = [];
  let used = Buffer.byteLength(JSON.stringify({ ...block, items: [], itemsTruncated: true }), "utf8");
  for (const item of block.items.slice(0, MAXIMUM_REPORTED)) {
    const size = Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
    if (used + size > byteBudget) break;
    shown.push(item);
    used += size;
  }
  return { ...block, items: shown, ...(shown.length < block.items.length ? { itemsTruncated: true } : {}) };
}

/**
 * Drops every page entry a version-6 manifest recorded as the retired
 * `workspaceMode: "read-only"` system-404 projection.
 *
 * That entry carries a file but no baseline, and push skipped it, so its bytes
 * are the site's old `rawHtml` body rather than anything the author wrote.
 * Tracking it would keep those bytes as local work: once the owner converts the
 * 404 on the site, this pull would neither refresh nor conflict on it, and the
 * next whole-workspace push would refuse with `content.raw_html_forbidden` on
 * a page the author never touched. Forgetting the entry sends the page through
 * the ordinary fresh pull instead, which overwrites the file with the site's
 * body and records a baseline.
 */
function withoutRetiredReadOnlyProjections(manifest) {
  if (!Array.isArray(manifest.pages)) return manifest;
  return {
    ...manifest,
    pages: manifest.pages.filter((entry) => entry?.workspaceMode !== "read-only"),
  };
}

/**
 * Forgets `baseline.remoteHash` on every entry of a registry read out of a
 * manifest that is not this version's.
 *
 * The hash answers "did the site's projected body change", which is the
 * question version 6 stopped asking: the projection moves on its own, and the
 * SHY home page's clean deploy is what proved it. On the first pull after the
 * upgrade there is no recorded revision yet, so the comparison would fall back
 * to that hash — and for a Markdown page, which is always kept and therefore
 * always conflicts on a remote change, a projection that had moved in the
 * meantime would refuse the pull *and* write no manifest. The documented
 * recovery, `pages push`, reads the manifest strictly and refuses a superseded
 * `manifestVersion` telling the operator to pull again, so the two verbs would
 * send each other in a circle with no way out but deleting the source.
 *
 * Dropping the hash makes the migration pull establish the revision baseline
 * instead, which is what every later pull compares. `sourceHash` is kept: it
 * answers a question that has not changed — whether the author has edited a
 * pulled ProseMirror source since — and losing it would let this same pull
 * refresh the file over unpushed work.
 *
 * This discards state; it does not migrate any. An older manifest is still
 * fully replaced by the pull that reads it.
 */
function withoutSupersededRemoteHashes(registry) {
  for (const record of registry.values()) {
    const baseline = record.baseline;
    if (baseline?.remoteHash === undefined) continue;
    const kept = {
      ...(baseline.sourceHash === undefined ? {} : { sourceHash: baseline.sourceHash }),
      ...(baseline.revision === undefined ? {} : { revision: baseline.revision }),
    };
    record.baseline = Object.keys(kept).length === 0 ? undefined : kept;
  }
  return registry;
}

/**
 * The page read is the same response that supplies the body and the
 * revision, so its title and path are the ones that revision describes. The
 * listing's are one round trip older: a rename that landed in between would
 * otherwise be recorded beside the newer revision, and the next push would
 * send the old title or path against a revision that matches — reverting the
 * rename with no conflict to report (TR00643).
 */
function titleFromRead(page, summary) {
  // Stripped the way the listing's title is (`roundTrippedText` in api.js):
  // control and bidi characters are terminal and diff safety, not fidelity.
  return typeof page.title === "string" ? sanitizeDiagnostic(page.title, "") : summary.title;
}

function pathFromRead(page, summary) {
  const normalized = typeof page.path === "string" ? normalizePagePath(page.path) : undefined;
  return normalized === undefined ? summary.path : normalized;
}

/** The date a read reports for a page whose push sends one, or `undefined` for a free-form page. */
function trackedDisplayDate(page, templateType) {
  return sentDisplayDate(templateType) ? (typeof page.displayDate === "string" ? page.displayDate : "") : undefined;
}

/** The display author a read reports for a page whose push sends one ("" for none), or `undefined` for other pages. */
function trackedDisplayAuthor(page, templateType) {
  if (!sentDisplayAuthor(templateType)) return undefined;
  return typeof page.displayAuthor === "string" ? normalizeAuthorHandle(page.displayAuthor) ?? "" : "";
}

/**
 * Whether a read says the page keeps its Person (`true`), leaves it out (`false`), or does not say (`undefined`: an
 * older Taproot that omits the field), or `undefined` for pages that carry no such setting (TR01465).
 */
function trackedStructuredDataPerson(page, templateType) {
  return sentStructuredDataPerson(templateType) && typeof page.structuredDataPerson === "boolean"
    ? page.structuredDataPerson
    : undefined;
}

/** Whether the page's publish time and person values are in its manifest entry, not in its source file. */
const personValuesInManifest = (templateType, source) =>
  isFreeFormTemplateType(templateType) && source?.sourceFormat !== PAGE_SOURCE_FORMAT_MARKDOWN;

/**
 * What a free-form .pm.json manifest entry holds for the site's display author and Person setting (TR01465): the
 * handle, and the setting only for a page that leaves its Person out. A site that does not report the setting
 * leaves the entry's own value alone. Typed pages and Markdown sources keep these in their source and baseline only.
 */
function entryPersonFromSite(page, templateType, source) {
  if (!personValuesInManifest(templateType, source)) return {};
  const displayAuthor = trackedDisplayAuthor(page, templateType);
  // An older API reports no value. Fall back to the last value seen on the site, never to a pending
  // `pages meta set` value: recording that as the site's would make the next push skip the page.
  const structuredDataPerson = trackedStructuredDataPerson(page, templateType)
    ?? source?.baseline?.structuredDataPerson
    ?? (source === undefined || metadataEditedLocally(source, templateType) ? undefined : source.metadata?.structuredDataPerson);
  return {
    ...sitePublishAt(page),
    ...siteShareImage(page),
    ...(displayAuthor === "" ? {} : { displayAuthor }),
    ...(structuredDataPerson === false ? { structuredDataPerson: false } : {}),
  };
}

/** The person values a `pages meta set` edit left in the manifest entry, which a pull keeps like the rest of the edit. */
function pendingEntryPerson(metadata) {
  return Object.fromEntries(
    ["publishAt", "displayAuthor", "structuredDataPerson", "shareImageId"].filter((key) => metadata?.[key] !== undefined).map((key) => [key, metadata[key]]),
  );
}

function notThisSite(message, field) {
  // One code for one situation: "this workspace is not provably this site's."
  // The remedy is the same for every branch below — a fresh directory — and an
  // agent branching on the code should not have to match four identities for
  // one decision. The message carries which branch it was.
  return new SiteAuthoringError("workspace.manifest_site_mismatch", message, { field });
}

/**
 * Refuses to pull into a workspace that already holds another site's work, or
 * whose ownership cannot be established at all.
 *
 * The hazard is one specific transplant. `pull` rewrites the manifest but not
 * the page sources beside it, so a workspace carrying site A's pages that
 * accepts a pull for site B ends up with a B-bound manifest that agrees with
 * itself, A's `.pm.json` files sitting untracked next to it, and a `pages push`
 * that creates A's bodies as brand-new pages on B. Every branch here is that
 * same failure reached by a different route:
 *
 * - A manifest naming another site says so outright.
 * - A manifest naming no site predates site binding and cannot be cleared.
 * - A manifest too damaged to parse cannot be cleared either. It may predate
 *   the atomic workspace writer, or have been damaged by an external tool or
 *   manual edit while the page sources survived intact.
 * - No manifest at all is the same accident one step earlier. `pull` writes
 *   page bodies first and the manifest last, so an interrupted first pull
 *   leaves a full `pages/` directory and nothing that says whose it is.
 *
 * What stays permitted is the workspace that is genuinely new, and the one
 * `media upload` legitimately created before any pull — a media manifest bound
 * to *this* site, with no page sources, is a workspace this site already owns.
 */
async function requireWorkspaceBelongsToSite(workspaceDir, siteId) {
  const binding = await inspectManifestSiteBinding(workspaceDir);
  if (binding.state === "bound") {
    if (binding.siteId === siteId) return;
    throw notThisSite(
      `This workspace was pulled from site ${binding.siteId.slice(0, 64)} and still holds its files, but this `
        + `configuration targets site ${siteId}. Pull into a workspace of its own for this site.`,
      MANIFEST_FILE_NAME,
    );
  }
  if (binding.state === "unbound") {
    throw notThisSite(
      `'${MANIFEST_FILE_NAME}' predates site binding: it records no siteId, so the site whose files this `
        + "workspace already holds cannot be established. Pull into a fresh directory instead.",
      MANIFEST_FILE_NAME,
    );
  }
  if (binding.state === "unreadable") {
    throw notThisSite(
      `'${MANIFEST_FILE_NAME}' cannot be read, so the site whose files this workspace already holds cannot be `
        + "established — an interrupted write leaves exactly this, with the page sources intact. Pull into a "
        + "fresh directory instead.",
      MANIFEST_FILE_NAME,
    );
  }

  // No manifest. Permitted only if nothing here belongs to a site already.
  const pageSources = await walkWorkspaceFiles(workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS);
  if (pageSources.length > 0) {
    throw notThisSite(
      `This workspace holds ${pageSources.length} page source(s) under '${PAGES_DIRECTORY}/' but no `
        + `'${MANIFEST_FILE_NAME}', so the site they came from cannot be established — an interrupted pull `
        + "leaves exactly this. Pull into a fresh directory instead.",
      PAGES_DIRECTORY,
    );
  }
  // These four do carry a site, so they can clear themselves.
  for (const artifact of [NAVIGATION_FILE_NAME, MEDIA_MANIFEST_FILE_NAME, REDIRECTS_FILE_NAME, AUTHORS_FILE_NAME]) {
    const artifactBinding = await inspectArtifactSiteBinding(workspaceDir, artifact);
    if (artifactBinding.state === "absent") continue;
    if (artifactBinding.state === "bound" && artifactBinding.siteId === siteId) continue;
    throw notThisSite(
      `This workspace has no '${MANIFEST_FILE_NAME}', and '${artifact}' ${
        artifactBinding.state === "bound"
          ? `belongs to site ${artifactBinding.siteId.slice(0, 64)}`
          : "does not record a readable site"
      }, so this workspace is not provably site ${siteId}'s. Pull into a fresh directory instead.`,
      artifact,
    );
  }
}

function isUnavailableSettingsRead(error) {
  return error instanceof ApiError
    && (error.refusalKind() === REFUSAL_UNCLASSIFIED || error.refusalKind() === REFUSAL_CAPABILITY_MISSING)
    && UNAVAILABLE_SETTINGS_STATUSES.has(error.httpStatus);
}

async function projectPulledArtwork(workspaceDir, siteId, settingsType, projected) {
  // The manifest below records the library's image ids as the site holds them; the file records them as files.
  return settingsType === SETTINGS_TYPE_TAPROOT_STYLES && typeof projected.artworkLibrary === "object"
    ? {
      ...projected,
      artworkLibrary: await libraryForWorkspace(
        workspaceDir, projected.artworkLibrary, await readMediaManifest(workspaceDir, siteId).catch(() => undefined),
      ),
    }
    : projected;
}

async function readPullSettings(client, siteId, onProgress, workspaceDir) {
  // Project every settings response before the first workspace write. Theme
  // decoding is a wire-contract check and can fail on malformed stored data;
  // discovering that after page bodies were written would strand an
  // unbound workspace that the next pull must refuse for safety.
  //
  // The four groups and the presentation revision `theme push` is fenced by
  // (TR00807) come from one read: the presentation snapshot carries the
  // groups' documents exactly as the revision covers them, so the baseline
  // the manifest records is the revision of the documents the workspace
  // holds. Four per-group reads followed by a revision read would pair
  // whatever the groups held with whatever the revision had become by then,
  // and a push fenced by that baseline could overwrite an edit the workspace
  // never saw. The per-group reads remain for a credential that cannot read
  // the snapshot (403): that pull records no baseline, and `theme push`
  // refuses until a pull records one.
  let presentation;
  onProgress("Reading the presentation snapshot.");
  try {
    presentation = await getSitePresentation(client, siteId);
  } catch (error) {
    if (
      error instanceof ApiError
      && (error.refusalKind() === REFUSAL_UNCLASSIFIED
        || error.refusalKind() === REFUSAL_CAPABILITY_MISSING)
      && error.httpStatus === 403
    ) {
      onProgress(
        "The presentation snapshot is not readable by this credential; the settings groups are read one at a "
          + "time and the manifest records no presentation baseline.",
      );
    } else {
      throw error;
    }
  }
  const pulledSettings = [];
  const skippedSettings = [];
  const settingsDocuments = [];
  let pulledFooter;
  const pulledAppearance = {};
  let artworkImages = {};
  for (const group of SETTINGS_GROUPS) {
    let response;
    if (presentation !== undefined) {
      response = presentation;
    } else {
      onProgress(`Reading settings group ${group.settingsType}.`);
      try {
        response = await getSettingsGroup(client, siteId, group.settingsType);
      } catch (error) {
        if (isUnavailableSettingsRead(error)) {
          onProgress(`Settings group ${group.settingsType} is not readable by this credential; skipping it.`);
          skippedSettings.push(group.settingsType);
          continue;
        }
        throw error;
      }
    }
    const file = `${SETTINGS_DIRECTORY}/${group.file}`;
    const projected = projectSettingsGroup(group, response);
    const written = await projectPulledArtwork(workspaceDir, siteId, group.settingsType, projected);
    settingsDocuments.push({
      file,
      value: {
        settingsType: group.settingsType,
        entityId: siteId,
        settings: written,
      },
    });
    if (group.settingsType === SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES) {
      pulledFooter = projected.footerSettings;
    }
    if (APPEARANCE_SETTINGS_TYPES.includes(group.settingsType)) {
      pulledAppearance[group.settingsType] = projected;
    }
    if (group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES) {
      artworkImages = libraryImageSizes(response.styleSettings);
    }
    pulledSettings.push({ settingsType: group.settingsType, file });
  }

  const reusable = readReusablePresentation(presentation);
  const reusableDocument = projectReusableBlocks(reusable.blocks, reusable.forms);
  if (reusableDocument !== undefined) settingsDocuments.push({ file: REUSABLE_BLOCKS_FILE, value: reusableDocument });
  const articleEnd = readArticleEndPresentation(presentation);
  if (articleEnd !== undefined) settingsDocuments.push({ file: ARTICLE_END_FILE, value: articleEnd.document });
  return { presentation, pulledSettings, skippedSettings, settingsDocuments, pulledFooter, pulledAppearance, artworkImages, reusable, articleEnd };
}

/** The pixel size of each library raster the site reports, keyed by image id (TR01480). */
function libraryImageSizes(styleSettings) {
  const images = styleSettings?.artworkLibraryImages;
  const sizes = {};
  for (const image of Array.isArray(images) ? images : []) {
    if (isCanonicalUuid(image?.imageId) && image.width > 0 && image.height > 0) {
      sizes[image.imageId] = { width: image.width, height: image.height };
    }
  }
  return sizes;
}

const pullSettingsResult = ({ pulledSettings, skippedSettings, settingsDocuments }) => ({
  pulled: pulledSettings.map(({ settingsType }) => settingsType),
  skipped: skippedSettings,
  files: settingsDocuments.map(({ file }) => file),
});

function pulledSettingsBaselines(
  { presentation, pulledSettings, skippedSettings, pulledFooter, pulledAppearance, artworkImages, reusable, articleEnd },
) {
  const reusableBlocks = reusableWorkspaceEvidence(reusable);
  const articleEndOwnedImages = articleEnd === undefined ? [] : articleEndImageIds(articleEnd.document);
  return {
    settings: pulledSettings,
    settingsSkipped: skippedSettings,
    ...(pulledFooter === undefined ? {} : { footer: footerManifestEntry(pulledFooter) }),
    ...(APPEARANCE_SETTINGS_TYPES.every((type) => pulledAppearance[type] !== undefined)
      ? { appearance: appearanceManifestEntry(pulledAppearance, artworkImages) } : {}),
    ...(presentation === undefined ? {} : {
      presentation: presentationManifestEntry(
        presentation.revision, presentation.sitePublishingPreferences?.tagDestinations,
        tagDestinationCatalogSlugs(presentation.tagDestinationCatalog),
        presentation.sitePublishingPreferences?.recipeMetadataDestinations,
      ),
    }),
    ...(reusableBlocks === undefined ? {} : { reusableBlocks }),
    ...(articleEnd === undefined ? {} : { articleEndTags: articleEnd.tags }),
    ...(articleEndOwnedImages.length === 0 ? {} : { articleEndOwnedImages }),
  };
}

async function pullSettingsOnly({ client, config, siteId, surface, now, onProgress }) {
  const previous = await readManifest(config.workspaceDir, siteId, { required: false });
  const snapshot = await withRefusalGuidance(onProgress, "pull", () => readPullSettings(client, siteId, onProgress, config.workspaceDir));
  const baselines = pulledSettingsBaselines(snapshot);
  const manifest = previous ?? {
    manifestVersion: MANIFEST_VERSION,
    siteId,
    pages: [],
    ...(surface === SURFACE_DOCS_PRESENTATION
      ? { authoringSurface: SURFACE_DOCS_PRESENTATION, pagesTruncated: false }
      : { settingsOnly: true, pagesTruncated: true }),
  };
  for (const key of ["footer", "appearance", "presentation", "reusableBlocks", "articleEndTags", "articleEndOwnedImages"]) delete manifest[key];
  Object.assign(manifest, baselines, { settingsPulledAt: new Date(now()).toISOString() });
  const manifestContents = serializeManifest(manifest);
  for (const { file, value } of snapshot.settingsDocuments) await writeWorkspaceJson(config.workspaceDir, file, value);
  await writeWorkspaceFile(config.workspaceDir, MANIFEST_FILE_NAME, manifestContents);
  onProgress("Refreshed the workspace presentation and kept its content inventory.");
  return successResult(VERB_PULL, siteId, { settingsOnly: true, settings: pullSettingsResult(snapshot) });
}

export async function pull(invocation) {
  const session = await openSession(invocation);
  const { client, config, siteId, surface, now, onProgress } = session;
  // A page names its forms by id on the site and by key in the workspace (TR01216). The
  // catalog covers every page. Older sites only need a forms read if a page places one.
  let pageBlockCatalog;
  let formKeys;
  const workspaceBodyFromPage = async (page, listedTemplateType) => {
    let body = normalizeReusablePlacements(workspaceDocumentFromPage(page, listedTemplateType));
    if (body === undefined) return undefined;
    if (placesFormIds(body)) {
      formKeys ??= readFormIndex(client, siteId, pageBlockCatalog?.forms).then((index) => index.keyById);
      body = withFormKeys(body, await formKeys);
    }
    if (page.structuredDataPatchJson === undefined || isGeneratedTemplateType(listedTemplateType)) return body;
    return { ...body, structuredData: parseStructuredData(page.structuredDataPatchJson, "page") };
  };
  await ensureWorkspaceRoot(config);

  await requireWorkspaceBelongsToSite(config.workspaceDir, siteId);
  if (invocation.settingsOnly) return await pullSettingsOnly(session);

  const { registry, pending: pendingEntries } = await readSourceRegistry(config.workspaceDir, siteId);
  const pendingPaths = await requireCarriablePendingEntries(config.workspaceDir, pendingEntries);

  // A managed Docs site has no pages, navigation, or redirects of its own to
  // snapshot (TR00790): the Docs shell takes those from the artifact, and the
  // reads would be refused. What it has is the four settings documents, which
  // are the whole of what this workspace holds for it.
  const presentationOnly = surface === SURFACE_DOCS_PRESENTATION;

  let stageDirectory;
  return await withRefusalGuidance(onProgress, "pull", async () => {
    let pages = [];
    let truncated = false;
    if (presentationOnly) {
      onProgress(
        "This is a managed Docs site: pulling its settings only; pages, navigation, and redirects are not "
          + "authored here.",
      );
    } else {
      onProgress("Listing the site's pages.");
      ({ pages, truncated } = await listSitePages(client, siteId, { onProgress }));
      const catalog = await getSitePageBlockCatalog(client, siteId);
      if (catalog.forms !== undefined || catalog.definitions !== undefined) pageBlockCatalog = catalog;
    }
    const live = pages.filter((summary) => !isGonePage(summary));
    const authorable = live.filter((summary) => isAuthorableTemplateType(summary.templateType));

    const readFreshProjection = async (summary, file) => {
      onProgress(`Reading page '${summary.path}'.`);
      const page = await getPage(client, summary.pageId, bodyStatusFor(summary));
      const tagProjection = supportsAuthoredTagWireType(summary.templateType)
        ? projectedPageTags(page, summary, onProgress) : undefined;
      const body = await workspaceBodyFromPage(page, summary.templateType);
      const entry = {
        description: typeof page.shortDescription === "string" ? page.shortDescription : "",
        title: titleFromRead(page, summary),
        path: pathFromRead(page, summary),
      };
      if (body === undefined) {
        onProgress(`Page '${summary.path}' has no readable body; snapshotting metadata only.`);
        return { entry };
      }

      const confirmedTags = tagProjection === undefined || "reason" in tagProjection ? undefined : tagProjection;
      const tags = confirmedTags?.names.length > 0 ? confirmedTags.names : undefined;
      const source = serializePage(sourceWithTags(body, tags));
      const sourceHash = workspaceContentHash(source);
      const remoteHash = canonicalDocumentHash(body);
      const sourceBodyHash = supportsAuthoredTagWireType(summary.templateType) ? remoteHash : undefined;
      const revision = normalizePageBodyRevision(page.bodyRevision);
      const formHash = revision === undefined ? undefined : formPresentationHash(body);
      const displayDate = trackedDisplayDate(page, summary.templateType);
      const displayAuthor = trackedDisplayAuthor(page, summary.templateType);
      const structuredDataPerson = trackedStructuredDataPerson(page, summary.templateType);
      const entryPerson = entryPersonFromSite(page, summary.templateType, undefined);
      return {
        source,
        entry: {
          ...entry,
          ...entryPerson,
          file,
          workspaceMode: PAGE_WORKSPACE_MODE_EDITABLE,
          sourceFormat: pageSourceFormat(file),
          ...(isGeneratedTemplateType(summary.templateType) ? { generated: generatedIdentity(body.data) } : {}),
          ...(isLegalTemplateType(summary.templateType) ? { legal: legalIdentity(body.data) } : {}),
          baseline: {
            remoteHash,
            sourceHash,
            contentKey: pageContentKey(
              tags === undefined ? sourceHash : sourceBodyHash,
              pageEntryMetadata({ ...entry, author: summary.authorRef, ...entryPerson }),
            ),
            ...(sourceBodyHash === undefined ? {} : { sourceBodyHash }),
            ...(revision === undefined ? {} : { revision }),
            ...(formHash === undefined ? {} : { formPresentationHash: formHash }),
            ...(displayDate === undefined ? {} : { displayDate }),
            ...sitePublishAt(page),
            ...(displayAuthor === undefined ? {} : { displayAuthor }),
            ...(structuredDataPerson === undefined ? {} : { structuredDataPerson }),
            ...(page.articleEnd === undefined ? {} : { articleEnd: page.articleEnd }),
            ...(summary.authorRef === "" ? {} : { author: summary.authorRef }),
            ...(confirmedTags === undefined ? {} : {
              authoredTagRevision: confirmedTags.revision,
              authoredTagSlugs: tags === undefined ? null : confirmedTags.slugs,
            }),
          },
        },
      };
    };
    // Generated-page sources recorded apart as retired. One whose page the site
    // lists again (a bounded listing left it out last time) takes its file back
    // as that page's source; with no baseline, pull compares the bytes with the
    // site's document before replacing anything, so unpushed edits are kept.
    const previousRetired = presentationOnly
      ? []
      : retiredSourceRecords(
        (await readManifest(config.workspaceDir, siteId, { required: false }).catch(() => undefined))
          ?.retiredGeneratedSources,
      );
    const registeredFiles = new Set([...registry.values()].map((source) => source.file));
    for (const record of previousRetired) {
      if (registry.has(record.pageId) || registeredFiles.has(record.file)) continue;
      if (!authorable.some((summary) => summary.pageId === record.pageId)) continue;
      registry.set(record.pageId, {
        pageId: record.pageId,
        file: record.file,
        sourceFormat: pageSourceFormat(record.file),
        baseline: undefined,
        metadata: { title: "", path: record.path, description: "" },
        baselineDiscarded: false,
        formatMismatch: false,
        duplicateSource: false,
        duplicateIdentity: false,
      });
      registeredFiles.add(record.file);
    }
    const tracked = await resolveTrackedSources(config.workspaceDir, authorable, registry, onProgress);
    // A generated page the site retired (its folder or its kind is
    // gone) leaves its pulled file behind: authored content, so pull will not
    // delete it, and settles it before naming any page's file so that a page
    // created since at the same path never writes over it. It is recorded
    // apart from the live pages, which navigation and the other checks read
    // as existing, so that a push still knows the file and skips it rather
    // than refusing it as an unknown raw document.
    //
    // A bounded listing cannot tell a retired page from one it left out, so
    // there the files are kept and recorded the same way, without claiming
    // the page is gone; the next full listing settles which they are.
    const retiredGeneratedSources = [];
    if (!presentationOnly) {
      const livePageIds = new Set(live.map((summary) => summary.pageId));
      const trackedFiles = new Set([...tracked.values()].map((source) => source.file));
      const candidates = [
        ...[...registry].filter(([, source]) => source.generated !== undefined)
          .map(([pageId, source]) => ({ pageId, file: source.file, path: source.metadata.path })),
        ...previousRetired,
      ];
      const seen = new Set();
      for (const { pageId, file, path } of candidates) {
        if (livePageIds.has(pageId) || trackedFiles.has(file) || seen.has(file)) continue;
        if (pageSourceFormat(file) === undefined || !isDiscoverablePageSource(file)) continue;
        if (!await workspaceFileExists(config.workspaceDir, file)) continue;
        seen.add(file);
        retiredGeneratedSources.push({ pageId, file, path });
        onProgress(
          truncated
            ? `'${file}' is the source of a generated page this bounded listing did not include; it is kept as it is.`
            : `'${file}' was the source of a generated page that the site no longer has. `
              + "Delete the file; a push sends nothing for it.",
        );
      }
    }
    const retiredFiles = retiredGeneratedSources.map((source) => source.file);
    requireNoPendingCollisions(pendingEntries, { live, tracked, truncated, retiredFiles, effectivePaths: pendingPaths });
    requireManifestRoom(pendingEntries, live, pageBlockCatalog);
    const keptPendingEntries = pendingEntries;
    const pageFiles = assignPageFiles(
      authorable,
      tracked,
      new Set([...retiredFiles, ...keptPendingEntries.map((entry) => entry.file)]),
    );

    // A fresh destination has no ownership baseline. Protect legal drafts even
    // when the remote page has another template, and refuse unreadable sources.
    for (const summary of authorable) {
      if (tracked.has(summary.pageId)) continue;
      const file = pageFiles.get(summary.pageId);
      let protectedSource;
      try {
        if (!await workspaceFileExists(config.workspaceDir, file)) continue;
        protectedSource = isLegalTemplateType(summary.templateType);
        if (!protectedSource) {
          const document = await readWorkspaceJson(config.workspaceDir, file, WORKSPACE_LIMITS.documentBytes);
          protectedSource = document?.template === TEMPLATE_LEGAL;
        }
      } catch {
        protectedSource = true;
      }
      if (protectedSource) {
        throw new SiteAuthoringError(
          "pages.source_conflict",
          `Page ${summary.pageId} would use '${file}', but this workspace does not track that file as its source. `
            + "The file was kept. Back up and move its source file and any manifest entry, or reconcile it before "
            + "running 'taproot-site pull' again.",
          { field: file },
        );
      }
    }

    // The redirect map, with the revision a later push is fenced by (TR00702).
    // Read here, before the first workspace write, for the same reason the
    // settings groups below are: a failure must strand nothing.
    let redirectMap;
    if (!presentationOnly) {
      onProgress("Reading the redirect map.");
      redirectMap = await getSiteRedirectMap(client, siteId);
    }

    // Who a page can be credited to (TR01196). A Taproot that predates authors,
    // or a credential without the content capability, leaves the file unwritten
    // rather than failing a pull that does not need it.
    let authorListing;
    if (!presentationOnly) {
      onProgress("Reading the site's authors.");
      try {
        authorListing = await listSiteAuthors(client, siteId);
      } catch (error) {
        if (isUnavailableSettingsRead(error)) {
          onProgress(`The site's authors are not readable by this credential or this Taproot; ${AUTHORS_FILE_NAME} is not written.`);
        } else {
          throw error;
        }
      }
    }

    const settingsSnapshot = await readPullSettings(client, siteId, onProgress, config.workspaceDir);

    // Phase one: the pages whose source this workspace already tracks. They are
    // the only ones a remote edit can collide with, and the collision has to be
    // reported before the ordinary pulled documents below are written — a
    // refused pull must leave `pages/` exactly as it found it.
    const trackedPlans = new Map();
    const conflicts = [];
    let bufferedBytes = 0;
    let revisionsRecordedWithoutBodyComparison = 0;
    for (const summary of authorable) {
      const source = tracked.get(summary.pageId);
      if (source === undefined) continue;
      onProgress(`Reading page '${summary.path}'.`);
      const page = await getPage(client, summary.pageId, bodyStatusFor(summary));
      const taggedTemplate = supportsAuthoredTagWireType(summary.templateType);
      const tagProjection = taggedTemplate ? projectedPageTags(page, summary, onProgress) : undefined;
      let body = await workspaceBodyFromPage(page, summary.templateType);
      const description = typeof page.shortDescription === "string" ? page.shortDescription : "";
      if (body === undefined) {
        // The site's body is unreadable, but the workspace file is still this
        // page's one source. Dropping it from the registry would let the next
        // pull mint the competing document all over again.
        onProgress(`Page '${summary.path}' has no readable body; keeping '${source.file}' as its source.`);
        // A `pages meta set` edit is kept with the baseline that proves it is
        // one; without the baseline the next pull could not tell it from the
        // site's values and would overwrite it.
        const metadataKept = metadataEditedLocally(source, summary.templateType);
        const {
          authoredTagRevision: _tagRevision, authoredTagSlugs: _tagSlugs, ...bodyBaseline
        } = source.baseline ?? {};
        const tagBaseline = tagProjection !== undefined && "reason" in tagProjection
          ? {}
          : savedTagBaseline(source.baseline);
        const keptBaseline = {
          ...(metadataKept ? withHeldAuthor(bodyBaseline, summary.authorRef) : {}),
          ...tagBaseline,
        };
        if (metadataKept) reportPendingAuthorDisagreement(source, summary, onProgress);
        trackedPlans.set(summary.pageId, {
          // The page is still the generated page it was; losing the record would
          // let the next push take an edit to its identity for the owner's.
          ...(source.generated === undefined ? {} : { generated: source.generated }),
          ...(source.legal === undefined ? {} : { legal: source.legal }),
          description: metadataKept ? source.metadata.description : description,
          title: metadataKept ? source.metadata.title : titleFromRead(page, summary),
          path: metadataKept ? source.metadata.path : pathFromRead(page, summary),
          author: metadataKept ? source.metadata.author : summary.authorRef,
          person: metadataKept ? pendingEntryPerson(source.metadata) : entryPersonFromSite(page, summary.templateType, source),
          file: source.file,
          sourceFormat: source.sourceFormat,
          ...(Object.keys(keptBaseline).length === 0 ? {} : { baseline: keptBaseline }),
        });
        continue;
      }
      const baselineFile = internalPageBaselineFile(summary.pageId);
      if (baselineFile === undefined) {
        // `requireIdentifier` already narrows a page id to `[\w-]+`, so this
        // needs an id starting with `_` or `-`. Refusing beats tracking a page
        // whose remote body has nowhere to be preserved.
        throw new SiteAuthoringError(
          "workspace.page_id_unsupported",
          `Taproot reported a page id for '${source.file}' that cannot name a workspace file, so this workspace `
            + "cannot record what it last reconciled with.",
          { field: source.file },
        );
      }
      const sourceBytes = await readWorkspaceFile(config.workspaceDir, source.file, WORKSPACE_LIMITS.documentBytes);
      const sourceHash = workspaceContentHash(sourceBytes);
      // A Taproot that does not report the Person setting (an older replica) gives a body with no
      // `structuredDataPerson`, which would drop the source's own opt-out when the body is adopted. The fetched body
      // keeps it instead, so the source and the baseline do not lose a setting the site never said it changed (TR01465).
      // Only when the site was last seen with that value: a value never sent stays a local edit for push to send.
      const remoteStructuredDataPerson = trackedStructuredDataPerson(page, summary.templateType);
      const confirmedStructuredDataPerson = source.baseline?.structuredDataPerson;
      if (
        remoteStructuredDataPerson === undefined && source.sourceFormat !== PAGE_SOURCE_FORMAT_MARKDOWN
        && sentStructuredDataPerson(summary.templateType) && !isFreeFormTemplateType(summary.templateType)
        && typeof confirmedStructuredDataPerson === "boolean"
        && parsePageDocument(sourceBytes)?.structuredDataPerson === confirmedStructuredDataPerson
      ) {
        body = withStructuredDataPerson(body, confirmedStructuredDataPerson);
      }
      const serialized = serializePage(body);
      const remoteHash = canonicalDocumentHash(body);
      const revision = normalizePageBodyRevision(page.bodyRevision);
      const formHash = revision === undefined ? undefined : formPresentationHash(body);
      // The revision is the site's own statement about its stored state, so it
      // moves for a real edit to the body, title, path, or description and for
      // nothing else. The body hash cannot make that distinction: every read
      // re-projects image delivery and re-serializes component data, so a
      // signer rotation or a changed image reads as an edit — which is exactly
      // what refused the SHY home page's pull after a clean deploy. So the
      // hash is consulted only where there is no revision to compare: a
      // Taproot that predates the revision contract, where it is still strictly
      // better than assuming nothing moved.
      //
      // A site that *now* reports a revision establishes the revision baseline
      // instead of comparing a superseded hash, even when the manifest recorded
      // one. That manifest is this version's — `withoutSupersededRemoteHashes`
      // never touched it — but its hash was recorded against a Taproot that had
      // no revision to give, so it is the same superseded projected-body hash,
      // and honoring it would refuse forever every Markdown page whose image
      // projection moved across the API deploy. This costs one pull's detection
      // at the upgrade boundary, the same trade `withoutSupersededRemoteHashes`
      // accepts.
      const revisionChanged = revision !== undefined
        ? source.baseline?.revision !== undefined && source.baseline.revision !== revision
        : source.baseline?.remoteHash !== undefined && source.baseline.remoteHash !== remoteHash;
      // A typed page's display date is edited in the app and is not covered by
      // the revision, so it is compared on its own: otherwise a push would
      // silently write a stale date over the newer one (TR00893).
      const remoteDisplayDate = trackedDisplayDate(page, summary.templateType);
      const dateChanged = remoteDisplayDate !== undefined
        && source.baseline?.displayDate !== undefined
        && source.baseline.displayDate !== remoteDisplayDate;
      // The display author is page content like the date and is compared the
      // same way (TR01402). A baseline written before it counts as not having
      // seen the value, so such a workspace pulls without a conflict.
      const remoteDisplayAuthor = trackedDisplayAuthor(page, summary.templateType);
      const displayAuthorChanged = remoteDisplayAuthor !== undefined
        && source.baseline?.displayAuthor !== undefined
        && source.baseline.displayAuthor !== remoteDisplayAuthor;
      const structuredDataPersonChanged = remoteStructuredDataPerson !== undefined
        && source.baseline?.structuredDataPerson !== undefined
        && source.baseline.structuredDataPerson !== remoteStructuredDataPerson;
      // A free-form page's person values are not in its document, so a refusal names them itself.
      const freeFormPage = isFreeFormTemplateType(summary.templateType);
      const changedPersonValues = freeFormPage
        ? [
          ...(displayAuthorChanged ? [`displayAuthor ${remoteDisplayAuthor === "" ? "none" : `'${remoteDisplayAuthor}'`}`] : []),
          ...(structuredDataPersonChanged ? [`structuredDataPerson ${remoteStructuredDataPerson}`] : []),
          // The revision covers the share image, so this only says what to look for (TR01666).
          ...shareImageValue(page, summary.templateType, source, sourceBytes),
        ]
        : [];
      // What the baseline records for the Person setting: the site's, or the last one this workspace saw.
      const baselineStructuredDataPerson = remoteStructuredDataPerson
        ?? (sentStructuredDataPerson(summary.templateType) ? source.baseline?.structuredDataPerson : undefined);
      const markdown = source.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN;
      const remoteArticleEnd = page.articleEnd;
      // Markdown is one-way, so a Markdown source can never be rewritten from
      // the site's document and is always kept. A ProseMirror source can be
      // refreshed — but only over content the author has not edited since the
      // last pull, because that edit is work no push has sent yet.
      // With no recorded hash to compare against, "unchanged" is not a safe
      // default for a ProseMirror source: it schedules a refresh straight over
      // whatever the file actually holds, and three states reach here — a
      // version-4 manifest, a baseline too damaged to read, and an entry kept
      // while the site's body was unreadable — in all of which an authored
      // edit would be invisible. The bytes settle it instead, because a pulled
      // ProseMirror source is exactly what pull wrote: one that still matches
      // the site's document was not edited, and one that does not must be
      // assumed to hold work, keeping its hash unknown so every later pull
      // decides the same way rather than drifting to "unchanged".
      //
      // A Markdown source has no such relationship to the site's document —
      // the formats differ, so the bytes never match — and pull never writes
      // one at all. There is nothing to protect and nothing to compare, so an
      // unrecorded hash simply establishes itself.
      const localDocument = taggedTemplate && !markdown ? parsePageDocument(sourceBytes) : undefined;
      const sourceBodyHash = localDocument === undefined ? undefined : workspacePageSourceBodyHash(localDocument);
      const tagAwareComparison = sourceBodyHash !== undefined
        && (Object.hasOwn(localDocument, "tags") || Array.isArray(source.baseline?.authoredTagSlugs));
      const savedBodyHash = tagAwareComparison ? source.baseline?.sourceBodyHash : undefined;
      const localKnown = source.baseline?.sourceHash !== undefined || savedBodyHash !== undefined;
      const sourceMatchesRemote = !localKnown && !markdown
        ? holdsRemoteDocument(sourceBytes, remoteHash, tagAwareComparison ? sourceBodyHash : undefined)
        : undefined;
      // Before the independent body hash existed, pull recorded the same
      // projection as canonical remote JSON and pretty-printed source bytes.
      const matchesLegacyBody = tagAwareComparison && savedBodyHash === undefined
        && (sourceBodyHash === source.baseline?.remoteHash
          || workspaceContentHash(serializePage(sourceWithoutTags(localDocument))) === source.baseline?.sourceHash);
      const localChanged = savedBodyHash !== undefined
        ? savedBodyHash !== sourceBodyHash
        : localKnown
        ? source.baseline.sourceHash !== sourceHash && !matchesLegacyBody
        : !markdown && sourceMatchesRemote !== true;
      // A first revision bypasses the old remote hash. Only the unbaselined
      // ProseMirror path above can compare this source with the site's body;
      // a failed parse completes no comparison, and sourceHash merely checks
      // local edits against earlier local bytes.
      // Report the adoption only after the whole pull writes its manifest.
      if (revision !== undefined && source.baseline?.revision === undefined && sourceMatchesRemote === undefined) {
        revisionsRecordedWithoutBodyComparison += 1;
      }
      // A .pm.json page keeps its title, path and description in the manifest,
      // so an edit there (`pages meta set`) is local work just like an edited
      // body: kept over the site's values, and a conflict if the site moved
      // too (TR01194). The recorded content key is what the two last agreed on.
      //
      // A generated page is the exception: its manifest title and description are what the site
      // reports, and its own are in the document, so editing them by hand changes nothing.
      const generatedPage = isGeneratedTemplateType(summary.templateType);
      const metadataEdited = metadataEditedLocally(source, summary.templateType);
      // The manifest entry keeps a pending edit's values; otherwise it records the site's, and so does the key.
      const siteEntryPerson = entryPersonFromSite(page, summary.templateType, source);
      const entryPerson = metadataEdited ? pendingEntryPerson(source.metadata) : siteEntryPerson;
      const siteMetadata = pageEntryMetadata({
        title: titleFromRead(page, summary),
        path: pathFromRead(page, summary),
        description,
        author: summary.authorRef,
        ...siteEntryPerson,
      });
      const keepLocal = markdown || localChanged;
      const agreedPublishAt = pulledPublishAt(page, source.baseline, {
        inManifest: personValuesInManifest(summary.templateType, source), metadataEdited, sourceKept: keepLocal,
      });
      const localArticleEnd = () => markdown
        ? markdownSourceArticleEnd(sourceBytes, source.file)
        : localDocument !== undefined && (localDocument.articleEnd === undefined || typeof localDocument.articleEnd === "boolean")
        ? localDocument.articleEnd !== false
        : undefined;
      const articleEndChanged = remoteArticleEnd !== undefined && (
        source.baseline?.articleEnd === undefined
          ? keepLocal && localArticleEnd() !== remoteArticleEnd
          : source.baseline.articleEnd !== remoteArticleEnd
      );
      const remoteChanged = revisionChanged || dateChanged || displayAuthorChanged
        || structuredDataPersonChanged || articleEndChanged;
      const conflicted = (keepLocal || metadataEdited) && remoteChanged;
      const reconciled = reconcileTrackedTags({
        source, projection: tagProjection, sourceBytes, localDocument, markdown,
        localChanged: localChanged || !localKnown, conflicted,
      });
      const refresh = keepLocal || conflicted
        ? undefined
        : reconciled.tags === undefined
        ? serialized
        : serializePage(sourceWithTags(body, reconciled.tags));
      const refreshHash = refresh === undefined ? undefined : workspaceContentHash(refresh);
      const refreshBodyHash = taggedTemplate && refresh !== undefined ? remoteHash : undefined;
      bufferedBytes += (refresh ?? serialized).byteLength;
      if (bufferedBytes > WORKSPACE_LIMITS.pulledBodyBytes) {
        throw new SiteAuthoringError(
          "pages.pulled_bodies_too_large",
          `The tracked pages of this site exceed ${WORKSPACE_LIMITS.pulledBodyBytes} bytes, which is more than one `
            + "pull can hold before deciding whether any of them conflict.",
          { field: PAGES_DIRECTORY },
        );
      }
      if (metadataEdited && !remoteChanged) {
        onProgress(`Kept the local page settings of '${source.file}'; push them to send them.`);
      }
      if (metadataEdited) reportPendingAuthorDisagreement(source, summary, onProgress);
      trackedPlans.set(summary.pageId, {
        ...(generatedPage ? { generated: generatedIdentity(body.data) } : {}),
        ...(isLegalTemplateType(summary.templateType) ? { legal: legalIdentity(body.data) } : {}),
        description: metadataEdited ? source.metadata.description : description,
        title: metadataEdited ? source.metadata.title : titleFromRead(page, summary),
        path: metadataEdited ? source.metadata.path : pathFromRead(page, summary),
        // A `pages meta set --author` waiting to be sent is kept like any other
        // metadata edit; otherwise the manifest records who the site credits.
        author: metadataEdited ? source.metadata.author : summary.authorRef,
        person: entryPerson,
        file: source.file,
        sourceFormat: source.sourceFormat,
        // `sourceHash` records the source as of the last time it *agreed* with
        // the remote body recorded beside it — not merely what it looked like
        // on the most recent pull. The difference is the whole protection:
        // advancing it for an edit no push has sent would make the next pull
        // read that edit as already reconciled, find nothing diverged, and
        // refresh the file straight over it. So a kept-because-diverged source
        // carries its previous hash forward until a push records a new one or
        // a remote change turns the divergence into a conflict.
        baseline: keepLocal
          // The revision records what this workspace has reconciled with, and
          // a conflicted page reconciles with nothing: this manifest is never
          // written, because the refusal below is raised before it is. That is
          // what keeps the same conflict coming back until somebody resolves
          // it, rather than the site's new version being adopted by a pull
          // that refused to adopt it.
          ? {
            remoteHash,
            sourceHash: localChanged ? source.baseline?.sourceHash : sourceHash,
            ...(source.baseline?.sourceBodyHash === undefined ? {} : { sourceBodyHash: source.baseline.sourceBodyHash }),
            // Carried, never minted here: a kept source is only known to match
            // the site if a push or an earlier pull already said so. When this
            // pull adopts the site's title, path and description (they were not
            // edited here), the key is re-derived over them, or the next pull
            // would read the adopted values as a local edit.
            ...(source.baseline?.contentKey === undefined
              ? {}
              : {
                contentKey: markdown || metadataEdited || source.baseline.sourceHash === undefined
                  ? source.baseline.contentKey
                  : pageContentKey(
                    tagAwareComparison ? source.baseline.sourceBodyHash ?? source.baseline.sourceHash : source.baseline.sourceHash,
                    siteMetadata,
                  ),
              }),
            ...reconciled.baseline,
            ...(revision === undefined ? {} : { revision }),
            // A kept source saw the remote copy only if its previous baseline recorded it.
            ...(formHash === undefined || formHash !== source.baseline?.formPresentationHash ? {} : { formPresentationHash: formHash }),
            ...(remoteDisplayDate === undefined ? {} : { displayDate: remoteDisplayDate }),
            ...agreedPublishAt,
            ...(remoteDisplayAuthor === undefined ? {} : { displayAuthor: remoteDisplayAuthor }),
            ...(baselineStructuredDataPerson === undefined ? {} : { structuredDataPerson: baselineStructuredDataPerson }),
            ...(remoteArticleEnd === undefined ? {} : { articleEnd: remoteArticleEnd }),
            ...(summary.authorRef === "" ? {} : { author: summary.authorRef }),
          }
          : {
            remoteHash,
            sourceHash: refreshHash,
            ...(refreshBodyHash === undefined ? {} : { sourceBodyHash: refreshBodyHash }),
            contentKey: pageContentKey(reconciled.tags === undefined ? refreshHash : refreshBodyHash, siteMetadata),
            ...reconciled.baseline,
            ...(revision === undefined ? {} : { revision }),
            ...(formHash === undefined ? {} : { formPresentationHash: formHash }),
            ...(remoteDisplayDate === undefined ? {} : { displayDate: remoteDisplayDate }),
            ...agreedPublishAt,
            ...(remoteDisplayAuthor === undefined ? {} : { displayAuthor: remoteDisplayAuthor }),
            ...(baselineStructuredDataPerson === undefined ? {} : { structuredDataPerson: baselineStructuredDataPerson }),
            ...(remoteArticleEnd === undefined ? {} : { articleEnd: remoteArticleEnd }),
            ...(summary.authorRef === "" ? {} : { author: summary.authorRef }),
          },
        // A conflict preserves the site's version whatever kept the source: the
        // refusal names that copy as where the site's document now is.
        ...(keepLocal || conflicted
          ? { baselineBody: serialized, baselineFile }
          : { refresh, baselineFile }),
      });
      if (remoteChanged) {
        // A refusal for this same version already worked this out, against a
        // baseline it then overwrote with the very version being compared.
        // Recomputing now would compare that version with itself, find nothing,
        // and report "the change is in the page's title, path, or description"
        // for what was a body edit. So a record naming exactly this version is
        // authoritative about what the operator was last shown — including its
        // having been unable to tell — and a page that has moved *again* names
        // a different one and is compared afresh, against the version that
        // refusal preserved.
        //
        // "This version" is the revision where the site reports one, and the
        // canonical body hash where it does not. Against a Taproot that
        // predates the revision contract — which the published CLI meets
        // whenever it runs ahead of the deployed API — the hash is the whole of
        // what the fallback comparison above is made against, so it is equally
        // the thing a record has to name.
        const observed = await readObservedPageRecord(config.workspaceDir, summary.pageId);
        // A typed page's date moves without moving the revision, so the date
        // the record showed must match too or its differences are stale.
        const alreadyShown = observed !== undefined
          && observed.displayDate === remoteDisplayDate
          && (remoteDisplayAuthor === undefined || observed.displayAuthor === remoteDisplayAuthor
            || (observed.displayAuthor === undefined && !freeFormPage))
          && (remoteStructuredDataPerson === undefined || observed.structuredDataPerson === remoteStructuredDataPerson)
          && (remoteArticleEnd === undefined || observed.articleEnd === remoteArticleEnd)
          && (revision === undefined
            ? observed.revision === undefined && observed.remoteHash === remoteHash
            : observed.revision === revision);
        // Computed here, while both documents are in hand and before the
        // preserved baseline below is overwritten with the new one — after
        // that write the previous version is gone and nothing could say what
        // moved.
        const differences = alreadyShown
          ? observed.differences
          : await describeRemoteMovement({
            workspaceDir: config.workspaceDir,
            baselineFile,
            sourceBytes,
            markdown,
            localChanged,
            body,
            taggedTemplate,
          });
        // Sanitized as one message: the page path is server data and the paths
        // are drawn from an untrusted document, and the same strings reach
        // `error.differences` de-fanged. A progress line is the one place they
        // would otherwise reach a terminal raw.
        onProgress(
          sanitizeDiagnostic(
            `Page '${summary.path}' moved on the site. ${describeDifferenceSummary(differences, changedPersonValues)}`,
          ),
        );
        if (conflicted) {
          conflicts.push({
            pageId: summary.pageId,
            pagePath: normalizePagePath(summary.path) ?? summary.path,
            file: source.file,
            baselineFile,
            localChanged: localChanged || metadataEdited,
            // Only the manifest's title, path or description moved here, not the file.
            metadataOnly: metadataEdited && !localChanged,
            differences,
            observedRevision: revision,
            observedRemoteHash: remoteHash,
            observedDisplayDate: remoteDisplayDate,
            observedDisplayAuthor: remoteDisplayAuthor,
            observedStructuredDataPerson: remoteStructuredDataPerson,
            observedShareImageId: observedShareImageId(page, freeFormPage),
            changedPersonValues,
            observedArticleEnd: remoteArticleEnd,
            observedFormPresentationHash: revision === undefined ? undefined : formHash ?? null,
            observedRevisionFile: internalPageObservedRevisionFile(summary.pageId),
          });
        }
      } else if (keepLocal && localChanged) {
        // Two different situations, and saying "kept your edits" for both
        // would be a guess dressed as a fact: with a recorded hash the
        // divergence is measured, without one it is only that the file and the
        // site's document disagree — which an edit and a since-moved remote
        // produce alike.
        onProgress(
          localKnown
            ? `Kept the local edits in '${source.file}'; the site's copy of this page has not moved.`
            : `'${source.file}' does not match the site's document, and this workspace has no record of what it last `
              + "reconciled with, so it is kept as authored. Push it, or delete it and pull again, to settle which "
              + "one wins.",
        );
      }
    }

    // A malformed snapshot on an untracked typed page must also fail before
    // touching the workspace. Spool each validated projection as it arrives
    // so a fresh pull need only hold one of those bodies in memory at a time.
    const stagedFresh = new Map();
    for (const summary of authorable) {
      if (tracked.has(summary.pageId) || !supportsAuthoredTagWireType(summary.templateType)) continue;
      const { entry, source } = await readFreshProjection(summary, pageFiles.get(summary.pageId));
      let stageFile;
      if (source !== undefined) {
        stageDirectory ??= await mkdtemp(path.join(tmpdir(), "taproot-pull-pages-"));
        stageFile = path.join(stageDirectory, String(stagedFresh.size));
        await writeFile(stageFile, source, { mode: 0o600 });
      }
      stagedFresh.set(summary.pageId, { entry, stageFile });
    }

    // Internal state, written before the refusal below on purpose: it is what
    // makes "the site's version is preserved at ..." true. Nothing here is a
    // page source, and rewriting it is idempotent.
    for (const plan of trackedPlans.values()) {
      if (plan.baselineBody === undefined) continue;
      await writeWorkspaceFile(config.workspaceDir, plan.baselineFile, plan.baselineBody);
    }
    if (conflicts.length > 0) {
      // Recorded beside the preserved body, and only for a page this pull is
      // about to refuse. It says "the operator has been shown this version",
      // which is what keeps the refusal's own recovery — push the local source
      // to make the site match it — reachable without weakening the push
      // refusal for a page that moved while nobody was looking.
      //
      // The differences ride along because the write above has just replaced
      // the only copy they could be computed from. Without them the second
      // refusal for an unchanged version would carry no `differences` at all
      // and claim the change was not in the body.
      //
      // Written for every conflict, not only for a site that reports a
      // revision. A site that does not is compared by body hash, and skipping
      // the record there left the second refusal recomputing against the copy
      // the first one overwrote — finding no difference, and reporting a body
      // edit as a metadata change every time.
      for (const conflict of conflicts) {
        if (conflict.observedRevisionFile === undefined) continue;
        await writeWorkspaceJson(config.workspaceDir, conflict.observedRevisionFile, {
          pageId: conflict.pageId,
          ...(conflict.observedRevision === undefined
            ? { remoteHash: conflict.observedRemoteHash }
            : { revision: conflict.observedRevision }),
          ...(conflict.observedDisplayDate === undefined ? {} : { displayDate: conflict.observedDisplayDate }),
          ...(conflict.observedDisplayAuthor === undefined ? {} : { displayAuthor: conflict.observedDisplayAuthor }),
          ...(conflict.observedStructuredDataPerson === undefined
            ? {}
            : { structuredDataPerson: conflict.observedStructuredDataPerson }),
          // The refusal is cut at a length, so the record has the value for every page ("" for none).
          ...shareImageRecord(conflict),
          ...(conflict.observedArticleEnd === undefined ? {} : { articleEnd: conflict.observedArticleEnd }),
          ...(conflict.observedFormPresentationHash === undefined ? {} : { formPresentationHash: conflict.observedFormPresentationHash }),
          ...(conflict.differences === undefined ? {} : { differences: conflict.differences }),
        });
      }
      throw pullConflict(conflicts);
    }

    // Phase two: everything else, plus the tracked refreshes cleared above.
    const manifestPages = [];
    let bodies = 0;
    for (const summary of live) {
      const entry = {
        pageId: summary.pageId,
        resourceId: summary.resourceId,
        path: summary.path,
        title: summary.title,
        status: summary.status,
        templateType: summary.templateType,
        hasDraft: summary.hasDraft,
        isGenerated: summary.isGenerated,
        workspaceMode: PAGE_WORKSPACE_MODE_METADATA_ONLY,
        ...(summary.authorRef === "" ? {} : { author: summary.authorRef }),
        ...(summary.reviewAuthorMissing === undefined ? {} : { reviewAuthorMissing: summary.reviewAuthorMissing }),
        // Whether a legal page was ever published: an approved one that never was is in no release the CLI
        // deploys (TR01433). Absent in older manifests, where the checks treat it as unknown.
        ...(isLegalTemplateType(summary.templateType) ? { neverPublished: summary.datePublished === "" } : {}),
      };
      if (isAuthorableTemplateType(summary.templateType)) {
        // This pull is reconciling the page, so the manifest below carries the
        // newer and stronger claim and the "what the operator was shown" record
        // is spent. Leaving it would let a push override a remote change this
        // workspace has since caught up with.
        const observedRevisionFile = internalPageObservedRevisionFile(summary.pageId);
        if (observedRevisionFile !== undefined) {
          await deleteWorkspaceFile(config.workspaceDir, observedRevisionFile);
        }
        const plan = trackedPlans.get(summary.pageId);
        if (plan !== undefined) {
          entry.description = plan.description;
          if (plan.author === undefined || plan.author === "") delete entry.author;
          else entry.author = plan.author;
          if (plan.title !== undefined) entry.title = plan.title;
          if (plan.path !== undefined) entry.path = plan.path;
          if (plan.person !== undefined) Object.assign(entry, plan.person);
          // What a generated page is, so a push can refuse a source that changed it.
          if (plan.generated !== undefined) entry.generated = plan.generated;
          if (plan.legal !== undefined) entry.legal = plan.legal;
          if (plan.file !== undefined) {
            entry.file = plan.file;
            entry.sourceFormat = plan.sourceFormat;
            entry.workspaceMode = PAGE_WORKSPACE_MODE_EDITABLE;
            // Absent when the site had no readable body to compare against;
            // the next pull that reads one establishes it.
            if (plan.baseline !== undefined) entry.baseline = plan.baseline;
            if (plan.refresh !== undefined) {
              await writeWorkspaceFile(config.workspaceDir, entry.file, plan.refresh);
              bodies += 1;
              // The page's own source now holds the site's document, so a
              // second copy of it under internal state is stale by
              // construction.
              await deleteWorkspaceFile(config.workspaceDir, plan.baselineFile);
            }
          }
          manifestPages.push(entry);
          continue;
        }
        const staged = stagedFresh.get(summary.pageId);
        const fresh = staged === undefined
          ? await readFreshProjection(summary, pageFiles.get(summary.pageId))
          : { entry: staged.entry, source: staged.stageFile === undefined ? undefined : await readFile(staged.stageFile) };
        Object.assign(entry, fresh.entry);
        if (fresh.source !== undefined) {
          await writeWorkspaceFile(config.workspaceDir, entry.file, fresh.source);
          bodies += 1;
          const baselineFile = internalPageBaselineFile(summary.pageId);
          if (baselineFile !== undefined) await deleteWorkspaceFile(config.workspaceDir, baselineFile);
        }
      }
      manifestPages.push(entry);
    }

    let navItems;
    let navigation;
    if (!presentationOnly) {
      onProgress("Reading the navigation tree.");
      navigation = await getNavigation(client, siteId);
      navItems = navigation.navItems;
      await writeWorkspaceJson(config.workspaceDir, NAVIGATION_FILE_NAME, {
        siteId,
        navItems: projectNavigationForWorkspace(navItems),
      });
    }

    if (redirectMap !== undefined) {
      await writeWorkspaceJson(
        config.workspaceDir,
        REDIRECTS_FILE_NAME,
        projectRedirectMapForWorkspace(siteId, redirectMap),
      );
    }

    if (authorListing !== undefined) {
      await writeWorkspaceJson(
        config.workspaceDir,
        AUTHORS_FILE_NAME,
        projectAuthorsForWorkspace(siteId, authorListing),
      );
    }

    for (const document of settingsSnapshot.settingsDocuments) {
      await writeWorkspaceJson(config.workspaceDir, document.file, document.value);
    }

    // `forms pull` owns the forms baseline, and a plain pull does not read forms.
    // Carrying it forward keeps the next `forms push` fenced instead of refusing
    // it as never pulled. The marketing baseline is carried for the same reason
    // (TR01301). An unreadable old manifest has nothing to carry.
    const previousManifest = await readManifest(config.workspaceDir, siteId, { required: false }).catch(() =>
      undefined
    );
    const formsBaseline = previousManifest?.forms;
    const marketingBaseline = previousManifest?.[MARKETING_MANIFEST_KEY];
    const manifest = {
      manifestVersion: MANIFEST_VERSION,
      siteId,
      pulledAt: new Date(now()).toISOString(),
      // Recorded so an offline reader of this workspace — validate, a later
      // push — knows the absence of pages and navigation is the site's shape,
      // not a partial pull.
      ...(presentationOnly ? { authoringSurface: SURFACE_DOCS_PRESENTATION } : {}),
      pagesTruncated: truncated,
      ...(navigation === undefined ? {} : { navigation: navigationManifestEntry(navigation) }),
      ...(redirectMap === undefined ? {} : { redirects: redirectsManifestEntry(redirectMap) }),
      ...pulledSettingsBaselines(settingsSnapshot),
      ...(formsBaseline === undefined ? {} : { forms: formsBaseline }),
      ...(pageBlockCatalog === undefined ? {} : { pageBlockCatalog }),
      ...(marketingBaseline === undefined ? {} : { [MARKETING_MANIFEST_KEY]: marketingBaseline }),
      pages: [...manifestPages, ...keptPendingEntries],
      ...(retiredGeneratedSources.length === 0 ? {} : { retiredGeneratedSources }),
    };
    await writeManifest(config.workspaceDir, manifest);
    // TR01420: count every manifest entry, so the line agrees with the file.
    onProgress(
      `Wrote ${MANIFEST_FILE_NAME} describing ${manifest.pages.length} pages`
        + `${keptPendingEntries.length === 0 ? "" : ` (${keptPendingEntries.length} kept pending)`}.`,
    );
    const keptPendingPages = keptPendingEntries.length === 0
      ? undefined
      : await describeKeptPending(config.workspaceDir, keptPendingEntries, pendingPaths);
    if (keptPendingPages !== undefined) {
      onProgress(`Kept ${keptPendingPages.count} pending page(s) that were never saved. ${keptPendingPages.reminder}`);
    }
    if (revisionsRecordedWithoutBodyComparison > 0) {
      onProgress(
        `revision recorded for ${revisionsRecordedWithoutBodyComparison} pages that had none; bodies were not compared`,
      );
    }
    if (truncated) {
      onProgress("The page list was bounded before the site was fully enumerated; the manifest is partial.");
    }

    const reported = boundedList(
      manifestPages.map((entry) => ({
        pageId: entry.pageId,
        path: displayPagePath(entry.path),
        status: entry.status,
        templateType: entry.templateType,
        file: entry.file,
        sourceFormat: entry.sourceFormat,
        workspaceMode: entry.workspaceMode,
      })),
      MAXIMUM_REPORTED,
    );
    const result = successResult(VERB_PULL, siteId, {
      manifestFile: MANIFEST_FILE_NAME,
      ...(presentationOnly ? { authoringSurface: SURFACE_DOCS_PRESENTATION } : {}),
      pages: {
        total: manifestPages.length,
        bodies,
        // How many pages kept a source this workspace already had, rather than
        // receiving a freshly written one. A caller that expected an authored
        // Markdown page to survive the pull can assert on it.
        tracked: tracked.size,
        revisionsRecordedWithoutBodyComparison,
        truncated,
        items: reported.items,
        ...(reported.truncated ? { itemsTruncated: true } : {}),
      },
      ...(navigation === undefined ? {} : { navigation: navigationManifestEntry(navigation) }),
      // Absent, not zeroed, when the site served no map: an agent reading
      // `entries: 0` would take the site for one with no redirects.
      ...(redirectMap === undefined ? {} : {
        redirects: {
          file: REDIRECTS_FILE_NAME,
          revision: redirectMap.revision,
          entries: redirectMap.entries.length,
        },
      }),
      // Absent, not zeroed, when the site served no listing: `0` would read as
      // a site with nobody to credit.
      ...(authorListing === undefined
        ? {}
        : {
          authors: {
            file: AUTHORS_FILE_NAME,
            authors: authorListing.authors.length,
            members: authorListing.members.length,
          },
        }),
      settings: pullSettingsResult(settingsSnapshot),
    });
    // Files left behind by generated pages the site no longer has, so an agent reading only JSON can delete them
    // (TR01433). Absent when there are none; fitted into the bytes the result has left, since the workspace was
    // already rewritten and the result must not overflow.
    // Left out, as the progress text still names the files, when not even its summary fits.
    const retiredRoom = LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(result), "utf8") - 2048;
    const withRetired = retiredGeneratedSources.length === 0 || retiredRoom < 512 ? result : {
      ...result,
      retiredGeneratedSources: {
        count: retiredGeneratedSources.length,
        ...boundedByBytes(
          retiredGeneratedSources.slice(0, MAXIMUM_REPORTED).map(({ file, path }) => ({ file, path: displayPagePath(path) })),
          Math.min(RETIRED_SOURCES_BYTES, retiredRoom - 256),
        ),
        ...(retiredGeneratedSources.length > MAXIMUM_REPORTED ? { truncated: true } : {}),
        ...(truncated ? { listingTruncated: true } : {}),
      },
    };
    if (keptPendingPages === undefined) return withRetired;
    // Result bytes after the workspace was rewritten must never overflow, so the list gives way first.
    const room = LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(withRetired), "utf8") - 2048;
    return { ...withRetired, keptPendingPages: fitKeptPending(keptPendingPages, Math.max(0, room)) };
  }).finally(async () => {
    if (stageDirectory !== undefined) await rm(stageDirectory, { recursive: true, force: true });
  });
}
