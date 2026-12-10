import {
  NAV_ITEM_KIND_EXTERNAL_URL,
  NAV_ITEM_KIND_GROUP_HEADER,
  NAV_ITEM_KIND_PAGE,
  PAGE_STATUS_APPROVED,
  PAGE_STATUS_PUBLISHED,
} from "./api.js";
import { resolveBrandColors, resolveBrandColorSourceFields, resolveBrandColorToken, resolveFooterBrandColors } from "./brand-color.js";
import { chromeFeatures } from "./chrome-features.js";
import { isCanonicalUuid, sanitizeDiagnostic } from "./errors.js";
import { validateFooterDocument } from "./footer-contract.js";
import { resolveFooterLogoPairs } from "./footer-branding.js";
import { resolveHeaderLogoPairs } from "./header-presentation.js";
import { logoInputsFromSettings } from "./logo-inputs.js";
import { capSkippedLinks } from "./report-caps.js";
import { resolveNavigationItems } from "./site-navigation-groups.js";
import { sharedDeclaredThemeContextNames } from "./theme-contexts.js";
import { validateNavigationWorkspaceDocument } from "./verbs/nav-push.js";
import { NAVIGATION_FILE_NAME, normalizePagePath, readWorkspaceJson, WORKSPACE_LIMITS } from "./workspace.js";

export const CHROME_NAVIGATION_UNAVAILABLE_MESSAGE =
  "Navigation contrast was not checked because navigation information was unavailable.";

// Staging links approved pages as well as published ones, so the check does too.
export const CHROME_OFFLINE_PAGE_LIMITATION =
  "navigation or footer page-link contrast for destinations the page inventory cannot resolve to a path "
  + "(approved and published pages count as links; draft pages are reported in skippedNavigationLinks)";

export const SKIPPED_LINK_REASONS = Object.freeze(["draft_page", "missing_page", "unknown_path"]);
const MAXIMUM_SKIPPED_LABEL = 80;
const LINKED_PAGE_STATUSES = new Set([PAGE_STATUS_PUBLISHED, PAGE_STATUS_APPROVED]);
const NAVIGATION_KINDS = {
  page: NAV_ITEM_KIND_PAGE,
  externalUrl: NAV_ITEM_KIND_EXTERNAL_URL,
  groupHeader: NAV_ITEM_KIND_GROUP_HEADER,
};

export const CHROME_REPORT_NAME_RULE = "theme.chrome_report_name";

// The workspace has no eligibility projection until TR01385.
export function selectNameReportEligibility({ saved, current, manifest }) {
  return undefined;
}

function isSettingsOnly(resources) {
  return resources.settingsOnly === true || resources.manifest?.settingsOnly === true || resources.manifest?.authoringSurface !== undefined;
}

/** Take optional workspace evidence while the caller still owns its read snapshot. */
export async function captureChromeResources(resources) {
  if (resources.workspaceDir === undefined || isSettingsOnly(resources) || Object.hasOwn(resources, "navigation")) return resources;
  const { siteId, workspaceDir } = resources;
  try {
    const parsed = await readWorkspaceJson(workspaceDir, NAVIGATION_FILE_NAME, WORKSPACE_LIMITS.navigationBytes);
    // Shape only: a page target the manifest lacks is reported as a skipped link, not as missing navigation.
    const navigation = validateNavigationWorkspaceDocument(parsed, siteId);
    return { ...resources, navigation };
  } catch {
    return { ...resources, navigation: undefined };
  }
}

/**
 * The entries a published site links: a canonical page and resource id and a linked status. `path` is the
 * normalized path without slashes ("" for the home page). Chrome checks and delivery routes both read this list
 * (TR01420), so a never-saved entry is neither a link target nor a route to fetch.
 */
export function linkedPageEntries(pages) {
  const linked = [];
  for (const page of pages ?? []) {
    if (!isCanonicalUuid(page?.resourceId) || !isCanonicalUuid(page?.pageId) || !LINKED_PAGE_STATUSES.has(page.status)) continue;
    const path = normalizePagePath(page.path);
    if (path !== undefined) linked.push({ resourceId: page.resourceId, path, templateType: page.templateType });
  }
  return linked;
}

/**
 * Saved entries a published site does not link: a canonical page and resource id, but a status other than published
 * or approved (a draft or other unapproved page). Entries with no saved page id are not pages yet and are left out.
 */
export function unlinkedSavedPageEntries(pages) {
  const unlinked = [];
  for (const page of pages ?? []) {
    if (!isCanonicalUuid(page?.resourceId) || !isCanonicalUuid(page?.pageId) || LINKED_PAGE_STATUSES.has(page.status)) continue;
    const path = normalizePagePath(page.path);
    if (path !== undefined) unlinked.push({ path: sanitizeDiagnostic(path === "" ? "/" : `/${path}/`, "(unprintable path)"), status: page.status });
  }
  return unlinked;
}

