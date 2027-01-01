import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readdir, unlink } from "node:fs/promises";
import path from "node:path";

import { atomicWriteFile } from "./atomic-file.js";
import { AUTHORED_TAG_SLUG, MAX_AUTHORED_TAG_NAME_SCALARS, MAX_AUTHORED_TAGS } from "./_shared/authored-tag-names.js";
import { normalizeAuthorHandle, parseAuthorReference } from "./authors-contract.js";
import { LIMITS } from "./constants.js";
import { hasAsciiControl, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";
import { isSystemPageTypeTag } from "./_shared/page-type-tags.js";
import {
  noteEntry,
  noteExists,
  noteFileDeleted,
  noteFileMissing,
  noteFileRead,
  noteFileWritten,
  noteStreamMissing,
  noteStreamOpened,
  noteWalk,
} from "./workspace-ledger.js";

/**
 * The local workspace: what `pull` writes, what the push verbs read back, and
 * the two manifests that carry identity between them.
 *
 * A workspace is a checked-out tree, so a symlink planted inside it is the
 * cheapest way to turn `pull` into an arbitrary-file writer or `pages push`
 * into an arbitrary-file reader. Containment therefore takes three separate
 * measures, and each covers a hole the others leave open:
 *
 * 1. `resolveWorkspacePath` rejects anything that is not a bounded relative
 *    POSIX path under the root. This is **lexical only** — it proves the string
 *    names somewhere inside, and nothing about what the filesystem does with it.
 * 2. `requireRealDirectoryChain` `lstat`s *every* directory segment on the way
 *    to a target and refuses a symlink or a non-directory. This is the measure
 *    that matters: `O_NOFOLLOW` covers only a path's final component, and
 *    `readdir` follows a linked directory without complaint, so a single
 *    `pages -> ../outside` link is enough to read out-of-tree files if the
 *    intermediate segments are never inspected.
 * 3. Opens add `O_NOFOLLOW` so the final component cannot be a link either, and
 *    directory walks skip symlink entries rather than descending them.
 *
 * What this deliberately does not claim: the checks are not atomic with the
 * opens that follow them. Defeating them requires swapping a directory for a
 * link inside the window, which is a different threat from the one a workspace
 * actually faces — a link that arrives with the checkout and sits there.
 * Closing it would need `openat`-relative traversal, which Node does not
 * expose.
 */

export const MANIFEST_FILE_NAME = ".taproot-site-manifest.json";
export const MEDIA_MANIFEST_FILE_NAME = ".taproot-site-media.json";
export const NAVIGATION_FILE_NAME = "nav.json";
export const PAGES_DIRECTORY = "pages";
/**
 * The page sources `pages push` walks. Shared so the set `pull` checks for
 * before writing into a workspace is exactly the set a later push would find:
 * a file one of them counts and the other ignores is a page that gets pushed
 * from a workspace nothing proved the ownership of.
 */
export const PAGE_SOURCE_EXTENSIONS = Object.freeze([".md", ".pm.json"]);
export const SETTINGS_DIRECTORY = "settings";
export const MEDIA_DIRECTORY = "media";

/**
 * The two authoritative source formats one page path may have, and the mapping
 * from a workspace file to the one it is.
 *
 * The extension *is* the format. Nothing else can be, because the file a push
 * reads is chosen by name: a manifest that recorded some other format would be
 * describing a file that does not exist. `sourceFormat` in the manifest is
 * therefore a recorded copy of this derivation, kept so the registry is
 * self-describing and so a hand edit that disagrees with it is visible rather
 * than silently overridden.
 */
export const PAGE_SOURCE_FORMAT_MARKDOWN = "markdown";
export const PAGE_SOURCE_FORMAT_PROSEMIRROR = "prosemirror";
const PAGE_SOURCE_FORMATS_BY_EXTENSION = Object.freeze([
  Object.freeze([".pm.json", PAGE_SOURCE_FORMAT_PROSEMIRROR]),
  Object.freeze([".md", PAGE_SOURCE_FORMAT_MARKDOWN]),
]);

/** The authoritative source format one workspace file carries, by its extension. */
export function pageSourceFormat(file) {
  if (typeof file !== "string") return undefined;
  const lowered = file.toLowerCase();
  for (const [extension, format] of PAGE_SOURCE_FORMATS_BY_EXTENSION) {
    if (lowered.endsWith(extension)) return format;
  }
  return undefined;
}

/**
 * Internal workspace state: the remote body `pull` last read for a page whose
 * workspace source does not already hold it.
 *
 * It lives outside `pages/` and under a dot-prefixed directory for one reason:
 * it must never be discoverable as an authored page. `walkWorkspaceFiles`
 * skips dot-entries and every page walk is rooted at `pages/`, so neither a
 * push nor the offline fixture validator can bind one of these files as a
 * source — which is exactly the ambiguity a `pages/<path>.pm.json` beside a
 * tracked `pages/<path>.md` created. Writes still go through the same
 * containment-checked writer as everything else.
 */
export const INTERNAL_STATE_DIRECTORY = ".taproot-site-state";
export const INTERNAL_PAGE_BASELINE_DIRECTORY = `${INTERNAL_STATE_DIRECTORY}/pages`;

/**
 * Where one page's internal baseline body lives, or `undefined` when the page
 * id cannot be carried as a file name. Page ids are server data reaching a
 * filesystem, so they pass the same grammar as every other workspace name.
 */
export function internalPageBaselineFile(pageId) {
  return typeof pageId === "string" && SAFE_SEGMENT.test(pageId)
    ? `${INTERNAL_PAGE_BASELINE_DIRECTORY}/${pageId}.pm.json`
    : undefined;
}

/**
 * Where the revision of a *preserved* remote body is recorded, beside the body
 * itself.
 *
 * The manifest records what this workspace last **reconciled** with, and a
 * refused pull reconciles nothing — it writes no manifest at all, which is what
 * makes the same conflict repeat until somebody resolves it. But the refusal
 * does show the operator the site's version, and after that the site's version
 * is no longer news. Without somewhere to record that, the push refusal added
 * for a concurrent remote edit would also refuse the pull conflict's own
 * documented recovery — "push the local source to make the site match it" —
 * and the only way out of a conflict would be to give up the local source.
 *
 * So this records what the workspace last **saw**, which is a different fact.
 * A push into a page whose site revision equals the one already shown is the
 * operator's informed override; a push into one that has moved *again* is still
 * refused. Any pull that reconciles the page removes it, because the manifest
 * then carries the newer and stronger claim.
 */
export function internalPageObservedRevisionFile(pageId) {
  return typeof pageId === "string" && SAFE_SEGMENT.test(pageId)
    ? `${INTERNAL_PAGE_BASELINE_DIRECTORY}/${pageId}.revision.json`
    : undefined;
}

// Version 7 tracks the system 404 as an ordinary editable page with a
// baseline, like home; version 6 wrote it as a hash-checked read-only
// projection that push and approve skipped.
//
// Version 6 records the site's own `baseline.revision` for every tracked page:
// the opaque revision of the stored authoring state the site reported when this
// workspace last agreed with it. Version 5 could only compare one pull's body
// against the next, because the bytes a push sends are not the bytes a read
// returns — so a push could not tell whether the page it was about to
// overwrite had moved since, and a change in the API's image-delivery
// projection between two pulls read as a remote edit. Version 5 made the page
// list a source registry (`file`, `sourceFormat`, `baseline`); version 4
// classified pulled files but recorded no registry. The package is in-repo and
// its manifests are workspace state, so an older one is re-pulled rather than
// migrated. Version 9 dropped the header's logo alt text, brand colors and
// brand text switch, and the footer's brand text switch (TR01580).
export const MANIFEST_VERSION = 9;

/**
 * The shape of a page body revision as the site reports it: a scheme name and
 * a hex digest. The CLI never derives one — it only records what it was told
 * and compares it with what it is told next — so this is a containment check
 * on a server string that reaches the manifest and the terminal, not a claim
 * about how the value is computed.
 */
export const PAGE_BODY_REVISION = /^[a-z][a-z0-9]{0,15}:[0-9a-f]{16,128}$/u;

/** A revision as recorded or reported, or `undefined` when there is not one. */
export function normalizePageBodyRevision(value) {
  return typeof value === "string" && PAGE_BODY_REVISION.test(value) ? value : undefined;
}

/** Tag revisions use the same bounded envelope and an independent namespace. */
export const normalizeAuthoredTagRevision = normalizePageBodyRevision;

function normalizeAuthoredTagSlugs(value) {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > MAX_AUTHORED_TAGS) return undefined;
  const distinct = new Set();
  for (const slug of value) {
    if (
      typeof slug !== "string" || slug.length > MAX_AUTHORED_TAG_NAME_SCALARS || !AUTHORED_TAG_SLUG.test(slug)
      || isSystemPageTypeTag("", slug) || distinct.has(slug)
    ) return undefined;
    distinct.add(slug);
  }
  return [...distinct].sort();
}

