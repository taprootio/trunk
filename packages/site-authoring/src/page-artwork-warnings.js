import { parseTheme } from "@taprootio/espalier/shared/theme";

import { normalizeReadingLayoutValue, READING_LAYOUT_PAGE_TYPES } from "./_shared/article-appearance.js";
import { parseArtworkLibrary } from "./_shared/artwork.js";
import { artworkGeometryAspectRatio } from "./_shared/breadcrumb-artwork.js";
import { pageArtworkColumnRem, pageArtworkWarnings, parsePageArtwork } from "./_shared/page-artwork.js";

// TR01480: non-blocking notes about page artwork layers and the page texture. A save still goes ahead.

const TEXTURE_FIELDS = ["pageBackgroundImageSize", "pageBackgroundImageBlendMode"];
const templateMode = page => READING_LAYOUT_PAGE_TYPES.get(page?.templateType)?.mode;

export function reportReadingLayout(validated, manifest, onProgress) {
  const value = validated.scalarOperations.find(({ setting }) => setting === "readingWidth")?.value;
  const width = normalizeReadingLayoutValue("readingWidth", value);
  if (!width) return undefined;

  const readingTemplates = [];
  const usualWellTemplates = [];
  for (const { mode, label } of READING_LAYOUT_PAGE_TYPES.values()) {
    (mode === "well" ? usualWellTemplates : readingTemplates).push(label);
  }
  const inventoryComplete = manifest.settingsOnly !== true && manifest.pagesTruncated !== true
    && Array.isArray(manifest.pages);
  onProgress(`Reading width ${width}rem applies to ${readingTemplates.join(", ")}.`);
  onProgress(`The usual well applies to ${usualWellTemplates.join(", ")}.`);
  if (!inventoryComplete) onProgress("Page inventory is incomplete. Run a full pull to check every recorded page type.");
  return { widthRem: Number(width), readingTemplates, usualWellTemplates, inventoryComplete };
}

const warningKey = ({ index, code }) => `${index}:${code}`;
const isPositive = value => typeof value === "number" && Number.isFinite(value) && value > 0;

function themeObject(value) {
  if (typeof value !== "string") return value !== null && typeof value === "object" ? value : undefined;
  try {
    return parseTheme(value) ?? undefined;
  } catch {
    return undefined;
  }
}

/** True when the theme names no page background image, so a size or blend has nothing to apply to. */
function hasNoPageImage(theme) {
  const image = typeof theme.pageBackgroundImage === "string" ? theme.pageBackgroundImage.trim().toLowerCase() : "";
  return image === "" || image === "none";
}

/** Texture fields a scheme sets while it has no page image, in the order the theme lists them. */
export function inertPageTextureFields(style) {
  const found = [];
  for (const scheme of ["light", "dark"]) {
    const theme = themeObject(style?.[`${scheme}Theme`]);
    if (theme === undefined || !hasNoPageImage(theme)) continue;
    for (const field of TEXTURE_FIELDS) {
      if (typeof theme[field] === "string" && theme[field] !== "") found.push({ scheme, field });
    }
  }
  return found;
}

/**
 * Where a raster's pixel size comes from, most current first: the site's own answer (`theme push` reads it), what
 * the last pull recorded, then a file this workspace uploaded. An image none of them knows counts as square.
 */
function rasterAspect(imageId, { current, manifest, mediaManifest }) {
  const live = current?.styleSettings?.artworkLibraryImages;
  const pulled = manifest?.appearance?.artworkImages?.[imageId];
  const uploaded = Object.values(mediaManifest?.media ?? {}).find(record => record?.imageId === imageId);
  const known = [Array.isArray(live) ? live.find(image => image?.imageId === imageId) : undefined, pulled, uploaded]
    .find(size => isPositive(size?.width) && isPositive(size?.height));
  return known === undefined ? 1 : known.width / known.height;
}

/** The aspect (width over height) of each library entry, for the footprint of a rotated drawing. */
function aspectResolver(libraryText, sources) {
  const parsed = parseArtworkLibrary(libraryText);
  const library = parsed.ok ? parsed.library : {};
  return art => {
    const entry = library[art];
    if (entry === undefined) return 1;
    return "svg" in entry ? artworkGeometryAspectRatio(entry.svg) : rasterAspect(entry.imageId, sources);
  };
}

function layerFindings(effective, sources) {
  const layers = parsePageArtwork(effective("pageArtwork"));
  if (!layers.ok || layers.layers.items.length === 0) return [];
  const sheetWidth = effective("pageSheetMaxWidth");
  const readingColumn = pageArtworkColumnRem(sheetWidth, effective("readingWidth"));
  const widerColumn = pageArtworkColumnRem(sheetWidth);
  const aspectOf = aspectResolver(effective("artworkLibrary"), sources);
  const findings = new Map(pageArtworkWarnings(layers.layers, { aspectOf, column: readingColumn })
    .map(warning => [warningKey(warning), warning]));
  const pages = sources.manifest?.pages;
  if (widerColumn !== readingColumn && Array.isArray(pages) && pages.some(page => templateMode(page) === "well")) {
    for (const warning of pageArtworkWarnings(layers.layers, { aspectOf, column: widerColumn })) {
      const key = warningKey(warning);
      const message = findings.has(key)
        ? warning.message
        : `${warning.message} This applies on pages without the reading layout.`;
      findings.set(key, { ...warning, message });
    }
  }
  return [...findings.values()].sort((a, b) => a.index - b.index);
}

/**
 * The warnings for the styles a save would leave on the site. `validated` is the checked workspace: its scalar
 * operations hold the canonical value of every field the workspace carries (the library with its files resolved), and a
 * field it leaves out keeps what `current` (the site's presentation, when known) holds.
 */
export function pageArtworkFindings(validated, sources = {}) {
  const { current } = sources;
  const effective = name => {
    const operation = validated.scalarOperations?.find(({ setting }) => setting === name);
    return operation === undefined ? current?.styleSettings?.[name] ?? "" : operation.value;
  };
  const warnings = layerFindings(effective, sources);
  for (const { scheme, field } of inertPageTextureFields(validated.style)) {
    warnings.push({
      code: "appearance.page_texture_inert",
      message: `${scheme}Theme.${field} does nothing while ${scheme}Theme.pageBackgroundImage is empty or none.`,
    });
  }
  return warnings;
}

/** Writes each warning as a progress line, and returns them for the verb's result. */
export function reportPageArtworkWarnings(validated, sources, onProgress) {
  const warnings = pageArtworkFindings(validated, sources);
  for (const { code, message } of warnings) onProgress(`Warning (${code}): ${message}`);
  return warnings;
}
