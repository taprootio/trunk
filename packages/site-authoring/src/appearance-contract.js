import { parseSurfaceStyles, surfaceArtworkUses } from "./_shared/surface-styles.js";
import { isArticleAppearanceValue } from "./_shared/article-appearance.js";
import { isHeadingSpacing } from "./_shared/block-flow.js";
import {
  ARTWORK_LIBRARY_FIELD,
  ARTWORK_LIBRARY_MAX_ENTRIES,
  ARTWORK_VERDICT_FIELD,
  artworkFieldSlot,
  artworkLibraryImageIds,
  checkArtworkReferences,
  parseArtworkLibrary,
  parseArtworkUse,
  parseVerdictArtwork,
} from "./_shared/artwork.js";
import {
  ARTWORK_USE_FIELDS,
  BREADCRUMB_ARTWORK_FIELDS,
  BREADCRUMB_ARTWORK_MAX_BYTES,
  importBreadcrumbSvg,
  parseBreadcrumbArtwork,
} from "./_shared/breadcrumb-artwork.js";
import { PAGE_ARTWORK_FIELD, pageArtworkItemUses, parsePageArtwork } from "./_shared/page-artwork.js";
import { parsePlaceTaxonomy } from "./_shared/place-taxonomy.js";
import {
  FOOTER_ARTWORK_FIELD,
  footerArtworkReferenceField,
  footerArtworkUses,
  parseFooterArtwork,
} from "./_shared/footer-artwork.js";
import {
  APPEARANCE_SCALAR_FIELDS,
  ARTWORK_SETTINGS,
  canonicalSettingInput,
  FOOTER_PRESENTATION_WRITERS,
  normalizeTagDestinations as normalizeDestinations,
} from "./_shared/site-settings-fields.js";
import { hasControlCharacter, isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { refuseRetiredFooterColors } from "./footer-contract.js";
import { parseHeaderHeightMultiplier } from "./_shared/header-presentation.js";
import {
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./settings-catalog.js";
import { normalizeFormWidth } from "./_shared/form-placement-presentation.js";
import { contentHash } from "./image-metadata.js";
import { sharedDeclaredThemeContextNames } from "./_shared/theme-contexts.js";
import { requireAppearanceColor } from "./theme-validation.js";

import { readWorkspaceFile, WORKSPACE_LIMITS } from "./workspace.js";

export { APPEARANCE_SCALAR_FIELDS, ARTWORK_SETTINGS };

export const APPEARANCE_FILES = Object.freeze({
  [SETTINGS_TYPE_TAPROOT_STYLES]: "settings/taproot-styles.json",
  [SETTINGS_TYPE_BRAND]: "settings/brand.json",
  [SETTINGS_TYPE_SITE_HEADER]: "settings/site-header.json",
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: "settings/site-publishing-preferences.json",
});

export function duplicateArtworkProperty(setting) {
  const field = setting === undefined ? "taproot-styles" : `taproot-styles.${setting}`;
  return new SiteAuthoringError("theme.artwork_invalid", `${field} cannot repeat a property.`, { field });
}

// TR00728: these four scalars were retired in favor of per-scheme theme
// properties (docs/architecture/decisions/site-fonts-are-per-scheme-theme-properties.md).
// There is no compatibility read path: a workspace pulled before the change
// can still carry them at the top level of the styles document, and the
// owner must move each value into lightTheme/darkTheme by hand rather than
// have it silently discarded. Declaration order is refusal order.
const RETIRED_TAPROOT_STYLES_SCALARS = Object.freeze([
  "fontBrand",
  "fontWeightBrand",
  "fontMenu",
  "fontWeightMenu",
]);

export function refuseRetiredScalarFonts(stylesDocument) {
  if (stylesDocument === null || typeof stylesDocument !== "object") return;
  for (const name of RETIRED_TAPROOT_STYLES_SCALARS) {
    if (Object.hasOwn(stylesDocument, name)) {
      fail(
        "appearance.retired_scalar",
        `taproot-styles.${name} is retired; move its value into lightTheme.${name} and darkTheme.${name} `
          + "instead. Fonts are per-scheme theme properties now.",
        `taproot-styles.${name}`,
      );
    }
  }
}

export const APPEARANCE_READ_ONLY_FIELDS = Object.freeze([
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.lightLogoUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.darkLogoUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.lightCompactLogoUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.darkCompactLogoUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.lightCanvasImageUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES], path: "settings.darkCanvasImageUrl" }),
  Object.freeze({ file: APPEARANCE_FILES[SETTINGS_TYPE_BRAND], path: "settings.faviconUrl" }),
]);

