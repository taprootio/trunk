import { createHash } from "node:crypto";

import { taprootLacksFooterGroupLayout } from "./cli-release.js";
import { SiteAuthoringError } from "./errors.js";
import { resolveFooterLogoScale } from "./_shared/footer-branding.js";
import { footerAlignmentProfileValues, normalizeFooterLogoBox } from "./_shared/footer-alignment.js";
import { FOOTER_DRAFT_VERSION, projectFooterContent } from "./_shared/footer-content.js";
import { resolveFooterCtaStyle } from "./_shared/footer-cta-styles.js";

// Matches the package's document-depth convention (CONTENT_LIMITS.documentDepth):
// the baseline hashes raw hand-editable JSON, and unbounded nesting would
// otherwise exhaust the stack into an undiagnosable generic failure.
const MAXIMUM_CONTENT_DEPTH = 64;
const LEGACY_FOOTER_DRAFT_VERSION = "footer-draft-v10";

export function footerDraftVersion(reportedLatestVersion) {
  return taprootLacksFooterGroupLayout(reportedLatestVersion) ? LEGACY_FOOTER_DRAFT_VERSION : FOOTER_DRAFT_VERSION;
}

/**
 * The pull baseline over everything `footer push` owns: a stable, type- and
 * shape-preserving JSON hash of the raw footer document with presentation
 * fields removed. The draft hash's canonical
 * form deliberately normalizes types and shapes the way the server does, so
 * it cannot see a hand-edit such as `enabled: "true"` or `bottomLinks: {}`;
 * this baseline must, because `theme push` would otherwise silently discard
 * that edit. Formatting-only differences — whitespace, key order — still
 * hash identically. This hash is CLI-local workspace bookkeeping, not a
 * server concurrency token.
 */
export function computeFooterContentHash(settings = {}) {
  requireBoundedDepth(settings);
  const content = isContentObject(settings) ? withoutDefaultGroupLayouts(projectFooterContent(settings)) : settings;
  return createHash("sha256").update(`footer-content-v3${stableJson(content)}`, "utf8").digest("hex");
}

// An empty or stack layout is the absent one (TR01481), so adding it to a pulled group is not an unpushed edit.
// Any other value, including a mistaken one, keeps changing the hash.
function withoutDefaultGroupLayouts(content) {
  if (!Array.isArray(content.linkColumns)) return content;
  const linkColumns = content.linkColumns.map(column => {
    if (!isContentObject(column) || !Array.isArray(column.groups)) return column;
    const groups = column.groups.map(group => {
      if (!isContentObject(group) || (group.layout !== "" && group.layout !== "stack")) return group;
      const { layout: _layout, ...rest } = group;
      return rest;
    });
    return { ...column, groups };
  });
  return { ...content, linkColumns };
}

function isContentObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Iterative breadth-first walk: bounds both the structuredClone and the
// stableJson recursion below without itself being recursive.
function requireBoundedDepth(value) {
  let frontier = [value];
  for (let depth = 0; frontier.length > 0; depth += 1) {
    if (depth > MAXIMUM_CONTENT_DEPTH) {
      throw new SiteAuthoringError(
        "footer.document_too_deep",
        `settings/site-publishing-preferences.json nests JSON deeper than ${MAXIMUM_CONTENT_DEPTH} levels. `
          + "Flatten the footer document before pushing.",
        { field: "settings/site-publishing-preferences.json" },
      );
    }
    const next = [];
    for (const entry of frontier) {
      if (entry === null || typeof entry !== "object") continue;
      const children = Array.isArray(entry) ? entry : Object.values(entry);
      for (const child of children) next.push(child);
    }
    frontier = next;
  }
}