export function normalizeAuthoredTagBaseline(value) {
  const authoredTagRevision = normalizeAuthoredTagRevision(value?.authoredTagRevision);
  const authoredTagSlugs = normalizeAuthoredTagSlugs(value?.authoredTagSlugs);
  return authoredTagRevision === undefined || authoredTagSlugs === undefined
    ? undefined
    : { authoredTagRevision, authoredTagSlugs };
}

/**
 * The revision of the remote body this workspace last saw for a page, or
 * `undefined` when it has not seen one it did not also reconcile with.
 *
 * Damaged or absent internal state is simply "nothing seen": it costs the
 * operator one pull, which is the same position a workspace that has never
 * conflicted is in, and is never worth refusing a verb over.
 */
export async function readObservedPageRevision(workspaceDir, pageId) {
  return (await readObservedPageRecord(workspaceDir, pageId))?.revision;
}

/**
 * Everything a refused pull recorded for a page: the version the operator was
 * shown, and the differences the refusal named beside it.
 *
 * The version is named either way it can be named. A site that reports a
 * revision is recorded by `revision`; a site that predates the revision
 * contract is compared by the canonical hash of its body, and is recorded by
 * `remoteHash` instead — the same value that comparison is made against. A
 * hash-only record therefore reports no revision, which is what keeps
 * `readObservedPageRevision` — and so the push guard it arms — untouched by
 * this: an override is a statement about a revision, and there is none here.
 *
 * The differences are recorded rather than recomputed because the refusal
 * overwrites the preserved baseline with the version it is refusing. On the
 * next pull, with nothing further changed on the site, a fresh comparison would
 * find the preserved copy and the site's document identical and report "the
 * change is in the page's title, path, or description" for what was a body
 * edit. The record is what lets a repeated refusal say the same true thing the
 * first one did; a page that has moved *again* carries a different revision, so
 * the record no longer applies and the comparison is redone.
 *
 * Fail-soft on everything, exactly like the revision read it backs: this is
 * workspace state a hand edit or an interrupted write can reach, and no verb is
 * worth refusing over a diagnostic.
 */
export async function readObservedPageRecord(workspaceDir, pageId) {
  const file = internalPageObservedRevisionFile(pageId);
  if (file === undefined) return undefined;
  let parsed;
  try {
    // The existence check is inside the guard too: a directory or a symlink
    // where the record should be is "nothing seen", not a refusal.
    if (!await workspaceFileExists(workspaceDir, file)) return undefined;
    parsed = await readWorkspaceJson(workspaceDir, file, WORKSPACE_LIMITS.settingsBytes);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) || parsed.pageId !== pageId) {
    return undefined;
  }
  const revision = normalizePageBodyRevision(parsed.revision);
  const remoteHash = typeof parsed.remoteHash === "string" && WORKSPACE_CONTENT_HASH.test(parsed.remoteHash)
    ? parsed.remoteHash
    : undefined;
  // A record naming neither version says nothing about what was shown, which is
  // the same position as no record at all.
  if (revision === undefined && remoteHash === undefined) return undefined;
  return {
    revision,
    remoteHash,
    // The date the refusal showed, for a typed page. A date edit does not move
    // the revision, so the record has to name it to say what was seen.
    displayDate: normalizeBaselineDisplayDate(parsed.displayDate),
    displayAuthor: normalizeBaselineDisplayAuthor(parsed.displayAuthor),
    structuredDataPerson: normalizeBaselineBoolean(parsed.structuredDataPerson),
    ...shareImageMember(parsed),
    ...(typeof parsed.articleEnd === "boolean" ? { articleEnd: parsed.articleEnd } : {}),
    ...(parsed.formPresentationHash === null ||
      (typeof parsed.formPresentationHash === "string" && WORKSPACE_CONTENT_HASH.test(parsed.formPresentationHash))
      ? { formPresentationHash: parsed.formPresentationHash } : {}),
    differences: normalizeObservedDifferences(parsed.differences),
  };
}

/**
 * How many recorded paths one record carries back. The same bound
 * `SiteAuthoringError#withDifferences` applies, because these paths reach a
 * refusal's message and its `differences` field by that route.
 */
const OBSERVED_DIFFERENCE_PATHS = 100;

/** A recorded `{ paths, truncated }`, or `undefined` when there is not one. */
function normalizeObservedDifferences(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value) || !Array.isArray(value.paths)) {
    return undefined;
  }
  return {
    paths: value.paths
      .filter((entry) => typeof entry === "string")
      .slice(0, OBSERVED_DIFFERENCE_PATHS)
      .map((entry) => sanitizeDiagnostic(entry, "path")),
    truncated: value.truncated === true,
  };
}

export const PAGE_WORKSPACE_MODE_EDITABLE = "editable";
export const PAGE_WORKSPACE_MODE_METADATA_ONLY = "metadata-only";
export const SYSTEM_PAGE_NOT_FOUND_PATH = "404";
export const WORKSPACE_CONTENT_HASH = /^sha256:[0-9a-f]{64}$/u;
// Bumped when the media manifest gained its `siteId` binding: a manifest
// without one cannot be proved to belong to the site being written to, and the
// package is in-repo and unreleased, so an old file is re-pulled rather than
// migrated.
export const MEDIA_MANIFEST_VERSION = 2;

export const WORKSPACE_LIMITS = Object.freeze({
  // One authored page: a Markdown source or a ProseMirror document.
  documentBytes: 2 * 1024 * 1024,
  navigationBytes: LIMITS.navigationWorkspaceBytes,
  // The redirect map: sized from the contract's own bounds (entries, path
  // and target bytes, pretty-printed JSON overhead) rather than borrowed from
  // the navigation tree, so the site's own pulled map always reads back.
  redirectsBytes: 8 * 1024 * 1024,
  settingsBytes: 256 * 1024,
  manifestBytes: 8 * 1024 * 1024,
  mediaBytes: 32 * 1024 * 1024,
  // A video is streamed unless it must be remuxed: this mirrors the API's own
  // single-PUT ceiling (`VideoUploadLimits.MaxSingleUploadMb`, 5 GiB). The license's
  // upload cap, which the server enforces, is far lower.
  videoBytes: 5 * 1024 * 1024 * 1024,
  // Pull holds the bodies of the pages this workspace already tracks until it
  // knows whether any of them conflict, because a refusal has to leave `pages/`
  // untouched. Generous for any real authoring workspace, and an explicit
  // refusal rather than an unbounded buffer for one that is not.
  pulledBodyBytes: 64 * 1024 * 1024,
  // The site's authors and the members a page can name: a few hundred people,
  // but each author can carry a 2048-character byline link and a profile-link
  // list (TR01465), so a few hundred of them pass 1 MiB. Written by the site
  // and read back, so bounded by bytes, and sized with the listing response
  // (LIMITS.authorListingResponseBytes).
  authorsBytes: 8 * 1024 * 1024,
  files: 5_000,
  directoryDepth: 12,
  relativePathBytes: 1_024,
  pagePathBytes: 512,
});