export const APPEARANCE_FOOTER_FIELDS = Object.freeze(FOOTER_PRESENTATION_WRITERS.map(writer =>
  Object.freeze({
    file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES],
    path: `settings.footerSettings.${writer.name}`,
    ...writer,
  })
));

export const APPEARANCE_IMAGE_FIELDS = Object.freeze(
  APPEARANCE_SCALAR_FIELDS.filter((field) => field.type === "site-owned-image-id"),
);

/**
 * The raster ids a library names in its stored form. A `{ file }` entry names none until it is resolved: its image is
 * recorded in the media manifest, which already counts as known.
 */
function libraryRasterIds(library) {
  if (typeof library === "string") return artworkLibraryImageIds(library);
  if (!isPlainObject(library)) return [];
  return Object.values(library).map(entry => entry?.imageId).filter(isCanonicalUuid);
}

export function appearanceImageIds(documents) {
  return [
    ...new Set([
      ...APPEARANCE_IMAGE_FIELDS
        .map((field) => documents[field.settingsType]?.[field.name])
        .filter((value) => isCanonicalUuid(value)),
      ...libraryRasterIds(documents[SETTINGS_TYPE_TAPROOT_STYLES]?.[ARTWORK_LIBRARY_FIELD]),
    ]),
  ].sort();
}

function fail(code, message, field) {
  throw new SiteAuthoringError(code, message, { field });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, field, maximum = 256 * 1024) {
  if (typeof value !== "string" || value.length > maximum || hasControlCharacter(value)) {
    fail("theme.setting_invalid", `${field} must be a bounded printable string.`, field);
  }
  return value;
}

const recipeMetadataDestinationPath = "site-publishing-preferences.recipeMetadataDestinations";

export function normalizeTagDestinations(value, path = "site-publishing-preferences.tagDestinations") {
  const result = normalizeDestinations(value, path, { isPageId: isCanonicalUuid });
  if (!result.ok) fail(result.code, result.message, result.field);
  return result.value;
}

function taxonomyTargetEntries(binding, before) {
  const entries = Object.entries(binding.tags ?? {}).map(([tag, target]) =>
    [`tags.${tag}`, target, Object.hasOwn(before?.tags ?? {}, tag) ? before.tags[tag] : undefined]);
  if (binding.destination) entries.push(["destination", binding.destination, before?.destination]);
  return entries;
}

export function checkPlaceTaxonomyTargets(value, existing, manifest) {
  const proposed = parsePlaceTaxonomy(value) ?? {};
  const retained = parsePlaceTaxonomy(existing) ?? {};
  const knownPages = new Set(manifest.pages.map(page => page.resourceId));
  for (const [category, binding] of Object.entries(proposed)) {
    const before = Object.hasOwn(retained, category) ? retained[category] : undefined;
    const entries = taxonomyTargetEntries(binding, before);
    for (const [key, target, previous] of entries) {
      if (target !== previous && !knownPages.has(target)) {
        const field = `site-publishing-preferences.placeTaxonomy.${category}.${key}`;
        fail("theme.tag_destination_page_unknown", "Choose a public page resource from this workspace. Pull the site to refresh the page inventory.", field);
      }
    }
  }
}

/** Older servers omitted the catalog. A present empty message is an empty catalog. */
export function tagDestinationCatalogSlugs(catalog) {
  return catalog && typeof catalog === "object" && !Array.isArray(catalog)
    ? Array.isArray(catalog.authoredTagSlugs) ? catalog.authoredTagSlugs : []
    : undefined;
}

