import { createHash } from "node:crypto";
import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import path from "node:path";

import { readBreadcrumbArtworkSettings } from "./appearance-contract.js";
import { ARTWORK_LIBRARY_FIELD, parseArtworkLibrary } from "./_shared/artwork.js";
import { authoredTagSlug } from "./_shared/authored-tag-names.js";
import { loadSiteConfig } from "./config.js";
import { isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { FIXTURE_CONTRACT_VERSION, FIXTURE_MANIFEST_FILE_NAME } from "./fixture-contract.js";
import { appearanceManifestEntry, footerManifestEntry } from "./footer-workspace.js";
import { formFileName } from "./forms-contract.js";
import { formsManifestEntry, readWorkspaceForms } from "./forms-workspace.js";
import {
  SETTINGS_GROUPS,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./settings-catalog.js";
import { tagDestinationEntries } from "./tag-destination-warnings.js";
import { validateWorkspacePageSource } from "./verbs/pages-push.js";
import { validateThemeWorkspace } from "./verbs/theme-push.js";
import {
  MANIFEST_FILE_NAME,
  MANIFEST_VERSION,
  PAGE_WORKSPACE_MODE_EDITABLE,
  normalizePagePath,
  PAGE_WORKSPACE_MODE_METADATA_ONLY,
  readManifest,
  readMediaManifest,
  readWorkspaceJson,
  WORKSPACE_LIMITS,
  workspaceFileExists,
  writeWorkspaceJson,
} from "./workspace.js";

function refuse(message, field = "fixturePath") {
  throw new SiteAuthoringError("fixture.init_invalid", message, { field });
}

async function exportFixtureArtwork(workspaceDir, settingsType, settings, exported, mediaManifest) {
  // The fixture carries no workspace files, so a `{ file }` library entry leaves as the stored `{ svg }` or
  // `{ imageId }` form. An id is then remapped and declared like any other image setting (TR01479).
  if (
    settingsType === SETTINGS_TYPE_TAPROOT_STYLES && exported[ARTWORK_LIBRARY_FIELD] !== null
    && typeof exported[ARTWORK_LIBRARY_FIELD] === "object"
  ) {
    exported[ARTWORK_LIBRARY_FIELD] =
      (await readBreadcrumbArtworkSettings(workspaceDir, settings, { mediaManifest }))[ARTWORK_LIBRARY_FIELD];
  }
  // A serialized library is read into entries, so `sanitize` collects its raster ids like the object form.
  if (typeof exported[ARTWORK_LIBRARY_FIELD] === "string" && exported[ARTWORK_LIBRARY_FIELD] !== "") {
    const parsed = parseArtworkLibrary(exported[ARTWORK_LIBRARY_FIELD]);
    if (parsed.ok) exported[ARTWORK_LIBRARY_FIELD] = parsed.library;
  }
}

/** Export only authored fixture inputs, never credentials, internal state or deployment receipts. */
export async function initializeFixture(invocation, validate) {
  const cwd = await realpath(invocation.cwd ?? process.cwd());
  let workspaceDir = cwd;
  let siteId;
  if (invocation.configPath !== undefined || !await workspaceFileExists(cwd, MANIFEST_FILE_NAME)) {
    const config = await loadSiteConfig({ cwd, configPath: invocation.configPath });
    workspaceDir = config.workspaceDir;
    siteId = config.siteId;
  } else {
    siteId = (await readWorkspaceJson(cwd, MANIFEST_FILE_NAME, WORKSPACE_LIMITS.manifestBytes)).siteId;
  }
  if (!isCanonicalUuid(siteId)) refuse("The source workspace must have a canonical site identity.", "siteId");
  const source = await readManifest(workspaceDir, siteId);
  if (source.manifestVersion !== MANIFEST_VERSION || source.pagesTruncated || source.settingsSkipped?.length) {
    refuse("A complete current pull is required before fixture initialization. Run 'taproot-site pull'.");
  }
  // A managed Docs site's workspace holds settings only (TR00790); the fixture
  // contract binds pages and navigation, which that site never has.
  if (source.authoringSurface !== undefined) {
    refuse("Offline fixtures describe standard sites; a Docs site's workspace holds its settings only.");
  }
  if (typeof invocation.fixturePath !== "string" || !invocation.fixturePath.trim()) {
    refuse("Choose a new fixture directory.");
  }
  const destination = path.resolve(cwd, invocation.fixturePath);
  const sourceRoot = await realpath(workspaceDir);
  if (destination === sourceRoot || destination.startsWith(`${sourceRoot}${path.sep}`)) {
    refuse("Choose a fixture destination outside the source workspace.");
  }
  const parent = path.dirname(destination);
  if (await realpath(parent).catch(() => undefined) !== parent) {
    refuse("The destination parent must exist and contain no symlinks.");
  }
  if (
    await lstat(destination).then(() => true, (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    })
  ) refuse("The fixture destination already exists; choose a new directory.");

  const identities = new Map();
  const imageIds = new Set();
  const videoIds = new Set();
  const origins = new Map();
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/giu;
  function identity(value) {
    const key = value.toLowerCase();
    if (!identities.has(key)) {
      const n = identities.size + 1;
      identities.set(key, `f0000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`);
    }
    return identities.get(key);
  }
  function text(value) {
    return value.replace(uuid, identity).replace(/https?:\/\/[^\s<>"'\\)]+/giu, (value) => {
      let url;
      try {
        url = new URL(value);
      } catch {
        return "https://origin.example.test/";
      }
      if (!origins.has(url.origin)) origins.set(url.origin, `https://origin-${origins.size + 1}.example.test`);
      // Query, fragment and userinfo may carry delivery signatures or handoffs.
      return origins.get(url.origin) + url.pathname;
    });
  }
  function sanitize(value, depth = 0) {
    if (depth > 100) refuse("The source exceeds the fixture nesting bound.");
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map((child) => sanitize(child, depth + 1));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (key === "componentData" && typeof child === "string") {
          return [key, JSON.stringify(sanitize(JSON.parse(child), depth + 1))];
        }
        const result = sanitize(child, depth + 1);
        if (/(?:imageId|logoId|canvasImageId|faviconId)$/iu.test(key) && isCanonicalUuid(result)) imageIds.add(result);
        if (key === "videoId" && isCanonicalUuid(result)) videoIds.add(result);
        return [key, result];
      }),
    );
  }
  const fixtureSiteId = identity(siteId);
  const documents = new Map();
  let totalBytes = 0;
  function add(file, value) {
    totalBytes += Buffer.byteLength(JSON.stringify(value), "utf8");
    if (totalBytes > WORKSPACE_LIMITS.pulledBodyBytes) refuse("The fixture exceeds the 64 MiB export bound.");
    documents.set(file, value);
  }
  const pages = [];
  const mediaManifest = await readMediaManifest(workspaceDir, siteId);
  for (const entry of source.pages) {
    if (entry.workspaceMode !== PAGE_WORKSPACE_MODE_EDITABLE) continue;
    if (!isCanonicalUuid(entry.pageId) || !isCanonicalUuid(entry.resourceId)) {
      refuse("A source page identity is invalid.", "pages");
    }
    const page = await validateWorkspacePageSource({
      workspaceDir,
      file: entry.file,
      manifestEntry: entry,
      mediaManifest,
      content: invocation.content,
    });
    const file = `pages/page-${pages.length + 1}.pm.json`;
    pages.push(sanitize({
      pageId: entry.pageId,
      resourceId: entry.resourceId,
      path: page.pagePath,
      title: page.title,
      description: page.declaredDescription ?? "",
      status: entry.status,
      templateType: entry.templateType,
      hasDraft: entry.hasDraft,
      isGenerated: entry.isGenerated === true,
      file,
      sourceFormat: "prosemirror",
      workspaceMode: "editable",
      // What a generated page is, which its identity check needs offline.
      ...(entry.generated !== null && typeof entry.generated === "object" && !Array.isArray(entry.generated)
        ? { generated: entry.generated }
        : {}),
    }));
    add(file, sanitize(page.document));
  }
  const settings = [];
  const appearanceDocuments = {};
  for (const group of SETTINGS_GROUPS) {
    const file = `settings/${group.file}`;
    const original = await readWorkspaceJson(workspaceDir, file, WORKSPACE_LIMITS.settingsBytes);
    if (original.entityId !== siteId || original.settingsType !== group.settingsType) {
      refuse("A settings document belongs to a different site or group.", file);
    }
    const exported = Object.fromEntries(
      group.fields.filter((field) => Object.hasOwn(original.settings, field.name))
        .map((field) => [field.name, original.settings[field.name]]),
    );
    await exportFixtureArtwork(workspaceDir, group.settingsType, original.settings, exported, mediaManifest);
    const document = sanitize({
      entityId: original.entityId,
      settingsType: original.settingsType,
      settings: exported,
    });
    add(file, document);
    settings.push({ settingsType: group.settingsType, file, entityId: document.entityId });
    appearanceDocuments[group.settingsType] = document.settings;
  }
  await validateThemeWorkspace(
    workspaceDir,
    siteId,
    new Set(
      [...identities].filter(([, mapped]) => imageIds.has(mapped)).map(([original]) => original),
    ),
    undefined,
    { fixtureExport: true, mediaManifest },
  );
  for (
    const [file, limit] of [["nav.json", WORKSPACE_LIMITS.navigationBytes], [
      "redirects.json",
      WORKSPACE_LIMITS.redirectsBytes,
    ]]
  ) {
    const original = await readWorkspaceJson(workspaceDir, file, limit);
    if (original.siteId !== siteId) refuse("A source document belongs to a different site.", file);
    add(
      file,
      sanitize(
        file === "nav.json"
          ? { siteId: original.siteId, navItems: original.navItems }
          : { siteId: original.siteId, revision: original.revision, entries: original.entries },
      ),
    );
  }
  // Navigation, footer and badges can link a page whose source the fixture
  // does not have. Keep its remapped metadata so the links still resolve.
  const editablePageCount = pages.length;
  const publishing = appearanceDocuments[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES];
  const linkedResourceIds = new Set(tagDestinationEntries(publishing).map(({ resourceId }) => resourceId));
  (function collect(value) {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if ((key === "resourceId" || key === "pageResourceId") && typeof child === "string") {
          linkedResourceIds.add(child);
        } else collect(child);
      }
    }
  })([...documents.values()]);
  for (const entry of source.pages) {
    if (entry.workspaceMode !== PAGE_WORKSPACE_MODE_METADATA_ONLY) continue;
    if (!isCanonicalUuid(entry.pageId) || !isCanonicalUuid(entry.resourceId)) continue;
    if (!linkedResourceIds.has(identity(entry.resourceId))) continue;
    const linkedPath = normalizePagePath(entry.path);
    if (linkedPath === undefined || linkedPath === "") {
      refuse(
        `A page that is linked to has no usable path of its own (${JSON.stringify(entry.path ?? null)}); pull again.`,
        "pages",
      );
    }
    pages.push(sanitize({
      pageId: entry.pageId,
      resourceId: entry.resourceId,
      path: linkedPath,
      title: typeof entry.title === "string" ? entry.title : "",
      status: entry.status,
      templateType: entry.templateType,
      hasDraft: entry.hasDraft === true,
      isGenerated: entry.isGenerated === true,
      workspaceMode: PAGE_WORKSPACE_MODE_METADATA_ONLY,
    }));
  }
  const exportedPageIds = new Set(pages.map(page => page.resourceId));
  let omittedDestinations = 0;
  for (const { setting, name, resourceId } of tagDestinationEntries(publishing)) {
    if (exportedPageIds.has(resourceId)) continue;
    const saved = source.presentation?.[setting]?.[authoredTagSlug(name)];
    if (isCanonicalUuid(saved) && identity(saved) === resourceId) {
      delete publishing[setting][name];
      omittedDestinations += 1;
    }
  }
  if (omittedDestinations > 0) {
    invocation.onProgress?.(`Fixture export omitted ${omittedDestinations} saved badge destination(s) whose pages are absent.`);
  }
  const redirects = documents.get("redirects.json");
  // A fixture hash is a local placeholder, not authority to mutate the original site.
  const revision = createHash("sha256").update(JSON.stringify(redirects.entries)).digest("hex");
  if (Object.hasOwn(redirects, "revision")) redirects.revision = revision;
  // Forms are optional in a workspace. The ones the pull manifest recorded are
  // carried through the same sanitizer as every other document, so a consent
  // text that links somewhere never leaves a real origin in a shared fixture.
  const formItems = Object.keys(source.forms?.items ?? {}).sort();
  const forms = formItems.length === 0 ? [] : await readWorkspaceForms(workspaceDir, formItems);
  for (const form of forms) add(formFileName(form.key), sanitize(form.document));
  const formsManifest = forms.length === 0
    ? undefined
    : formsManifestEntry(forms.map((form) => [form.key, {
      id: identity(source.forms.items[form.key].id),
      version: source.forms.items[form.key].version,
    }]));
  const footer = footerManifestEntry(publishing.footerSettings);
  const appearance = appearanceManifestEntry(appearanceDocuments);
  for (const id of [...footer.imageIds, ...appearance.imageIds]) imageIds.add(id);
  add(FIXTURE_MANIFEST_FILE_NAME, {
    manifestVersion: MANIFEST_VERSION,
    siteId: fixtureSiteId,
    pages,
    pagesTruncated: false,
    navigation: { file: "nav.json", items: source.navigation?.items },
    redirects: { file: "redirects.json", revision, entries: redirects.entries?.length },
    settings,
    settingsSkipped: [],
    appearance,
    footer,
    ...(formsManifest === undefined ? {} : { forms: formsManifest }),
    fixture: {
      contractVersion: FIXTURE_CONTRACT_VERSION,
      imageIds: [...imageIds].sort(),
      ...(videoIds.size > 0 ? { videoIds: [...videoIds].sort() } : {}),
      deliveryOrigins: [...origins.values()],
    },
  });

  // mkdir is exclusive even if another process wins the path after the earlier inspection.
  try {
    await mkdir(destination, { mode: 0o700 });
  } catch {
    refuse("The fixture destination could not be created exclusively.");
  }
  try {
    for (const [file, value] of documents) await writeWorkspaceJson(destination, file, value);
    const result = await validate({ ...invocation, init: false, cwd, fixturePath: destination });
    invocation.onProgress?.(
      `Initialized a sanitized fixture with ${editablePageCount} editable page(s)`
        + `${pages.length > editablePageCount ? ` and ${pages.length - editablePageCount} linked page(s)` : ""}.`,
    );
    return {
      ...result,
      initialized: {
        directory: destination,
        pages: editablePageCount,
        linkedPages: pages.length - editablePageCount,
        skippedPages: source.pages.length - pages.length,
      },
    };
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
}