/**
 * What the pages known to the caller can link to. `pages` are manifest entries or site summaries;
 * `complete` says no page is missing from the list. `knownPaths` covers every entry, drafts included,
 * so a skipped link can say where its page lives.
 */
export function pageLinkInventory(pages, complete) {
  const statuses = new Map();
  const knownPaths = new Map();
  for (const page of pages ?? []) {
    if (!isCanonicalUuid(page?.resourceId)) continue;
    const path = normalizePagePath(page.path);
    if (path !== undefined) knownPaths.set(page.resourceId, `/${path}`);
    // A pending entry that kept a resourceId after losing its pageId is not a page the site has.
    if (isCanonicalUuid(page.pageId)) statuses.set(page.resourceId, page.status);
  }
  const paths = new Map(linkedPageEntries(pages).map(({ resourceId, path }) => [resourceId, `/${path}`]));
  return { paths, statuses, knownPaths, complete };
}

function skippedReason(inventory, resourceId) {
  const status = inventory.statuses.get(resourceId);
  const [draft, missing, unknown] = SKIPPED_LINK_REASONS;
  if (status === undefined) return inventory.complete ? missing : unknown;
  return LINKED_PAGE_STATUSES.has(status) ? unknown : draft;
}

function* navigationPageItems(items) {
  for (const item of items ?? []) {
    if (item.kind === NAV_ITEM_KIND_PAGE) yield { label: item.title, resourceId: item.resourceId, url: item.url };
    yield* navigationPageItems(item.children);
  }
}

function* footerPageTargets(node) {
  if (node === null || typeof node !== "object") return;
  // An inline link is a rich-text run, and its words are its label (TR01437).
  if (typeof node.link?.pageResourceId === "string") {
    yield { label: node.text, resourceId: node.link.pageResourceId };
    return;
  }
  if (typeof node.pageResourceId === "string") yield { label: node.label, resourceId: node.pageResourceId };
  for (const value of Object.values(node)) yield* footerPageTargets(value);
}

/**
 * An approved legal page that pull recorded as never published: deploy leaves legal pages to the app, so no CLI
 * release carries it (TR01433). A published legal page with an approved revision still serves its published version,
 * and an entry from an older pull, which records neither, is not assumed absent.
 */
export function isUnpublishedApprovedLegalPage(page) {
  return page?.templateType === "TEMPLATE_TYPE_LEGAL" && page.status === PAGE_STATUS_APPROVED
    && page.neverPublished === true;
}

/**
 * Footer links to a page the CLI's next release will not carry, which the published footer prints as plain words
 * (TR01433): a page not yet approved, or an approved legal page that was never published, since deploy leaves legal
 * pages to the app.
 */
export function unservedFooterLinks(pages, footerSettings) {
  if (footerSettings?.enabled !== true) return [];
  const byResource = new Map((pages ?? []).filter((page) => isCanonicalUuid(page?.resourceId))
    .map((page) => [page.resourceId, page]));
  const found = [];
  for (const target of footerPageTargets(footerSettings)) {
    const page = byResource.get(target.resourceId);
    // A page this workspace does not know is refused by the footer contract before this check runs.
    const reason = page === undefined
      ? undefined
      : !LINKED_PAGE_STATUSES.has(page.status)
      ? "page_not_approved"
      : isUnpublishedApprovedLegalPage(page)
      ? "legal_page_not_published"
      : undefined;
    if (reason === undefined) continue;
    const path = normalizePagePath(page?.path);
    found.push({
      label: [...sanitizeDiagnostic(String(target.label || ""), "footer link")].slice(0, MAXIMUM_SKIPPED_LABEL).join(""),
      resourceId: target.resourceId,
      path: path === undefined ? null : sanitizedPath(`/${path}`),
      reason,
    });
  }
  return found;
}

/** A path safe to print and to put in a result: control and bidirectional characters removed, null when none is left. */
function sanitizedPath(path) {
  return typeof path === "string" ? sanitizeDiagnostic(path, "") || null : null;
}

/** The page links the check could not resolve, with the full count and a list bounded unless `complete` (TR01477). */
function skippedLinks(inventory, navItems, footerSettings, complete) {
  const skipped = [];
  const note = ({ label, resourceId }, location) => skipped.push({
    label: [...sanitizeDiagnostic(String(label || ""), "(unlabeled link)")].slice(0, MAXIMUM_SKIPPED_LABEL).join(""),
    reason: skippedReason(inventory, resourceId),
    location,
    resourceId: isCanonicalUuid(resourceId) ? resourceId : null,
    path: sanitizedPath(inventory.knownPaths.get(resourceId)),
  });
  for (const item of navigationPageItems(navItems)) if (item.url === "") note(item, "header");
  if (footerSettings?.enabled === true) {
    for (const target of footerPageTargets(footerSettings)) {
      if (!inventory.paths.has(target.resourceId)) note({ ...target, label: target.label || "footer link" }, "footer");
    }
  }
  const all = { count: skipped.length, items: skipped };
  return complete ? all : capSkippedLinks(all);
}