export function checkTagDestinationTargets(proposed, existing, manifest, onProgress = () => {}, authoredTagSlugs, metadata = false) {
  const knownSlugs = new Set(authoredTagSlugs ?? manifest.presentation?.authoredTagSlugs
    ?? manifest.pages.flatMap(page => page.baseline?.authoredTagSlugs ?? []));
  const knownPages = new Set(manifest.pages.map(page => page.resourceId));
  for (const [slug, resourceId] of Object.entries(proposed)) {
    if (resourceId === existing?.[slug]) {
      if (!knownPages.has(resourceId)) {
        onProgress("Tag '" + slug + "' has a destination absent from this pull. Published badges stay plain when the destination is unavailable.");
      }
      continue;
    }
    const field = (metadata ? recipeMetadataDestinationPath : "site-publishing-preferences.tagDestinations") + "." + slug;
    if (!metadata && !knownSlugs.has(slug)) {
      fail("theme.tag_destination_tag_unknown", "Unknown site tag '" + slug + "'. Correct the spelling or create the tag, then pull again.", field);
    }
    if (!knownPages.has(resourceId)) {
      const label = metadata ? "Recipe metadata value" : "Tag";
      fail("theme.tag_destination_page_unknown", label + " '" + slug + "' must target a page resource in this workspace. Pull the site to refresh the page inventory.", field);
    }
  }
}

// Round 1 stored a { file, color } reference or bare geometry in these slots. They hold a use of a library image now,
// and the old shapes get the new form rather than a list of unknown keys (TR01479).
const RETIRED_ARTWORK_KEYS = ["file", "color", "viewBox", "paths"];

function refuseRetiredArtworkForm(definition, value) {
  if (!isPlainObject(value) || Object.hasOwn(value, "art") || !RETIRED_ARTWORK_KEYS.some(key => Object.hasOwn(value, key))) return;
  const use = { art: "ornament", ...(value.color === "original" ? { paint: "original" } : {}) };
  const verdict = definition.name === ARTWORK_VERDICT_FIELD;
  const replacement = JSON.stringify(verdict ? { items: [use], size: 2 } : use);
  fail(
    "theme.artwork_invalid",
    `${definition.path} no longer takes an SVG file reference or geometry. Add the image to artworkLibrary, for example `
      + `"artworkLibrary": { "ornament": { "file": "artwork/ornament.svg" } }, then use \`${replacement}\` here. `
      + `Set paint to "original" for the original colors or set fill to a token such as "--esp-color-border" `
      + `on the ${verdict ? "item" : "artwork use"}. See 'taproot-site help artwork'.`,
    definition.path,
  );
}

const DECIMAL_WORDS = ["no decimals", "at most one decimal", "at most two decimals", "at most three decimals"];

/** The nearest spelling the field accepts for a malformed number: `-0` becomes `0`, `1.` becomes `1`, out of range is clamped. */
function articleAppearanceSuggestion(definition, value) {
  const places = definition.decimalPlaces ?? 0;
  const parsed = typeof value === "string" && /^[+-]?\d+\.?\d*$/u.test(value) ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) return undefined;
  const clamped = Math.min(definition.max, Math.max(definition.min, parsed));
  const stepped = definition.step === undefined ? clamped
    : definition.min + Math.round((clamped - definition.min) / definition.step) * definition.step;
  const suggestion = String(Number(stepped.toFixed(places)));
  return isArticleAppearanceValue(definition.name, suggestion) ? suggestion : undefined;
}

/** What an article appearance field accepts, in words, with a valid spelling when the value is a near miss. */
function articleAppearanceMessage(definition, value) {
  if (definition.values) return `${definition.path} must be empty or one of these values: ${definition.values.join(", ")}.`;
  const increment = definition.step === undefined
    ? ` with ${DECIMAL_WORDS[definition.decimalPlaces ?? 0] ?? `at most ${definition.decimalPlaces} decimals`}`
    : ` in ${definition.step} rem steps`;
  const rule = `${definition.path} must be empty or a number from ${definition.min} to ${definition.max}${increment}.`;
  const suggestion = articleAppearanceSuggestion(definition, value);
  return suggestion === undefined ? rule : `${rule} Use "${suggestion}" in place of "${value}".`;
}