/** Hashes the exact bounded bytes of a workspace source. */
export function workspaceContentHash(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

// Deep enough for any document the vocabulary accepts, shallow enough that a
// hostile one cannot exhaust the stack inside the hash.
const CANONICAL_MAXIMUM_DEPTH = 100;

function canonicalJson(value, depth) {
  if (depth > CANONICAL_MAXIMUM_DEPTH) {
    throw new SiteAuthoringError(
      "workspace.document_too_deep",
      `A page document nests deeper than ${CANONICAL_MAXIMUM_DEPTH} levels and cannot be compared.`,
    );
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item, depth + 1)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${
      Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`)
        .join(",")
    }}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Hashes a page body by its *content*, not by the bytes it happened to arrive
 * in.
 *
 * `FreeFormData.body` is a `google.protobuf.Struct`, so object member order is
 * not part of the contract and two reads of an unchanged page may serialize
 * their maps differently. Hashing raw bytes would turn that into a reported
 * conflict on a page nobody touched, so the hash is taken over a deterministic
 * sorted-key rendering instead. `JSON.parse` has already collapsed numeric
 * spellings (`2.0` and `2` alike) by the time this runs.
 */
export function canonicalDocumentHash(document_) {
  return `sha256:${createHash("sha256").update(canonicalJson(document_, 0), "utf8").digest("hex")}`;
}

/** The typed source's body and metadata, independent of the authored tag list. */
export function workspacePageSourceBodyHash({ tags: _tags, ...document_ }) {
  return canonicalDocumentHash(document_);
}

/**
 * What a push would send for a page, as one hash: the source's bytes plus the
 * title, path, description and author that travel with it (for a `.pm.json`
 * source they come from the manifest, not the file). `pages push` skips a page whose key
 * equals the one recorded when the workspace last agreed with the site, so an
 * unedited page is never re-sent (an update would turn an approved page back
 * into a draft). A Markdown source also folds in the hash of the document it
 * converts to, because its media references resolve through the media manifest:
 * re-uploading an image changes what is sent without changing the file.
 */
export function pageContentKey(
  sourceHash,
  { title, path, description, author, displayAuthor, structuredDataPerson, publishAt, shareImageId },
  documentHash = "",
) {
  // The author joins the key only when there is one (TR01196). Every page
  // without an author keeps the key it has always had, so an existing workspace
  // does not see each of its pages as changed and resend them all, which would
  // turn approved pages back into drafts.
  //
  // A free-form .pm.json page's display author and Person setting join the same way, each as its own
  // `name=value` token, and only when declared (TR01465): an explicit clear ("") or a restore (true) must
  // change the key, and an absent value must not.
  return workspaceContentHash(
    Buffer.from(
      JSON.stringify([
        sourceHash,
        title ?? "",
        path ?? "",
        description ?? "",
        documentHash,
        ...(typeof author === "string" && author !== "" ? [author] : []),
        ...(typeof displayAuthor === "string" ? [`displayAuthor=${displayAuthor}`] : []),
        ...(typeof structuredDataPerson === "boolean" ? [`structuredDataPerson=${structuredDataPerson}`] : []),
        ...(typeof publishAt === "string" ? [`publishAt=${publishAt}`] : []),
        // A free-form document's hash leaves its share image out, so the resolved id is keyed here (TR01666).
        ...shareImageKeyPart(shareImageId),
      ]),
      "utf8",
    ),
  );
}

const shareImageKeyPart = (shareImageId) => typeof shareImageId === "string" ? [`shareImageId=${shareImageId}`] : [];

const shareImageMember = (entry) =>
  typeof entry?.shareImageId === "string" ? { shareImageId: entry.shareImageId } : {};

function normalizeBaselineHash(value) {
  return typeof value === "string" && WORKSPACE_CONTENT_HASH.test(value) ? value : undefined;
}

// A folded author reference or "" (no author); anything else is a damaged member.
function normalizeAuthorValue(value) {
  if (value === undefined || value === "") return value;
  return parseAuthorReference(value)?.value;
}

// A calendar date or "" (no date). Anything else is a damaged baseline member.
function normalizeBaselineDisplayDate(value) {
  return typeof value === "string" && (value === "" || /^\d{4}-\d{2}-\d{2}$/u.test(value)) ? value : undefined;
}

// A requested publish time or "" (none), as a member of an entry or baseline. Only the shape is checked here.
function publishAtMember(record) {
  const value = record?.publishAt;
  return typeof value === "string" && /^(?:\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)?$/u.test(value)
    ? { publishAt: value }
    : {};
}

// A site author's handle or "" (no display author). Anything else is a damaged
// baseline member, and a baseline written before TR01402 has none: it counts as
// not having seen the value.
function normalizeBaselineDisplayAuthor(value) {
  return value === "" || (typeof value === "string" && normalizeAuthorHandle(value) === value) ? value : undefined;
}

// A missing optional flag means the workspace has no evidence of that preference.
function normalizeBaselineBoolean(value) {
  return typeof value === "boolean" ? value : undefined;
}

/**
 * The content-key inputs a manifest entry (or an entry-shaped record of what a pull or push is about to write)
 * carries: title, path, description and author, plus a free-form page's declared `displayAuthor` and
 * `shareImageId` ("" is an explicit clear) and `structuredDataPerson`, each present only when declared
 * (TR01465). The one owner of that shape, so the registry, `pull`, `pages push` and the metadata-edit check always key the same inputs.
 */
export function pageEntryMetadata(entry) {
  const displayAuthor = normalizeBaselineDisplayAuthor(entry?.displayAuthor);
  const structuredDataPerson = normalizeBaselineBoolean(entry?.structuredDataPerson);
  return {
    title: typeof entry?.title === "string" ? entry.title : "",
    path: typeof entry?.path === "string" ? entry.path : "",
    description: typeof entry?.description === "string" ? entry.description : "",
    // The author reference the site holds for the page, or the one a
    // `pages meta set --author` is waiting to send (TR01196).
    author: normalizeAuthorValue(entry?.author) ?? "",
    ...(displayAuthor === undefined ? {} : { displayAuthor }),
    ...(structuredDataPerson === undefined ? {} : { structuredDataPerson }),
    ...publishAtMember(entry),
    ...shareImageMember(entry),
  };
}

/**
 * Whether a manifest entry names a file `walkWorkspaceFiles` could have
 * produced: under `pages/`, bounded, and every segment in the workspace
 * grammar.
 *
 * The registry is the one place a manifest string is used to *reach* a file
 * rather than to match one the walk already found, so it re-derives the same
 * grammar rather than trusting the value. A hand-edited `../outside.md` is
 * dropped here instead of becoming a path refusal inside the verb that exists
 * to repair the manifest.
 */
export function isDiscoverablePageSource(file) {
  if (typeof file !== "string" || !file.startsWith(`${PAGES_DIRECTORY}/`)) return false;
  const segments = file.split("/");
  return segments.length > 1
    && segments.length <= WORKSPACE_LIMITS.directoryDepth
    && segments.slice(1).every((segment) => SAFE_SEGMENT.test(segment));
}

/**
 * Reads the manifest's page list as a source registry keyed by page id: which
 * workspace file is a page's one authoritative source, what format that file
 * carries, and the hashes `pull` compares against.
 *
 * Nothing here throws. `pull` is the verb that repairs a workspace, so a
 * registry read that refused would leave a damaged manifest with no way out
 * except deleting it — which `pull` then refuses in turn, because page sources
 * without a manifest cannot be proved to belong to this site. The two kinds of
 * damage are therefore handled differently and deliberately:
 *
 * - An entry whose `file` is missing, unrecognized, or not a file the workspace
 *   walk could have produced is **dropped**. It names no source this package
 *   would ever read, so there is nothing to protect.
 * - A `baseline` carrying no usable hash and no usable revision is **discarded
 *   and reported**. Losing it costs one pull's worth of conflict detection and
 *   nothing else: the next pull re-establishes it from what it reads, and the
 *   authored source is never written over in the meantime. Individual members
 *   are dropped the same way — an unusable `revision` beside two good hashes
 *   leaves the entry compared the way version 5 compared it, which is the same
 *   position a workspace that has not pulled since is in.
 * - A `sourceFormat` that disagrees with the file's own extension is recorded
 *   as `formatMismatch` and the extension wins. `pages push` refuses on it —
 *   it is a hand-edited manifest and re-pulling is the fix — while `pull`
 *   proceeds and rewrites the entry correctly.
 * - Two entries naming the same `file`, or two entries naming the same
 *   `pageId`, are both recorded as `duplicateSource` / `duplicateIdentity`.
 * - Two entries naming the same `file` are both recorded as
 *   `duplicateSource`. One file cannot be two pages' source, and choosing
 *   between them would let one page's content be sent to the other, so
 *   neither is trusted: `pull` ignores both and assigns each page a fresh
 *   file, which rewrites the manifest without the ambiguity, and `pages push`
 *   refuses until that has happened.
 */
export function pageSourceRegistry(manifest) {
  const registry = new Map();
  const byFile = new Map();
  const byId = new Map();
  const pages = manifest === null || typeof manifest !== "object" ? undefined : manifest.pages;
  if (!Array.isArray(pages)) return registry;
  for (const entry of pages) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    if (typeof entry.pageId !== "string" || entry.pageId === "") continue;
    const sourceFormat = pageSourceFormat(entry.file);
    if (sourceFormat === undefined || !isDiscoverablePageSource(entry.file)) continue;
    const declared = entry.baseline;
    const remoteHash = normalizeBaselineHash(declared?.remoteHash);
    const sourceHash = normalizeBaselineHash(declared?.sourceHash);
    const sourceBodyHash = normalizeBaselineHash(declared?.sourceBodyHash);
    const contentKey = normalizeBaselineHash(declared?.contentKey);
    const revision = normalizePageBodyRevision(declared?.revision);
    const displayDate = normalizeBaselineDisplayDate(declared?.displayDate);
    const displayAuthor = normalizeBaselineDisplayAuthor(declared?.displayAuthor);
    const structuredDataPerson = normalizeBaselineBoolean(declared?.structuredDataPerson);
    const articleEnd = normalizeBaselineBoolean(declared?.articleEnd);
    const formPresentationHash = normalizeBaselineHash(declared?.formPresentationHash);
    const author = normalizeAuthorValue(declared?.author);
    const tagBaseline = normalizeAuthoredTagBaseline(declared);
    const baseline =
      remoteHash === undefined && sourceHash === undefined && revision === undefined && displayDate === undefined
        && displayAuthor === undefined && structuredDataPerson === undefined
        && articleEnd === undefined
        && sourceBodyHash === undefined && contentKey === undefined && author === undefined && tagBaseline === undefined
        && formPresentationHash === undefined
        ? undefined
        : {
          ...(remoteHash === undefined ? {} : { remoteHash }),
          ...(sourceHash === undefined ? {} : { sourceHash }),
          ...(sourceBodyHash === undefined ? {} : { sourceBodyHash }),
          ...(contentKey === undefined ? {} : { contentKey }),
          ...(revision === undefined ? {} : { revision }),
          ...(displayDate === undefined ? {} : { displayDate }),
          ...publishAtMember(declared),
          ...(displayAuthor === undefined ? {} : { displayAuthor }),
          ...(structuredDataPerson === undefined ? {} : { structuredDataPerson }),
          ...(articleEnd === undefined ? {} : { articleEnd }),
          ...(formPresentationHash === undefined ? {} : { formPresentationHash }),
          // The author the site held for the page when this workspace last
          // reconciled with it: what a page's own author reference is
          // compared with before anything is sent (TR01196).
          ...(author === undefined || author === "" ? {} : { author }),
          ...tagBaseline,
        };
    const record = {
      pageId: entry.pageId,
      file: entry.file,
      sourceFormat,
      baseline,
      // What a generated page was when this workspace last pulled it, kept so a
      // pull that cannot read its body does not forget it (TR01195).
      ...(entry.generated !== null && typeof entry.generated === "object" && !Array.isArray(entry.generated)
        ? { generated: entry.generated }
        : {}),
      ...(entry.legal !== null && typeof entry.legal === "object" && !Array.isArray(entry.legal)
        ? { legal: entry.legal }
        : {}),
      // What this workspace says the page's metadata is; a .pm.json page's only
      // record of it (TR01194).
      metadata: pageEntryMetadata(entry),
      baselineDiscarded: declared !== undefined && baseline === undefined,
      formatMismatch: entry.sourceFormat !== undefined && entry.sourceFormat !== sourceFormat,
      duplicateSource: false,
      duplicateIdentity: false,
    };
    const previous = byFile.get(entry.file);
    if (previous === undefined) {
      byFile.set(entry.file, record);
    } else {
      previous.duplicateSource = true;
      record.duplicateSource = true;
    }
    // Accumulated in place: a manifest is bounded by bytes, not by entries, so
    // one at the 8 MB ceiling can carry enough repeated page ids that copying
    // the group on every append would take quadratic time before the integrity
    // check below ever gets to reject it.
    const group = byId.get(entry.pageId);
    if (group === undefined) byId.set(entry.pageId, [record]);
    else group.push(record);
    registry.set(entry.pageId, record);
  }
  // The mirror image of two entries naming one file: two files claiming one
  // page. The registry is keyed by page id, so without this the second entry
  // simply replaces the first and the manifest reads as consistent — while
  // `pages push` keys its own lookup by file, plans both, and writes that one
  // live page twice from two different sources. Every implicated file is
  // recorded on the surviving record, because "remove the extra one" is not
  // guidance anybody can follow without knowing which files are meant.
  for (const records of byId.values()) {
    if (records.length < 2) continue;
    const sourceFiles = records.map((candidate) => candidate.file);
    for (const candidate of records) {
      candidate.duplicateIdentity = true;
      candidate.sourceFiles = sourceFiles;
    }
  }
  return registry;
}

/**
 * Refuses a manifest that no longer describes a workspace this package can act
 * on without guessing.
 *
 * Both conditions are hand-edit or corruption states rather than anything a
 * pull or a push produces, and both would otherwise be resolved silently in
 * favor of whichever entry happened to be read last:
 *
 * - A recorded `sourceFormat` the file's own extension contradicts. The
 *   extension already decided which reader runs, so the manifest is describing
 *   a file that is not there.
 * - Two entries naming one source file. `pages push` keys its manifest lookup
 *   by file, so trusting either entry would send that file's content to
 *   whichever page won the lookup — a page the author never edited.
 *
 * `pull` does not call this. It is the verb that repairs a workspace, and it
 * ignores both kinds of entry and rewrites them, so "run pull again" is a real
 * remedy rather than a loop.
 */
export function requireManifestSourceRegistry(registry) {
  for (const entry of registry.values()) {
    if (entry.formatMismatch) {
      throw new SiteAuthoringError(
        "workspace.manifest_invalid",
        `The manifest records a source format for '${entry.file}' that the file's own extension contradicts. `
          + "Run 'taproot-site pull' again.",
        { field: entry.file },
      );
    }
    if (entry.duplicateSource) {
      throw new SiteAuthoringError(
        "workspace.manifest_invalid",
        `The manifest records '${entry.file}' as the source of more than one page, so this file's content cannot be `
          + "sent without guessing which page it belongs to. Run 'taproot-site pull' again.",
        { field: entry.file },
      );
    }
    if (entry.duplicateIdentity) {
      throw new SiteAuthoringError(
        "workspace.manifest_invalid",
        `The manifest records ${entry.sourceFiles.length} sources for page ${entry.pageId} `
          + `(${entry.sourceFiles.join(", ")}), so that page would be written more than once from different files. `
          + "Run 'taproot-site pull' again.",
        { field: entry.file, alternatives: entry.sourceFiles },
      );
    }
  }
  return registry;
}