/** Text for the verbs that print a chrome report; empty when nothing was skipped. */
export function describeSkippedLinks(skipped) {
  if (skipped === undefined || skipped.count === 0) return "";
  const shown = skipped.items.map(({ label, reason, location, path }) =>
    `${label} (${reason}, ${location}${path === null || path === undefined ? "" : `, ${sanitizeDiagnostic(String(path), "(unprintable path)")}`})`).join(", ");
  return `${skipped.count} navigation or footer page link(s) were not measured: ${shown}${skipped.truncated ? ", and more" : ""}.`;
}

function pageInventoryFor(resources) {
  if (resources.source === "site") {
    // An unavailable listing is an incomplete inventory: page targets are unknown, not assumed linked.
    return pageLinkInventory(resources.pageInventory?.pages, resources.pageInventory !== undefined && resources.pageInventory.truncated !== true);
  }
  return pageLinkInventory(resources.manifest?.pages, resources.manifest !== undefined && resources.manifest.pagesTruncated !== true);
}

function resolveLogoPairs(style, header, footer, media, delivery) {
  const input = logoInputsFromSettings(style, footer, media);
  // Local art is represented by an image identity. An authoritative response
  // can also say that an assigned image has no delivery URL.
  for (const name of ["light", "dark", "lightCompact", "darkCompact"]) {
    const id = `${name}LogoId`;
    const url = `${name}LogoUrl`;
    const delivered = delivery?.styleSettings;
    if (delivered?.[id] && delivered[id] === style?.[id]) {
      input[url] = typeof delivered[url] === "string" ? delivered[url] : "";
    }
  }
  for (const scheme of ["light", "dark"]) {
    const delivered = delivery?.sitePublishingPreferences?.footerSettings?.[scheme];
    if (delivered?.logoId && delivered.logoId === footer?.[scheme]?.logoId) {
      input[`${scheme}FooterLogoUrl`] = typeof delivered.logoUrl === "string" ? delivered.logoUrl : "";
    }
  }
  return {
    header: resolveHeaderLogoPairs({ ...input, logoVariant: header?.logoVariant }),
    footer: resolveFooterLogoPairs({ ...input, logoVariant: footer?.logoVariant }),
  };
}

function checkedFooterSettings(publishing, resources) {
  if (Object.hasOwn(resources, "footerSettings")) return resources.footerSettings;
  if (publishing?.footerSettings === undefined) return undefined;
  try {
    return validateFooterDocument(publishing.footerSettings, {
      knownImageIds: resources.knownImageIds,
    });
  } catch {
    return undefined;
  }
}

/** The report uses the appearance and resources already accepted by the caller. */
export function buildChromeInput({ appearance, resources, nameReportEnabled, completeSkippedLinks = false }) {
  const { style, header, footerPresentation } = appearance;
  const publishing = resources.presentation === undefined
    ? appearance.publishing
    : resources.presentation.sitePublishingPreferences;
  const footer = checkedFooterSettings(publishing, resources);
  const footerSettings = footer === undefined ? undefined : { ...footer, ...footerPresentation };
  const settingsOnly = isSettingsOnly(resources);
  const inventory = settingsOnly ? undefined : pageInventoryFor(resources);
  const footerPagePaths = settingsOnly ? new Map() : inventory?.paths;
  const navItems = settingsOnly || resources.navigation === undefined ? undefined
    : resolveNavigationItems(resources.navigation.navItems, footerPagePaths, NAVIGATION_KINDS);
  const logoPairs = resolveLogoPairs(style, header, footerSettings, resources.mediaManifest?.media, resources.presentation);
  const headerBrandColors = resolveBrandColors(header, resolveBrandColorToken);
  const features = chromeFeatures({
    headerSettings: header,
    footerSettings,
    navItems,
    footerPagePaths,
    logoPairs,
    searchEnabled: publishing?.allowSearch === true,
    hasIconSprite: true,
    nameReportEnabled: footerSettings === undefined ? undefined : nameReportEnabled,
    themes: { light: style?.lightTheme, dark: style?.darkTheme },
  });
  const contexts = new Set(sharedDeclaredThemeContextNames(style?.lightTheme, style?.darkTheme));
  const surfaces = [
    { role: "header", context: header?.context || null, brandColors: headerBrandColors, features: features.header },
    {
      role: "footer",
      context: footerSettings?.enabled === true ? footerSettings.context || null : null,
      brandColors: resolveFooterBrandColors(headerBrandColors),
      features: features.footer,
    },
  ];
  return {
    paintSurfaces: surfaces.filter(({ context, features }) => features !== undefined && (context === null || contexts.has(context))),
    brandColorSourceFields: resolveBrandColorSourceFields(header),
    badgeSettings: settingsOnly ? undefined : resources.badgeSettings ?? publishing,
    navigationUnavailable: navItems === undefined,
    skippedNavigationLinks: inventory === undefined ? undefined : skippedLinks(inventory, navItems, footerSettings, completeSkippedLinks),
  };
}