const SCALAR_VALIDATORS = Object.freeze({
  "tag-destinations"(definition, value) {
    return JSON.stringify(normalizeTagDestinations(value, definition.path));
  },
  "place-taxonomy"(definition, value) {
    const parsed = parsePlaceTaxonomy(value);
    if (parsed === undefined) {
      fail("theme.setting_invalid",
        `${definition.path} needs lowercase category and tag slugs, lowercase page resource IDs, and true or false for hideCategory.`,
        definition.path);
    }
    return Object.keys(parsed).length > 0 ? JSON.stringify(parsed) : "";
  },
  "breadcrumb-artwork"(definition, value) {
    if (value === "") return "";
    const artwork = parseBreadcrumbArtwork(value);
    if (artwork === undefined) {
      fail("theme.breadcrumb_artwork_invalid", definition.path + " requires a supported SVG file or artwork from pull. See 'taproot-site help appearance'.", definition.path);
    }
    return JSON.stringify(artwork);
  },
  "artwork-library"(definition, value, knownImageIds) {
    const parsed = parseArtworkLibrary(value);
    if (!parsed.ok) fail("theme.artwork_invalid", `${definition.path}: ${parsed.message}`, definition.path);
    for (const [name, entry] of Object.entries(parsed.library)) {
      if ("imageId" in entry && knownImageIds !== undefined && !knownImageIds.has(entry.imageId)) {
        fail(
          "theme.image_reference_unknown",
          `${definition.path}.${name} must name an image retained from pull or recorded by 'media upload'.`,
          `${definition.path}.${name}`,
        );
      }
    }
    return parsed.canonical;
  },
  "surface-styles"(definition, value, _knownImageIds, settings) {
    if (!isPlainObject(value)) fail("theme.setting_invalid", definition.path + " must be an object. Use {} to clear.", definition.path);
    // When both fields are local, a dry run can reject an SVG before opening a session.
    // An omitted library still needs the saved value at presentation comparison.
    return checkedSurfaces(value, settings[ARTWORK_LIBRARY_FIELD]).canonical;
  },
  "footer-artwork"(definition, value) {
    const parsed = parseFooterArtwork(value);
    if (!parsed.ok) {
      // The message opens with the field and layer it faults, for example footerArtwork[1].height.compact.
      const faulted = /^footerArtwork(?:\[\d+\](?:\.[A-Za-z]+)*)?/u.exec(parsed.message)?.[0] ?? FOOTER_ARTWORK_FIELD;
      fail("theme.artwork_invalid", `taproot-styles.${parsed.message}`, `taproot-styles.${faulted}`);
    }
    return parsed.canonical;
  },
  "artwork-use"(definition, value) {
    if (value === "") return "";
    refuseRetiredArtworkForm(definition, value);
    const parsed = parseArtworkUse(value, artworkFieldSlot(definition.name));
    if (!parsed.ok) fail("theme.artwork_invalid", `${definition.path}: ${parsed.message}`, definition.path);
    return parsed.canonical;
  },
  "page-artwork"(definition, value) {
    const parsed = parsePageArtwork(value);
    if (!parsed.ok) fail("theme.artwork_invalid", `${definition.path}: ${parsed.message}`, definition.path);
    return parsed.canonical;
  },
  "verdict-artwork"(definition, value) {
    if (value === "") return "";
    refuseRetiredArtworkForm(definition, value);
    const parsed = parseVerdictArtwork(value);
    if (!parsed.ok) fail("theme.artwork_invalid", `${definition.path}: ${parsed.message}`, definition.path);
    return parsed.canonical;
  },
  "article-appearance"(definition, value) {
    if (!isArticleAppearanceValue(definition.name, value)) {
      fail("theme.setting_invalid", articleAppearanceMessage(definition, value), definition.path);
    }
    return value;
  },
  "form-width"(definition, value) {
    const width = normalizeFormWidth(value);
    if (width === undefined) {
      fail("theme.setting_invalid",
        definition.path + ' must be "reading", "content" or a string from 20 to 72 rem in 0.25 rem steps, such as "47.25".',
        definition.path);
    }
    return width;
  },
  "heading-spacing"(definition, value) {
    if (value !== "" && !isHeadingSpacing(value)) {
      fail(
        "theme.setting_invalid",
        `${definition.path} must be empty or a canonical string from ${definition.minimum} through ${definition.maximum} in ${definition.step} rem steps.`,
        definition.path,
      );
    }
    return value;
  },
  "header-height-multiplier"(definition, value) {
    const height = parseHeaderHeightMultiplier(value);
    if (!height) {
      fail(
        "theme.setting_invalid",
        `${definition.path} must be a string from 1.0 through 5.0 in 0.1 steps.`,
        definition.path,
      );
    }
    return height.canonical;
  },
  "enum"(definition, value) {
    if (!definition.values.includes(value)) {
      fail(
        "theme.setting_invalid",
        `${definition.path} must be one of ${definition.values.join(", ")}.`,
        definition.path,
      );
    }
    // Most choices are strings; image height is a number. The wire takes text.
    return String(value);
  },
  "string"(definition, value) {
    return requireString(value, definition.path);
  },
  "theme-context"(definition, value) {
    if (typeof value !== "string") {
      fail(
        "settings.context_unknown",
        `${definition.path} must name a shared theme context or be empty.`,
        definition.path,
      );
    }
    return value;
  },
  "plain-text"(definition, value) {
    const text = requireString(value, definition.path, definition.maximumLength);
    if ([...text].some((character) => character === "<" || character === ">" || character === "\"")) {
      fail("theme.setting_invalid", `${definition.path} cannot contain markup-breaking characters.`, definition.path);
    }
    return text;
  },
  "site-owned-image-id"(definition, value, knownImageIds) {
    if (typeof value !== "string" || (value !== "" && !isCanonicalUuid(value))) {
      fail(
        "theme.image_id_invalid",
        `${definition.path} must be empty or a canonical lowercase site-owned image ID from pull or 'media upload'.`,
        definition.path,
      );
    }
    if (value !== "" && !knownImageIds.has(value)) {
      fail(
        "theme.image_reference_unknown",
        `${definition.path} must name an image retained from pull or recorded by 'media upload'.`,
        definition.path,
      );
    }
    return value;
  },
  "number"(definition, value) {
    if (
      typeof value !== "number"
      || !Number.isFinite(value)
      || value < definition.minimum
      || value > definition.maximum
      || (definition.integer === true && !Number.isInteger(value))
    ) {
      fail(
        "theme.setting_invalid",
        `${definition.path} must be ${definition.integer === true ? "a whole" : "a"} number from ${definition.minimum} through ${definition.maximum}.`,
        definition.path,
      );
    }
    return String(value);
  },
  "boolean"(definition, value) {
    if (typeof value !== "boolean") {
      fail("theme.setting_invalid", `${definition.path} must be true or false.`, definition.path);
    }
    return String(value);
  },
  "appearance-color"(definition, value) {
    return requireAppearanceColor(value, definition.allowedTokens, definition.path);
  },
});