const WINDOWS_DEVICE_BASENAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;

/**
 * The one name shape this package carries, for a workspace file and for a page
 * path segment alike. It is deliberately identical to the server's
 * `Validations.PagePathSegmentPattern` (`\A[A-Za-z0-9][A-Za-z0-9._-]*\z`), so
 * `pages push` can refuse a path the server would refuse *before* it starts
 * mutating rather than halfway through.
 */
export const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
// Media names are workspace identities, not page-path segments. Retina asset
// names such as `logo@2x.png` are conventional and never cross the server's
// stricter page-path grammar.
export const SAFE_MEDIA_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/u;

function invalidRelativePath(relativePath) {
  return new SiteAuthoringError(
    "workspace.path_invalid",
    `'${relativePath}' is not a bounded relative path inside the workspace.`,
    { field: typeof relativePath === "string" ? relativePath : undefined },
  );
}

/**
 * Resolves one workspace-relative POSIX path to an absolute path that is
 * lexically inside the workspace.
 *
 * Lexical is all this is. It proves the *string* stays inside; it proves
 * nothing about the directories the string names, so every reader pairs it with
 * `requireRealDirectoryChain` before touching the filesystem.
 */
export function resolveWorkspacePath(workspaceDir, relativePath) {
  if (
    typeof relativePath !== "string"
    || relativePath.length === 0
    || Buffer.byteLength(relativePath, "utf8") > WORKSPACE_LIMITS.relativePathBytes
    || hasAsciiControl(relativePath)
    || relativePath.includes("\\")
    || path.posix.isAbsolute(relativePath)
    || path.isAbsolute(relativePath)
  ) {
    throw invalidRelativePath(relativePath);
  }
  const segments = relativePath.split("/");
  if (segments.length > WORKSPACE_LIMITS.directoryDepth) throw invalidRelativePath(relativePath);
  for (const segment of segments) {
    const base = segment.split(".")[0]?.replace(/[ .]+$/u, "") ?? "";
    if (segment === "" || segment === "." || segment === ".." || WINDOWS_DEVICE_BASENAME.test(base)) {
      throw invalidRelativePath(relativePath);
    }
  }
  const resolved = path.resolve(workspaceDir, ...segments);
  if (resolved !== workspaceDir && !resolved.startsWith(`${workspaceDir}${path.sep}`)) {
    throw invalidRelativePath(relativePath);
  }
  return resolved;
}