/** Deterministic JSON: sorted object keys, JSON.stringify value semantics. */
export function stableJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableJson(entry === undefined ? null : entry)).join(",")}]`;
  }
  return `{${
    Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")
  }}`;
}

function appendLinkGroups(canonical, linkGroups, version) {
  const groups = Array.isArray(linkGroups) ? linkGroups : [];
  append(canonical, groups.length);
  for (const group of groups) {
    append(canonical, normalizeId(group?.id));
    append(canonical, group?.heading ?? "");
    // Older servers left layout out of the hash. In the current format an empty layout hashes as stack.
    if (version !== LEGACY_FOOTER_DRAFT_VERSION) append(canonical, group?.layout === "inline" ? "inline" : "stack");
    appendLinks(canonical, group?.links);
  }
}

function appendLinkColumns(canonical, linkColumns, version) {
  const columns = Array.isArray(linkColumns) ? linkColumns : [];
  append(canonical, columns.length);
  for (const column of columns) {
    append(canonical, normalizeId(column?.id));
    append(canonical, column?.span ?? 1);
    appendAlignment(canonical, column?.alignment);
    appendLinkGroups(canonical, column?.groups, version);
  }
}

// Byte-for-byte port of FooterDraftConcurrency.ComputeHash. The token protects
// footer content independently of theme-owned presentation fields.
// Response-only image URLs stay outside the canonical form.
export function computeFooterDraftHash(settings = {}, version = FOOTER_DRAFT_VERSION) {
  const canonical = [];
  append(canonical, version);
  append(canonical, settings.enabled === true);
  append(canonical, settings.showBrand ?? true);
  append(canonical, settings.showBrandText ?? true);
  append(canonical, settings.brandSpan ?? 1);
  append(canonical, settings.brandSize || "standard");
  append(canonical, resolveFooterLogoScale(settings.logoScale, settings.brandSize).canonical);
  append(canonical, normalizeFooterLogoBox(settings.logoBox));
  append(canonical, settings.brandHoverGrow === true);
  appendAlignment(canonical, settings.alignment);
  appendAlignment(canonical, settings.brandAlignment);
  appendAlignment(canonical, settings.asideAlignment);
  appendAlignment(canonical, settings.bottomAlignment, true);

  appendLinkColumns(canonical, settings.linkColumns, version);

  appendRichText(canonical, settings.asideHeadingContent);
  appendRichText(canonical, settings.asideBodyContent);
  const hasAsideCta = settings.asideCta !== undefined && settings.asideCta !== null;
  append(canonical, hasAsideCta);
  if (hasAsideCta) appendLink(canonical, settings.asideCta);
  append(canonical, resolveFooterCtaStyle(settings.asideCtaStyle));
  append(canonical, settings.asideSpan ?? 1);
  appendRichText(canonical, settings.bottomContent);
  appendLinks(canonical, settings.bottomLinks);
  appendSocialLinks(canonical, settings.socialLinks);
  appendScheme(canonical, settings.light);
  appendScheme(canonical, settings.dark);

  const hasFeatureImage = settings.featureImage !== undefined && settings.featureImage !== null;
  append(canonical, hasFeatureImage);
  if (hasFeatureImage) {
    append(canonical, normalizeId(settings.featureImage.imageId));
    append(canonical, settings.featureImage.alt ?? "");
  }

  return createHash("sha256").update(canonical.join(""), "utf8").digest("hex");
}

function appendAlignment(canonical, profile, inlineOnly = false) {
  for (const value of footerAlignmentProfileValues(profile, inlineOnly)) append(canonical, value);
}

function appendLinks(canonical, rawLinks) {
  const links = Array.isArray(rawLinks) ? rawLinks : [];
  append(canonical, links.length);
  for (const link of links) appendLink(canonical, link);
}

function appendSocialLinks(canonical, rawLinks) {
  const links = Array.isArray(rawLinks) ? rawLinks : [];
  append(canonical, links.length);
  for (const rawLink of links) {
    const link = rawLink ?? {};
    append(canonical, normalizeId(link.id));
    append(canonical, link.platform ?? "");
    append(canonical, link.url ?? "");
    append(canonical, link.label ?? "");
  }
}

// Coalesce rather than default so the canonical form stays total even for a
// null entry: a parameter default covers only undefined.
function appendLink(canonical, rawLink) {
  const link = rawLink ?? {};
  append(canonical, normalizeId(link.id));
  append(canonical, link.label ?? "");
  appendTarget(canonical, link);
}

function appendTarget(canonical, link = {}) {
  const external = Object.hasOwn(link, "externalUrl");
  append(canonical, external ? 2 : 1);
  append(canonical, external ? "" : normalizeId(link.pageResourceId));
  append(canonical, external ? link.externalUrl ?? "" : "");
}

function appendRichText(canonical, richText) {
  const paragraphs = Array.isArray(richText?.paragraphs) ? richText.paragraphs : [];
  append(canonical, paragraphs.length);
  for (const paragraph of paragraphs) {
    const runs = Array.isArray(paragraph?.runs) ? paragraph.runs : [];
    append(canonical, runs.length);
    for (const run of runs) {
      append(canonical, run?.text ?? "");
      append(canonical, run?.bold === true);
      append(canonical, run?.italic === true);
      append(canonical, run?.underline === true);
      const hasLink = run?.link !== undefined && run.link !== null;
      append(canonical, hasLink);
      if (hasLink) appendTarget(canonical, run.link);
    }
  }
}

function appendScheme(canonical, rawScheme) {
  const scheme = rawScheme ?? {};
  append(canonical, normalizeId(scheme.logoId));
  append(canonical, normalizeId(scheme.backgroundImageId));
  append(canonical, doubleBits(scheme.backgroundImageOpacity ?? 1));
  append(canonical, presentationValue(scheme.backgroundPresentation));
  append(canonical, scheme.backgroundFade === "FOOTER_FADE_MODE_BOTTOM" ? 1 : 0);
  append(canonical, scheme.backgroundRepeatHeightPx || 160);
  append(canonical, doubleBits(scheme.additionalTopPaddingRem ?? 0));
}

function presentationValue(value) {
  if (value === "FOOTER_BACKGROUND_PRESENTATION_REPEAT_X") return 1;
  if (value === "FOOTER_BACKGROUND_PRESENTATION_COVER") return 2;
  return 0;
}

function doubleBits(value) {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setFloat64(0, value === 0 ? 0 : value, false);
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeId(value) {
  return typeof value === "string" ? value.toLowerCase() : "";
}

function append(canonical, value) {
  const token = typeof value === "boolean" ? (value ? "1" : "0") : String(value);
  canonical.push(`${token.length}:${token}`);
}