function validateScalar(definition, value, knownImageIds, settings) {
  if (!Object.hasOwn(SCALAR_VALIDATORS, definition.type)) {
    throw new TypeError(`Unknown appearance field type '${definition.type}'.`);
  }
  return SCALAR_VALIDATORS[definition.type](definition, value, knownImageIds, settings);
}

const INPUT_REFUSALS = Object.freeze({
  duplicateArtwork: definition => duplicateArtworkProperty(definition.name),
  invalidArtwork: definition => new SiteAuthoringError(
    "theme.artwork_invalid", `${definition.path} must be valid artwork JSON.`, { field: definition.path },
  ),
  invalidTaxonomy: definition => new SiteAuthoringError("theme.setting_invalid",
    `${definition.path} must contain one value for each category or tag.`, { field: definition.path }),
  emptySurfaceMaps: definition => new SiteAuthoringError("theme.setting_invalid",
    definition.path + " contains only empty maps. Use {} to clear all surface styles or omit the setting to keep them.",
    { field: definition.path }),
});

/** Compare authored aliases and omitted optional fields with the same values sent to Taproot. */
export function appearanceScalarInput(definition, value) {
  return canonicalSettingInput(definition, value, INPUT_REFUSALS);
}

const LIBRARY_RASTER_TYPES = Object.freeze({ ".png": "image/png", ".webp": "image/webp" });

function mapFileError(error, field, code = "theme.artwork_file_invalid") {
  if (error instanceof SiteAuthoringError) fail(code, error.message, field);
  throw error;
}

async function resolveRasterFile(workspaceDir, file, field, mediaManifest) {
  if (!Object.hasOwn(LIBRARY_RASTER_TYPES, extensionOf(file))) {
    fail("theme.artwork_file_invalid", `Artwork file '${file}' must be an .svg, .png or .webp file. A JPEG or GIF is not accepted.`, field);
  }
  const bytes = await readWorkspaceFile(workspaceDir, file, WORKSPACE_LIMITS.mediaBytes).catch(error => mapFileError(error, field));
  const record = mediaManifest?.media?.[file];
  const upload = `Run 'taproot-site media upload ${file}', then try again.`;
  if (!isPlainObject(record) || !isCanonicalUuid(record.imageId)) {
    fail("theme.artwork_file_not_uploaded", `Artwork file '${file}' has not been uploaded. ${upload}`, field);
  }
  if (!Object.values(LIBRARY_RASTER_TYPES).includes(record.contentType)) {
    fail("theme.artwork_file_invalid", `Artwork file '${file}' was uploaded as ${record.contentType}; library images must be PNG or WebP.`, field);
  }
  // A replaced file at the same path would otherwise save the image uploaded before it.
  if (record.contentHash !== contentHash(bytes)) {
    fail("theme.artwork_file_not_uploaded", `Artwork file '${file}' changed after it was uploaded. ${upload}`, field);
  }
  return { imageId: record.imageId };
}