/**
 * Walks the directory segments leading to `relativePath` and refuses the whole
 * operation if any of them is a symlink or is not a directory.
 *
 * This is the read path's containment check, and it exists because the two
 * mechanisms that look like they cover it do not. `resolveWorkspacePath` is
 * lexical, so `pages/about.md` resolves inside the workspace whether or not
 * `pages` is a link pointing out of it. `O_NOFOLLOW` refuses a linked *final*
 * component only, so opening `pages/about.md` through a linked `pages` succeeds
 * — and `readdir` follows a linked directory without any complaint at all. One
 * checked-in `pages -> ../outside` was therefore enough to make `pages push`
 * publish out-of-tree documents and `media upload` upload out-of-tree files,
 * with no positional argument and no unusual invocation.
 *
 * Returns `false` when a segment simply does not exist yet, which is an
 * ordinary state a caller reports in its own vocabulary ("missing", "no
 * manifest", "nothing to walk") rather than a refusal.
 *
 * `includeLeaf` extends the check to the last segment, for callers whose target
 * must itself be a real directory — a walk root, for instance.
 */
async function requireRealDirectoryChain(workspaceDir, relativePath, { includeLeaf = false } = {}) {
  const segments = relativePath.split("/");
  const directories = includeLeaf ? segments : segments.slice(0, -1);
  let current = workspaceDir;
  let walked = "";
  for (const segment of directories) {
    current = path.join(current, segment);
    walked = walked === "" ? segment : `${walked}/${segment}`;
    let stats;
    try {
      stats = await lstat(current);
    } catch (error) {
      if (error && typeof error === "object" && error.code === "ENOENT") return false;
      throw new SiteAuthoringError(
        "workspace.unreadable",
        `Could not inspect workspace path '${relativePath}'.`,
        { field: relativePath },
      );
    }
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new SiteAuthoringError(
        "workspace.not_directory",
        `'${relativePath}' is reached through '${walked}', which is a link or a file where the workspace `
          + "requires a real directory. Nothing outside the workspace is read.",
        { field: relativePath },
      );
    }
  }
  return true;
}

async function requireRealDirectory(directory) {
  let stats;
  try {
    stats = await lstat(directory);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return false;
    throw new SiteAuthoringError("workspace.unreadable", "Could not inspect a workspace directory.");
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new SiteAuthoringError(
      "workspace.not_directory",
      "A workspace directory is a link or a file where a real directory is required.",
    );
  }
  return true;
}

async function createAndVerifyDirectory(directory) {
  try {
    await mkdir(directory, { recursive: false });
  } catch (error) {
    if (!error || typeof error !== "object" || error.code !== "EEXIST") {
      throw new SiteAuthoringError("workspace.unwritable", "Could not create a workspace directory.");
    }
  }
  if (!await requireRealDirectory(directory)) {
    throw new SiteAuthoringError("workspace.unwritable", "Could not create a workspace directory.");
  }
}

/**
 * Creates the workspace root, one segment at a time, from the configuration
 * directory `loadSiteConfig` canonicalized. A fresh clone legitimately has no
 * workspace yet, so this is a create — but each segment is created and then
 * re-inspected as a real directory, so a link that appears between the `mkdir`
 * and the next write is caught rather than followed out of the tree.
 */
export async function ensureWorkspaceRoot({ configDirectory, workspaceDir }) {
  const relative = path.relative(configDirectory, workspaceDir);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new SiteAuthoringError(
      "workspace.escape",
      "The configured workspace does not resolve beneath the configuration directory.",
    );
  }
  let current = configDirectory;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    await createAndVerifyDirectory(current);
  }
  return current;
}

/** Creates one relative directory beneath an existing workspace root. */
export async function ensureWorkspaceDirectory(workspaceDir, relativeDirectory = "") {
  if (relativeDirectory === "") {
    await createAndVerifyDirectory(workspaceDir);
    return workspaceDir;
  }
  resolveWorkspacePath(workspaceDir, relativeDirectory);
  let current = workspaceDir;
  for (const segment of relativeDirectory.split("/")) {
    current = path.join(current, segment);
    await createAndVerifyDirectory(current);
  }
  return current;
}

/**
 * Reads one workspace file, refusing a link anywhere on the way to it — every
 * parent directory, and the file itself — and anything past its byte bound.
 */