/** One `{ file }` library entry as the stored `{ svg }` or `{ imageId }`; any other entry is already stored. */
async function resolveLibraryFile(workspaceDir, name, entry, mediaManifest) {
  const field = `taproot-styles.${ARTWORK_LIBRARY_FIELD}.${name}`;
  const unknownKey = Object.keys(entry).find(key => key !== "file");
  if (unknownKey !== undefined) {
    fail("theme.artwork_invalid", `${field} has an unknown '${unknownKey}' key beside 'file'. Use { "file": "artwork/${name}.svg" }.`, field);
  }
  const { file } = entry;
  if (typeof file !== "string" || hasControlCharacter(file)) {
    fail("theme.artwork_file_invalid", `${field} requires a workspace-relative .svg, .png or .webp file.`, field);
  }
  const lower = file.toLowerCase();
  if (lower.endsWith(".svg")) {
    const bytes = await readWorkspaceFile(workspaceDir, file, BREADCRUMB_ARTWORK_MAX_BYTES).catch(error => mapFileError(error, field));
    // A library SVG keeps its own colors: a mask reads only alpha, and original paint shows them.
    const imported = importBreadcrumbSvg(bytes.toString("utf8"), false);
    if ("reason" in imported) {
      fail("theme.artwork_file_invalid", `SVG file '${file}' ${imported.reason}. See 'taproot-site help artwork'.`, field);
    }
    return { svg: imported.artwork };
  }
  return await resolveRasterFile(workspaceDir, file, field, mediaManifest);
}

async function resolveBreadcrumbFile(workspaceDir, name, reference) {
  const { file, color = "theme" } = reference;
  const field = "taproot-styles." + name;
  if (typeof file !== "string" || hasControlCharacter(file)) {
    fail("theme.breadcrumb_artwork_invalid", field + " requires a workspace-relative .svg file.", field);
  }
  if (!file.endsWith(".svg")) {
    fail("theme.breadcrumb_artwork_invalid", "Artwork file '" + file + "' must have a .svg extension.", field);
  }
  const unknownKey = Object.keys(reference).find(key => key !== "file" && key !== "color");
  if (unknownKey !== undefined) {
    fail("theme.breadcrumb_artwork_invalid", "The reference to SVG file '" + file + "' has an unknown '" + unknownKey + "' field. Use 'file' and optionally 'color'.", field);
  }
  if (color !== "theme" && color !== "original") {
    fail("theme.breadcrumb_artwork_invalid", "SVG file '" + file + "' must use color 'theme' or 'original'.", field);
  }
  const bytes = await readWorkspaceFile(workspaceDir, file, BREADCRUMB_ARTWORK_MAX_BYTES)
    .catch(error => mapFileError(error, field, "theme.breadcrumb_artwork_invalid"));
  const imported = importBreadcrumbSvg(bytes.toString("utf8"), color === "theme");
  if ("reason" in imported) {
    fail("theme.breadcrumb_artwork_invalid", "SVG file '" + file + "' " + imported.reason + ". See 'taproot-site help appearance'.", field);
  }
  return imported.artwork;
}

/**
 * Import local source files before comparing or saving the frozen presentation: the breadcrumb marks become geometry,
 * and each `{ file }` entry of the artwork library becomes its stored form. `mediaManifest` is what `media upload`
 * recorded; a raster is saved by the id recorded there.
 */
export async function readBreadcrumbArtworkSettings(workspaceDir, settings, { mediaManifest } = {}) {
  const result = { ...settings };
  for (const name of BREADCRUMB_ARTWORK_FIELDS) {
    const reference = settings[name];
    if (reference === null || typeof reference !== "object" || !Object.hasOwn(reference, "file")) continue;
    result[name] = await resolveBreadcrumbFile(workspaceDir, name, reference);
  }
  const library = settings[ARTWORK_LIBRARY_FIELD];
  if (isPlainObject(library)) {
    // The limit is judged before any file is read, so an oversized library costs no reads.
    const names = Object.keys(library);
    if (names.length > ARTWORK_LIBRARY_MAX_ENTRIES) {
      const field = `taproot-styles.${ARTWORK_LIBRARY_FIELD}`;
      fail("theme.artwork_invalid", `${field}: The artwork library holds at most ${ARTWORK_LIBRARY_MAX_ENTRIES} images.`, field);
    }
    // No prototype, so a JSON `__proto__` key stays an own entry the validator can refuse.
    const resolved = Object.create(null);
    for (const [name, entry] of Object.entries(library)) {
      resolved[name] = isPlainObject(entry) && Object.hasOwn(entry, "file")
        ? await resolveLibraryFile(workspaceDir, name, entry, mediaManifest)
        : entry;
    }
    result[ARTWORK_LIBRARY_FIELD] = resolved;
  }
  return result;
}

async function findUploadedLibraryFile(workspaceDir, imageId, media) {
  for (const [file, record] of Object.entries(media)) {
    if (record?.imageId !== imageId || !Object.hasOwn(LIBRARY_RASTER_TYPES, extensionOf(file))) continue;
    const bytes = await readWorkspaceFile(workspaceDir, file, WORKSPACE_LIMITS.mediaBytes).catch(() => undefined);
    if (bytes !== undefined && record.contentHash === contentHash(bytes)) {
      return file;
    }
  }
  return undefined;
}

/**
 * `pull` writes a raster library entry as `{ file }` when the media manifest knows its image and the local file is
 * still the uploaded one, and as `{ imageId }` otherwise (TR01479). Anything the workspace cannot prove stays an id.
 */
export async function libraryForWorkspace(workspaceDir, library, mediaManifest) {
  if (!isPlainObject(library) || !isPlainObject(mediaManifest?.media)) return library;
  const written = {};
  for (const [name, entry] of Object.entries(library)) {
    written[name] = entry;
    if (!isPlainObject(entry) || typeof entry.imageId !== "string") continue;
    const file = await findUploadedLibraryFile(workspaceDir, entry.imageId, mediaManifest.media);
    if (file !== undefined) written[name] = { file };
  }
  return written;
}

function extensionOf(file) {
  const dot = file.lastIndexOf(".");
  return dot < 0 ? "" : file.slice(dot).toLowerCase();
}

const ARTWORK_REFERENCE_CODES = Object.freeze({ art_unknown: "theme.artwork_unknown", context_undeclared: "settings.context_unknown" });

/**
 * A divider drawn between rules or repeated turns as one piece, so only a half turn keeps it a horizontal line. The API
 * refuses the same pair (SurfaceThemeContexts), so a push never reaches it with a quarter turn (TR01482).
 */
function dividerRotationMessage(arrangement, rule) {
  if (arrangement !== "between-rules" && arrangement !== "repeat") return undefined;
  const parsed = rule === undefined || rule === "" ? undefined : parseArtworkUse(rule, artworkFieldSlot("horizontalRuleArtwork"));
  const rotate = parsed?.ok ? parsed.use.rotate ?? 0 : 0;
  if ([0, 180, -180].includes(rotate)) return undefined;
  return `taproot-styles.horizontalRuleArtwork.rotate must be 0 or 180 when horizontalRuleArrangement is ${arrangement}, `
    + "because the whole divider turns with it. Remove rotate, or use the art arrangement.";
}

function checkedSurfaces(input, library) {
  const parsed = parseSurfaceStyles(input, library);
  if (!parsed.ok) fail("theme.setting_invalid", parsed.message, "taproot-styles." + parsed.field);
  return parsed;
}

/**
 * Checks references and capacity against the final style. Omitted fields retain the site's value (`current`) and
 * empty strings clear it. Offline callers pass no `current`, so they check the workspace's own uses and library.
 */