export async function readWorkspaceFile(workspaceDir, relativePath, maximumBytes) {
  const filePath = resolveWorkspacePath(workspaceDir, relativePath);
  if (!await requireRealDirectoryChain(workspaceDir, relativePath)) {
    noteFileMissing(relativePath);
    throw new SiteAuthoringError(
      "workspace.file_missing",
      `Workspace file '${relativePath}' does not exist.`,
      { field: relativePath },
    );
  }
  let handle;
  try {
    handle = await open(filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const stats = await handle.stat({ bigint: true });
    if (!stats.isFile()) {
      throw new SiteAuthoringError(
        "workspace.not_regular",
        `Workspace file '${relativePath}' is not a regular file.`,
        { field: relativePath },
      );
    }
    if (stats.size > BigInt(maximumBytes)) {
      throw new SiteAuthoringError(
        "workspace.file_too_large",
        `Workspace file '${relativePath}' exceeds ${maximumBytes} bytes.`,
        { field: relativePath },
      );
    }
    const buffer = Buffer.allocUnsafe(Number(stats.size));
    let total = 0;
    while (total < buffer.byteLength) {
      const { bytesRead } = await handle.read(buffer, total, buffer.byteLength - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    const contents = buffer.subarray(0, total);
    noteFileRead(relativePath, contents);
    return contents;
  } catch (error) {
    if (error instanceof SiteAuthoringError) throw error;
    if (error && typeof error === "object" && error.code === "ENOENT") {
      noteFileMissing(relativePath);
      throw new SiteAuthoringError(
        "workspace.file_missing",
        `Workspace file '${relativePath}' does not exist.`,
        { field: relativePath },
      );
    }
    throw new SiteAuthoringError(
      "workspace.unreadable",
      `Could not read workspace file '${relativePath}'.`,
      { field: relativePath },
    );
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** How much of a file's start `openWorkspaceFileStream` hands back for container sniffing. */
const STREAM_HEADER_BYTES = 4096;

/**
 * Opens one workspace file for streaming under the same discipline as
 * `readWorkspaceFile` — no link anywhere on the way, a regular file, a byte
 * bound — without reading it into memory. Returns its size, a bounded prefix
 * for container sniffing, and a factory for a fresh read stream, because an
 * upload that is retried reads the file again from the start. The caller must
 * `close()`.
 */
export async function openWorkspaceFileStream(workspaceDir, relativePath, maximumBytes) {
  const filePath = resolveWorkspacePath(workspaceDir, relativePath);
  if (!await requireRealDirectoryChain(workspaceDir, relativePath)) {
    noteStreamMissing(relativePath);
    throw new SiteAuthoringError(
      "workspace.file_missing",
      `Workspace file '${relativePath}' does not exist.`,
      { field: relativePath },
    );
  }
  let handle;
  try {
    handle = await open(filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const stats = await handle.stat({ bigint: true });
    if (!stats.isFile()) {
      throw new SiteAuthoringError(
        "workspace.not_regular",
        `Workspace file '${relativePath}' is not a regular file.`,
        { field: relativePath },
      );
    }
    if (stats.size > BigInt(maximumBytes)) {
      throw new SiteAuthoringError(
        "workspace.file_too_large",
        `Workspace file '${relativePath}' exceeds ${maximumBytes} bytes.`,
        { field: relativePath },
      );
    }
    const byteLength = Number(stats.size);
    const modifiedMilliseconds = Math.floor(Number(stats.mtimeMs));
    const header = Buffer.allocUnsafe(Math.min(byteLength, STREAM_HEADER_BYTES));
    let total = 0;
    while (total < header.byteLength) {
      const { bytesRead } = await handle.read(header, total, header.byteLength - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    const opened = handle;
    noteStreamOpened(relativePath, byteLength, modifiedMilliseconds, header.subarray(0, total));
    return {
      byteLength,
      modifiedMilliseconds,
      header: header.subarray(0, total),
      // Exactly the size that was inspected. A file that shrinks under the
      // upload fails the signed length check; one that grows would not, since
      // only its first `byteLength` bytes are read, so `verifyUnchanged` is how
      // the caller proves what it sent is still the file on disk.
      stream: () => opened.createReadStream({ start: 0, end: byteLength - 1, autoClose: false }),
      verifyUnchanged: async () => {
        // The held handle catches an in-place append or rewrite; the path is
        // checked too, because an editor that saves by renaming a new file over
        // the old one leaves the handle looking untouched.
        const current = await opened.stat({ bigint: true });
        const onDisk = await lstat(filePath, { bigint: true }).catch(() => undefined);
        if (
          current.size !== stats.size
          || current.mtimeMs !== stats.mtimeMs
          || onDisk === undefined
          || onDisk.ino !== stats.ino
          || onDisk.dev !== stats.dev
        ) {
          throw new SiteAuthoringError(
            "workspace.file_changed",
            `Workspace file '${relativePath}' changed while it was being read, so what was sent is not the file on disk. `
              + "Wait for whatever is writing it to finish and run the command again.",
            { field: relativePath },
          );
        }
      },
      close: async () => {
        await opened.close().catch(() => {});
      },
    };
  } catch (error) {
    await handle?.close().catch(() => {});
    if (error instanceof SiteAuthoringError) throw error;
    if (error && typeof error === "object" && error.code === "ENOENT") {
      noteStreamMissing(relativePath);
      throw new SiteAuthoringError(
        "workspace.file_missing",
        `Workspace file '${relativePath}' does not exist.`,
        { field: relativePath },
      );
    }
    throw new SiteAuthoringError(
      "workspace.unreadable",
      `Could not read workspace file '${relativePath}'.`,
      { field: relativePath },
    );
  }
}

export async function readWorkspaceJson(workspaceDir, relativePath, maximumBytes, parse = JSON.parse) {
  const bytes = await readWorkspaceFile(workspaceDir, relativePath, maximumBytes);
  try {
    return parse(bytes.toString("utf8"));
  } catch (error) {
    if (error instanceof SiteAuthoringError) throw error;
    throw new SiteAuthoringError(
      "workspace.invalid_json",
      `Workspace file '${relativePath}' is not valid JSON.`,
      { field: relativePath },
    );
  }
}

/**
 * Classifies one workspace path so a caller can tell a file from a directory
 * before it tries to read it. `"file"`, `"directory"`, `"missing"`, or
 * `"other"` — a symlink is deliberately *not* resolved and reports as
 * `"other"`, because following one is how a positional argument turns into a
 * read outside the workspace.
 */
export async function inspectWorkspaceEntry(workspaceDir, relativePath) {
  const kind = await classifyWorkspaceEntry(workspaceDir, relativePath);
  noteEntry(relativePath, kind);
  return kind;
}

async function classifyWorkspaceEntry(workspaceDir, relativePath) {
  const target = resolveWorkspacePath(workspaceDir, relativePath);
  // The leaf `lstat` below refuses a linked final component; this refuses a
  // linked one anywhere above it, which is how `media/link/sub` would otherwise
  // classify as a perfectly ordinary directory sitting outside the workspace.
  if (!await requireRealDirectoryChain(workspaceDir, relativePath)) return "missing";
  let stats;
  try {
    stats = await lstat(target);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return "missing";
    throw new SiteAuthoringError(
      "workspace.unreadable",
      `Could not inspect workspace path '${relativePath}'.`,
      { field: relativePath },
    );
  }
  if (stats.isSymbolicLink()) return "other";
  if (stats.isDirectory()) return "directory";
  return stats.isFile() ? "file" : "other";
}

/**
 * Whether one workspace path is a regular file.
 *
 * `false` means one thing only: nothing is there. Every other answer is a
 * refusal, because every caller of this treats `false` as "absent, carry on
 * without it" — and carrying on is wrong for anything that *does* exist but
 * cannot be read as a file.
 *
 * A symlink at the final component is the case that made this matter. The
 * chain check above covers parent segments, but the leaf used to go through
 * `isFile()`, which is false for a link — so a linked media manifest read as
 * absent, `readMediaManifest` minted an empty one, and `media upload` uploaded
 * and confirmed images against the API before the `O_NOFOLLOW` write finally
 * failed, leaving confirmed images recorded nowhere. A linked pull manifest
 * read as absent in `deploy`, which then promoted whatever staging deployment
 * it found rather than the one the workspace recorded. Neither is a state to
 * discover after the network calls.
 *
 * A bare `catch` did the same for `EACCES`, `ELOOP`, and everything else: a
 * manifest that exists but cannot be inspected is not a manifest that is
 * missing.
 */
export async function workspaceFileExists(workspaceDir, relativePath) {
  const exists = await regularFileExists(workspaceDir, relativePath);
  noteExists(relativePath, exists);
  return exists;
}

async function regularFileExists(workspaceDir, relativePath) {
  const filePath = resolveWorkspacePath(workspaceDir, relativePath);
  if (!await requireRealDirectoryChain(workspaceDir, relativePath)) return false;
  let stats;
  try {
    stats = await lstat(filePath);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return false;
    throw new SiteAuthoringError(
      "workspace.unreadable",
      `Could not inspect workspace file '${relativePath}'.`,
      { field: relativePath },
    );
  }
  if (stats.isFile()) return true;
  throw new SiteAuthoringError(
    "workspace.not_regular",
    `Workspace file '${relativePath}' is not a regular file. Nothing outside the workspace is read.`,
    { field: relativePath },
  );
}

/** Atomically writes one workspace file, creating its parent chain and refusing links. */
export async function writeWorkspaceFile(workspaceDir, relativePath, contents, { openDirectory = open, exclusive = false } = {}) {
  const filePath = resolveWorkspacePath(workspaceDir, relativePath);
  const segments = relativePath.split("/");
  await ensureWorkspaceDirectory(workspaceDir, segments.slice(0, -1).join("/"));

  // The write discipline itself lives in `atomicWriteFile`; what stays here is
  // the part that is genuinely about a workspace — the containment above, and
  // the vocabulary a workspace refusal speaks in.
  await atomicWriteFile(filePath, contents, {
    openDirectory,
    exclusive,
    failures: {
      exists: () => new SiteAuthoringError("workspace.file_exists", `Workspace file '${relativePath}' already exists.`, { field: relativePath }),
      inspect: () =>
        new SiteAuthoringError(
          "workspace.unwritable",
          `Could not inspect workspace file '${relativePath}' before writing.`,
          { field: relativePath },
        ),
      notRegular: () =>
        new SiteAuthoringError(
          "workspace.not_regular",
          `Workspace file '${relativePath}' is not a regular file. Nothing outside the workspace is written.`,
          { field: relativePath },
        ),
      write: () =>
        new SiteAuthoringError(
          "workspace.unwritable",
          `Could not write workspace file '${relativePath}'.`,
          { field: relativePath },
        ),
    },
  });
  noteFileWritten(relativePath, contents);
  return relativePath;
}

export async function writeWorkspaceJson(workspaceDir, relativePath, value, options) {
  return await writeWorkspaceFile(workspaceDir, relativePath, `${JSON.stringify(value, undefined, 2)}\n`, options);
}

/**
 * Removes one internal workspace file, refusing a link anywhere on the way to
 * it exactly as a read would. Returns whether anything was there.
 *
 * Internal state is removed this way as a matter of course. An authored source
 * is the author's, so the one caller that removes it, `pages delete`, does so
 * only for the page the author just asked to delete.
 */
export async function deleteWorkspaceFile(workspaceDir, relativePath) {
  if (!await regularFileExists(workspaceDir, relativePath)) return false;
  try {
    await unlink(resolveWorkspacePath(workspaceDir, relativePath));
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return false;
    throw new SiteAuthoringError(
      "workspace.unwritable",
      `Could not remove workspace file '${relativePath}'.`,
      { field: relativePath },
    );
  }
  noteFileDeleted(relativePath);
  return true;
}

/** Whether the workspace has this directory (a link or a file in its place is refused, as everywhere). */
export async function workspaceDirectoryExists(workspaceDir, relativePath) {
  return await requireRealDirectoryChain(workspaceDir, relativePath, { includeLeaf: true });
}

/**
 * The manifest's retired generated sources by file: the entries a push and the context-usage reader both set aside.
 * An entry needs a string `file` and `path`, so one predicate decides what is retired everywhere.
 */
export function retiredSourcesByFile(manifest) {
  return new Map(
    (Array.isArray(manifest?.retiredGeneratedSources) ? manifest.retiredGeneratedSources : [])
      .filter((entry) => typeof entry?.file === "string" && typeof entry?.path === "string")
      .map((entry) => [entry.file, entry]),
  );
}

/**
 * Collects the workspace files a push verb should consider, in a stable sorted
 * order so two runs of the same workspace produce the same request sequence.
 *
 * What is skipped, and what is refused, is the whole contract here:
 *
 * - **Skipped silently:** dot-entries, non-conforming *directories*, and
 *   anything that is neither a regular file nor a directory. None of these is
 *   authored content a caller expects to publish.
 * - **Refused by name:** a *file* that matches the extension filter but whose
 *   name is not `[A-Za-z0-9][A-Za-z0-9._-]*`. `pages/Hero Draft.md` is a page
 *   someone wrote and expects to see published; dropping it would let the push
 *   report success with a page quietly missing, which is precisely the silent
 *   narrowing this CLI exists to prevent.
 * - **Refused on overrun:** more matching files than the bound allows.
 *
 * Symlinks are never followed, at either end of the walk. The root is checked
 * *including its last segment* — a linked `pages` is exactly the case that made
 * this a real hole, and `readdir` would have followed it silently — and inside
 * the walk a symlink entry reports neither `isDirectory()` nor `isFile()`, so
 * it is never queued and never collected.
 */
export async function walkWorkspaceFiles(
  workspaceDir,
  relativeRoot,
  extensions,
  { segmentPattern = SAFE_SEGMENT, segmentDescription = "letters, digits, '.', '_', and '-'" } = {},
) {
  const filter = `${extensions.join(",")}|${segmentPattern}`;
  const rootPath = resolveWorkspacePath(workspaceDir, relativeRoot);
  if (!await requireRealDirectoryChain(workspaceDir, relativeRoot, { includeLeaf: true })) {
    noteWalk(relativeRoot, filter, []);
    return [];
  }
  const collected = [];
  const queue = [{ directory: rootPath, relative: relativeRoot, depth: 0 }];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= WORKSPACE_LIMITS.directoryDepth) continue;
    let entries;
    try {
      entries = await readdir(current.directory, { withFileTypes: true });
    } catch (error) {
      if (error && typeof error === "object" && error.code === "ENOENT") continue;
      throw new SiteAuthoringError("workspace.unreadable", "Could not read a workspace directory.");
    }
    for (const entry of [...entries].sort((left, right) => (left.name < right.name ? -1 : 1))) {
      if (entry.name.startsWith(".")) continue;
      const relative = `${current.relative}/${entry.name}`;
      const conforming = segmentPattern.test(entry.name);
      if (entry.isDirectory()) {
        if (!conforming) continue;
        queue.push({ directory: path.join(current.directory, entry.name), relative, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (extensions.some((extension) => entry.name.toLowerCase().endsWith(extension))) {
        // A file the caller plainly meant to publish — right directory, right
        // extension — but whose name this package cannot carry. Skipping it
        // would be exactly the silent narrowing this CLI exists to prevent: the
        // push would report success having quietly left one page behind.
        if (!conforming) {
          throw new SiteAuthoringError(
            "workspace.name_unsupported",
            `Workspace file '${relative}' has an unsupported name. Names must match `
              + `the allowed workspace grammar — start with a letter or digit, and use only ${segmentDescription}.`,
            { field: relative },
          );
        }
        if (collected.length >= WORKSPACE_LIMITS.files) {
          throw new SiteAuthoringError(
            "workspace.too_many_files",
            `The workspace holds more than ${WORKSPACE_LIMITS.files} files under '${relativeRoot}'.`,
            { field: relativeRoot },
          );
        }
        collected.push(relative);
      }
    }
  }
  collected.sort();
  noteWalk(relativeRoot, filter, collected);
  return collected;
}

/**
 * Normalizes a site page path the way `SystemPagePaths.Normalize` does, so the
 * CLI's idea of "the home page" and the server's are the same string. The
 * documented homepage spelling `/` normalizes to the manifest's empty root
 * path here; every path-addressed verb resolves selectors through this one
 * helper, so that spelling reaches the site root everywhere.
 */
export function normalizePagePath(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/^\/+/u, "").replace(/\/+$/u, "");
  if (
    Buffer.byteLength(trimmed, "utf8") > WORKSPACE_LIMITS.pagePathBytes
    || hasAsciiControl(trimmed)
    || trimmed.includes("\\")
    || trimmed.split("/").some((segment) => segment === "." || segment === ".." || (trimmed !== "" && segment === ""))
  ) {
    return undefined;
  }
  return trimmed;
}

/**
 * A page path as results show it: the home page is '/', everything else as
 * stored. The manifest and the wire keep the empty root path.
 */
export function displayPagePath(value) {
  return (normalizePagePath(value) ?? value) || "/";
}

/**
 * Chooses the workspace file name for a pulled page. The server's path is
 * preferred because it is what an author recognizes, but it is server data
 * reaching a filesystem, so anything that is not plainly safe falls back to the
 * page id. The manifest — not the file name — remains the authority on which
 * page a file is.
 */
export function workspaceFileNameForPage(pagePath, pageId) {
  const normalized = normalizePagePath(pagePath);
  if (normalized === "") return "index";
  const segments = normalized === undefined ? [] : normalized.split("/");
  if (
    segments.length > 0
    && segments.length < WORKSPACE_LIMITS.directoryDepth - 1
    && segments.every((segment) => SAFE_SEGMENT.test(segment))
  ) {
    return segments.join("/");
  }
  return SAFE_SEGMENT.test(pageId ?? "") ? pageId : "page";
}

function requireManifestObject(value, code, description, fileName) {
  if (value === null || Array.isArray(value) || typeof value !== "object") {
    throw new SiteAuthoringError(code, `The ${description} in '${fileName}' is malformed.`, { field: fileName });
  }
  return value;
}

/** Workspace data reaching a diagnostic: bounded before it is interpolated. */
function describeStoredSite(value) {
  if (typeof value !== "string" || value === "") return "no site";
  return `site ${value.slice(0, 64)}`;
}

/**
 * Binds a workspace file to the site the current configuration and credential
 * name.
 *
 * A workspace is a directory of files, and nothing about it says which site it
 * came from except this. Point the configuration — or the key — at a second
 * site and every page id, resource id, and image id in the manifest still reads
 * as valid: `pages push` would plan site A's content onto site B, and the stale
 * image ids would fail only once phase two was already writing. So the binding
 * is checked before any planning and before any request.
 *
 * A file with no `siteId` at all is refused the same way. It can only be a
 * workspace from before this check existed, and the package is in-repo and
 * unreleased — a re-pull costs nothing, and guessing that an unbound manifest
 * "is probably this site" is the exact assumption that makes the failure
 * silent.
 */
function requireManifestSite(parsed, expectedSiteId, fileName) {
  if (typeof expectedSiteId !== "string" || expectedSiteId === "") {
    throw new SiteAuthoringError(
      "workspace.manifest_site_unknown",
      `Reading '${fileName}' requires the site it must belong to.`,
      { field: fileName },
    );
  }
  if (parsed.siteId !== expectedSiteId) {
    throw new SiteAuthoringError(
      "workspace.manifest_site_mismatch",
      `'${fileName}' records ${describeStoredSite(parsed.siteId)}, but this configuration targets site `
        + `${expectedSiteId}. Run 'taproot-site pull' into a workspace of its own for this site.`,
      { field: fileName },
    );
  }
  return parsed;
}

/**
 * What a workspace's pull manifest says about the site it belongs to, as one of
 * four distinct states rather than a site id that may or may not be there:
 *
 * - `"absent"`    — no manifest. A workspace nobody has pulled into yet.
 * - `"unreadable"` — a manifest that is not parseable JSON, or not an object.
 * - `"unbound"`   — a manifest object that records no `siteId`.
 * - `"bound"`     — a manifest naming the site in `siteId`.
 *
 * The states matter because each carries a different obligation for the
 * caller, and collapsing them to `undefined` hid that. `"bound"` is compared
 * with the target site. `"unreadable"` and `"unbound"` cannot establish
 * ownership — a truncated write leaves the first, a pre-binding pull left the
 * second — and must be refused: proceeding rewrites the file with a new site
 * id while the previous site's page sources survive beside it, and the next
 * `pages push` then reads a manifest that agrees with itself, finds no
 * entries for those files, and creates the first site's bodies as new pages
 * on the second. `"absent"` alone is not proof of a fresh workspace either —
 * a crash between the page writes and the manifest write produces it — so
 * `pull` accepts it only after separately checking that no page sources exist
 * and that every site-bound artifact present identifies the current site.
 */
export async function inspectArtifactSiteBinding(workspaceDir, relativePath) {
  if (!await workspaceFileExists(workspaceDir, relativePath)) return { state: "absent" };
  let parsed;
  try {
    parsed = await readWorkspaceJson(workspaceDir, relativePath, WORKSPACE_LIMITS.manifestBytes);
  } catch {
    return { state: "unreadable" };
  }
  if (parsed === null || Array.isArray(parsed) || typeof parsed !== "object") return { state: "unreadable" };
  return typeof parsed.siteId === "string" && parsed.siteId !== ""
    ? { state: "bound", siteId: parsed.siteId }
    : { state: "unbound" };
}

/** The pull manifest's own binding — the site a workspace was last pulled from. */
export async function inspectManifestSiteBinding(workspaceDir) {
  return await inspectArtifactSiteBinding(workspaceDir, MANIFEST_FILE_NAME);
}

/**
 * Reads the pull manifest. A push against a workspace that was never pulled is
 * refused rather than guessed at: without the manifest the CLI cannot tell a
 * new page from an edit of an existing one, and guessing wrong either
 * duplicates a page or overwrites the wrong one.
 */
export async function readManifest(workspaceDir, expectedSiteId, { required = true } = {}) {
  if (!await workspaceFileExists(workspaceDir, MANIFEST_FILE_NAME)) {
    if (!required) return undefined;
    throw new SiteAuthoringError(
      "workspace.manifest_missing",
      `No ${MANIFEST_FILE_NAME} was found in the workspace. Run 'taproot-site pull' before pushing.`,
      { field: MANIFEST_FILE_NAME },
    );
  }
  const parsed = requireManifestObject(
    await readWorkspaceJson(workspaceDir, MANIFEST_FILE_NAME, WORKSPACE_LIMITS.manifestBytes),
    "workspace.manifest_invalid",
    "manifest",
    MANIFEST_FILE_NAME,
  );
  // Before the version and the shape: a manifest for another site is the wrong
  // file entirely, and saying so is more use than complaining about its
  // contents. A mismatch refuses even when the manifest was optional.
  requireManifestSite(parsed, expectedSiteId, MANIFEST_FILE_NAME);
  if (parsed.manifestVersion !== MANIFEST_VERSION) {
    throw new SiteAuthoringError(
      "workspace.manifest_version",
      `${MANIFEST_FILE_NAME} declares an unsupported manifestVersion. Keep a copy of your local edits, run `
        + "'taproot-site pull' again and reapply them. With Design access only, run "
        + "'taproot-site pull --settings-only' in a new folder.",
      { field: "manifestVersion" },
    );
  }
  if (!Array.isArray(parsed.pages)) {
    throw new SiteAuthoringError(
      "workspace.manifest_invalid",
      `${MANIFEST_FILE_NAME} does not record a page list. Run 'taproot-site pull' again.`,
      { field: "pages" },
    );
  }
  return parsed;
}

export function serializeManifest(manifest) {
  const contents = `${JSON.stringify(manifest, undefined, 2)}\n`;
  if (Buffer.byteLength(contents, "utf8") > WORKSPACE_LIMITS.manifestBytes) {
    throw new SiteAuthoringError(
      "workspace.file_too_large",
      `The pull manifest would exceed ${WORKSPACE_LIMITS.manifestBytes} bytes.`,
      { field: MANIFEST_FILE_NAME },
    );
  }
  return contents;
}

export async function writeManifest(workspaceDir, manifest) {
  return await writeWorkspaceFile(workspaceDir, MANIFEST_FILE_NAME, serializeManifest(manifest));
}

/**
 * The media manifest is separate from the pull manifest on purpose: uploading
 * media is legitimate in a workspace that has never been pulled, and folding it
 * into the pull manifest would make `media upload` mint a manifest that
 * `pages push` would then read as proof of a pull that never happened.
 */
export async function readMediaManifest(workspaceDir, expectedSiteId) {
  if (!await workspaceFileExists(workspaceDir, MEDIA_MANIFEST_FILE_NAME)) {
    if (typeof expectedSiteId !== "string" || expectedSiteId === "") {
      throw new SiteAuthoringError(
        "workspace.manifest_site_unknown",
        `Reading '${MEDIA_MANIFEST_FILE_NAME}' requires the site it must belong to.`,
        { field: MEDIA_MANIFEST_FILE_NAME },
      );
    }
    return { mediaManifestVersion: MEDIA_MANIFEST_VERSION, siteId: expectedSiteId, media: {}, videos: {} };
  }
  const parsed = requireManifestObject(
    await readWorkspaceJson(workspaceDir, MEDIA_MANIFEST_FILE_NAME, WORKSPACE_LIMITS.manifestBytes),
    "workspace.media_manifest_invalid",
    "media manifest",
    MEDIA_MANIFEST_FILE_NAME,
  );
  // Image ids are site-scoped, so a media manifest from another site resolves
  // every reference to something this site cannot deliver — and only finds out
  // once `pages push` is already writing pages.
  requireManifestSite(parsed, expectedSiteId, MEDIA_MANIFEST_FILE_NAME);
  if (parsed.mediaManifestVersion !== MEDIA_MANIFEST_VERSION) {
    throw new SiteAuthoringError(
      "workspace.media_manifest_version",
      `${MEDIA_MANIFEST_FILE_NAME} declares an unsupported mediaManifestVersion. `
        + "Run 'taproot-site media upload' again to rewrite it.",
      { field: "mediaManifestVersion" },
    );
  }
  return {
    mediaManifestVersion: MEDIA_MANIFEST_VERSION,
    siteId: expectedSiteId,
    media: requireManifestObject(
      parsed.media ?? {},
      "workspace.media_manifest_invalid",
      "media map",
      MEDIA_MANIFEST_FILE_NAME,
    ),
    // Videos uploaded from this workspace, by file: absent in a manifest
    // written before video upload, which reads as none.
    videos: requireManifestObject(
      parsed.videos ?? {},
      "workspace.media_manifest_invalid",
      "video map",
      MEDIA_MANIFEST_FILE_NAME,
    ),
  };
}

/**
 * The candidate keys a Markdown image reference could match in the media
 * manifest. Authors write `./media/hero.png`, `media/hero.png`, or
 * `/media/hero.png` for the same file, and a resolver that accepted only one
 * spelling would refuse content that is plainly correct.
 */
export function mediaReferenceCandidates(reference) {
  if (typeof reference !== "string" || reference === "") return [];
  const withoutQuery = reference.split("#")[0].split("?")[0];
  const stripped = withoutQuery.replace(/^\.\//u, "").replace(/^\/+/u, "");
  const candidates = new Set([reference, withoutQuery, stripped]);
  if (!stripped.includes("/")) candidates.add(`media/${stripped}`);
  return [...candidates];
}

export function workspaceImageFromReference(mediaManifest, reference) {
  for (const candidate of mediaReferenceCandidates(reference)) {
    const entry = mediaManifest?.media?.[candidate];
    if (entry !== null && typeof entry === "object" && typeof entry.imageId === "string" && entry.imageId !== "") {
      return entry;
    }
  }
  return undefined;
}

/** The alt text a media record keeps when its file is uploaded again: the author's own, or none. */
export function recordedAlt(entry) {
  return typeof entry?.alt === "string" ? entry.alt : "";
}

export async function writeMediaManifest(workspaceDir, mediaManifest) {
  return await writeWorkspaceJson(workspaceDir, MEDIA_MANIFEST_FILE_NAME, mediaManifest);
}