export function requireArtworkReferences(style, current) {
  const stored = current?.styleSettings;
  const effective = field => Object.hasOwn(style, field) ? style[field] : stored?.[field];
  const library = effective(ARTWORK_LIBRARY_FIELD);
  const contexts = sharedDeclaredThemeContextNames(style.lightTheme, style.darkTheme);
  // Invalid layers are reported by the shape check. Valid layers must all contribute to the same capacity check.
  const layers = parsePageArtwork(effective(PAGE_ARTWORK_FIELD) ?? "");
  const footer = parseFooterArtwork(effective(FOOTER_ARTWORK_FIELD));
  const surfaces = checkedSurfaces(effective("surfaceStyles"), library ?? "");
  const uses = Object.fromEntries([
    ...surfaceArtworkUses(surfaces.value),
    ...ARTWORK_USE_FIELDS.map(field => [field, effective(field)]),
    ...(layers.ok ? pageArtworkItemUses(layers.layers) : []),
    ...(footer.ok ? footerArtworkUses(footer.layers).map(({ field, use }) => [field, use]) : []),
  ]);
  const problems = checkArtworkReferences(library, uses, contexts, true).map(({ field, code, message }) => ({
    code: ARTWORK_REFERENCE_CODES[code] ?? "theme.artwork_invalid",
    file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
    field: `taproot-styles.${field.startsWith(`${FOOTER_ARTWORK_FIELD}[`) ? footerArtworkReferenceField({ field, code }) : field}`,
    message: code === "art_unknown" ? `${message} Add it to artworkLibrary, or name an entry it has.` : message,
  }));
  const rotation = dividerRotationMessage(effective("horizontalRuleArrangement"), effective("horizontalRuleArtwork"));
  if (rotation !== undefined) {
    problems.push({
      code: "theme.artwork_invalid",
      file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
      field: "taproot-styles.horizontalRuleArtwork",
      message: rotation,
    });
  }
  if (problems.length === 0) return;
  throw new SiteAuthoringError(problems[0].code, problems[0].message, { field: problems[0].field }).withProblems(problems);
}

function checkedScalar(definition, settings, knownImageIds) {
  return validateScalar(definition, appearanceScalarInput(definition, settings?.[definition.name]), knownImageIds, settings);
}

/** Optional report evidence can be checked independently of other settings groups. */
export function validateAppearanceScalarGroup(settingsType, settings, knownImageIds) {
  if (settingsType === SETTINGS_TYPE_TAPROOT_STYLES) refuseRetiredScalarFonts(settings);
  for (const definition of APPEARANCE_SCALAR_FIELDS) {
    if (definition.settingsType === settingsType && shouldWriteScalar(definition, settings)) {
      checkedScalar(definition, settings, knownImageIds);
    }
  }
  return settings;
}

function shouldWriteScalar(definition, settings) {
  return !definition.onlyIfPresent || (Object.hasOwn(settings, definition.name) && settings[definition.name] !== undefined);
}

export function buildAppearanceScalarOperations(documents, knownImageIds) {
  if (!(knownImageIds instanceof Set)) {
    throw new TypeError("Appearance validation requires the known site-owned image identities.");
  }
  refuseRetiredScalarFonts(documents[SETTINGS_TYPE_TAPROOT_STYLES]);
  return APPEARANCE_SCALAR_FIELDS.filter((definition) =>
    shouldWriteScalar(definition, documents[definition.settingsType])
  ).map((definition) => ({
    settingsType: definition.settingsType,
    setting: definition.name,
    value: checkedScalar(definition, documents[definition.settingsType], knownImageIds),
  }));
}

export function footerPresentationOverlay(workspaceFooter) {
  if (workspaceFooter === null || typeof workspaceFooter !== "object" || Array.isArray(workspaceFooter)) {
    fail(
      "theme.footer_missing",
      "site-publishing-preferences.footerSettings is missing. Run 'taproot-site pull' again.",
      "site-publishing-preferences.footerSettings",
    );
  }
  refuseRetiredFooterColors(workspaceFooter);
  for (const name of ["light", "dark"]) {
    const scheme = workspaceFooter[name];
    if (scheme === null || typeof scheme !== "object" || Array.isArray(scheme)) {
      fail(
        "theme.footer_invalid",
        `footerSettings.${name} must be an object.`,
        `footerSettings.${name}`,
      );
    }
  }
  return Object.fromEntries(APPEARANCE_FOOTER_FIELDS.map(definition => [
    definition.name,
    validateScalar(
      { ...definition, path: `footerSettings.${definition.name}` },
      workspaceFooter[definition.name] === undefined ? definition.default : workspaceFooter[definition.name],
    ),
  ]));
}
