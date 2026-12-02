import { ARTICLE_APPEARANCE_CONTRACT, ARTICLE_APPEARANCE_FIELDS, isArticleAppearanceValue } from "./article-appearance.js";
import {
  BLOCK_SPACINGS,
  DEFAULT_BLOCK_SPACING,
  HEADING_SPACING_FIELDS,
  HEADING_SPACING_MAX,
  HEADING_SPACING_MIN,
  HEADING_SPACING_STEP,
  isHeadingSpacing,
} from "./block-flow.js";
import {
  BREADCRUMB_SEPARATOR_DEFAULT,
  BREADCRUMB_SEPARATOR_STYLES,
  BREADCRUMB_TRAIL_END_DEFAULT,
  BREADCRUMB_TRAIL_ENDS,
} from "./breadcrumb-separators.js";
import { BREADCRUMB_ARTWORK_FIELDS, BREADCRUMB_ARTWORK_MAX_BYTES, importBreadcrumbSvg, parseBreadcrumbArtwork } from "./breadcrumb-artwork.js";
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "./brand-color.js";
import { AUTHORED_TAG_SLUG, authoredTagSlug, validateAuthoredTagNames } from "./authored-tag-names.js";
import { CONTENT_INSET_OPTIONS, DEFAULT_CONTENT_INSET } from "./content-inset.js";
import { hasControlCharacter, isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { FOOTER_PRESENTATION_FIELDS } from "./footer-content.js";
import { LATEST_POSTS_INTERACTIONS, LISTING_CARD_BORDER_WIDTH_MAX } from "./latest-posts-settings.js";
import { DEFAULT_PAGE_TAG_BADGES, PAGE_TAG_BADGE_MODES } from "./page-tag-badge-modes.js";
import { refuseRetiredFooterColors } from "./footer-contract.js";
import { HEADER_HEIGHT_MULTIPLIER_LIMITS, LOGO_VARIANTS, parseHeaderHeightMultiplier } from "./header-presentation.js";
import {
  DEFAULT_RECIPE_JUMP_CONTROL,
  DEFAULT_RECIPE_TAGS_ICON,
  DEFAULT_RECIPE_TAGS_CONTENT,
  RECIPE_TAGS_CONTENT,
  RECIPE_JUMP_CONTROLS,
  RECIPE_TAGS_ICONS,
} from "./recipe-page-options.js";
import {
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./settings-catalog.js";
import { HEADER_BRAND_COLOR_TOKENS, requireAppearanceColor } from "./theme-validation.js";

import { readWorkspaceFile } from "./workspace.js";

export const APPEARANCE_FILES = Object.freeze({
  [SETTINGS_TYPE_TAPROOT_STYLES]: "settings/taproot-styles.json",
  [SETTINGS_TYPE_BRAND]: "settings/brand.json",
  [SETTINGS_TYPE_SITE_HEADER]: "settings/site-header.json",
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: "settings/site-publishing-preferences.json",
});

// Declaration order is both mutation order and help order. Adding a writable
// scalar therefore changes one executable registry instead of a validator,
// request mapper, and prose list independently.
export const APPEARANCE_SCALAR_FIELDS = Object.freeze([
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "defaultScheme",
    path: "taproot-styles.defaultScheme",
    type: "enum",
    values: Object.freeze(["system", "light", "dark"]),
    default: "light",
  }),
  // The names come from the synced block-flow rules, so a spacing the page
  // has no scale for can never pass validation (TR01328).
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "blockSpacing",
    path: "taproot-styles.blockSpacing",
    type: "enum",
    values: Object.freeze(Object.keys(BLOCK_SPACINGS)),
    default: DEFAULT_BLOCK_SPACING,
  }),
  ...ARTICLE_APPEARANCE_FIELDS.map(name => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: `taproot-styles.${name}`,
    type: "article-appearance",
    ...ARTICLE_APPEARANCE_CONTRACT[name],
    optional: true,
    onlyIfPresent: true,
    default: "",
  })),
  ...HEADING_SPACING_FIELDS.map((name) => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: `taproot-styles.${name}`,
    type: "heading-spacing",
    minimum: HEADING_SPACING_MIN,
    maximum: HEADING_SPACING_MAX,
    step: HEADING_SPACING_STEP,
    default: "",
  })),
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "contentInset",
    path: "taproot-styles.contentInset",
    type: "enum",
    values: CONTENT_INSET_OPTIONS,
    default: DEFAULT_CONTENT_INSET,
    emptyIsDefault: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "breadcrumbSeparator",
    path: "taproot-styles.breadcrumbSeparator",
    type: "enum",
    values: BREADCRUMB_SEPARATOR_STYLES,
    default: BREADCRUMB_SEPARATOR_DEFAULT,
    emptyIsDefault: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "breadcrumbTrailEnd",
    path: "taproot-styles.breadcrumbTrailEnd",
    type: "enum",
    values: BREADCRUMB_TRAIL_ENDS,
    default: BREADCRUMB_TRAIL_END_DEFAULT,
    emptyIsDefault: true,
  }),
  ...BREADCRUMB_ARTWORK_FIELDS.map(name => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: "taproot-styles." + name,
    type: "breadcrumb-artwork",
    optional: true,
    default: "",
  })),
  ...["lightLogoId", "darkLogoId", "lightCompactLogoId", "darkCompactLogoId", "lightCanvasImageId", "darkCanvasImageId"]
    .map((name) =>
      Object.freeze({
        settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
        name,
        path: `taproot-styles.${name}`,
        type: "site-owned-image-id",
        optional: name === "lightCompactLogoId" || name === "darkCompactLogoId",
        default: "",
      })
    ),
  ...["lightCanvasImageOpacity", "darkCanvasImageOpacity"].map((name) =>
    Object.freeze({
      settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
      name,
      path: `taproot-styles.${name}`,
      type: "number",
      minimum: 0,
      maximum: 1,
      default: 1,
    })
  ),
  Object.freeze({
    settingsType: SETTINGS_TYPE_BRAND,
    name: "faviconId",
    path: "brand.faviconId",
    type: "site-owned-image-id",
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "logoVariant",
    path: "site-header.logoVariant",
    type: "enum",
    values: LOGO_VARIANTS,
    optional: true,
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "context",
    path: "site-header.context",
    type: "theme-context",
    optional: true,
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "headerLayout",
    path: "site-header.headerLayout",
    type: "enum",
    values: Object.freeze(["standard", "centered-brand", "minimal", "centered-menu"]),
    default: "standard",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "headerWidth",
    path: "site-header.headerWidth",
    type: "enum",
    values: Object.freeze(["contained", "wide"]),
    default: "contained",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "navDrawerStyle",
    path: "site-header.navDrawerStyle",
    type: "enum",
    values: Object.freeze(["panel", "full-screen"]),
    default: "full-screen",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "navDrawerTransition",
    path: "site-header.navDrawerTransition",
    type: "enum",
    values: Object.freeze(["fade", "slide-down", "slide-up", "slide-left", "slide-right"]),
    default: "fade",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "brandText",
    path: "site-header.brandText",
    type: "plain-text",
    maximumLength: 120,
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "logoAlt",
    path: "site-header.logoAlt",
    type: "plain-text",
    maximumLength: 160,
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "navMenuDisplay",
    path: "site-header.navMenuDisplay",
    type: "enum",
    values: Object.freeze(["auto", "drawer"]),
    default: "auto",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "headerPosition",
    path: "site-header.headerPosition",
    type: "enum",
    values: Object.freeze(["normal", "sticky", "fixed"]),
    default: "normal",
  }),
  ...["headerHeightMultiplier", "headerMinHeightMultiplier"].map(name =>
    Object.freeze({
      settingsType: SETTINGS_TYPE_SITE_HEADER,
      name,
      path: `site-header.${name}`,
      type: "header-height-multiplier",
      ...HEADER_HEIGHT_MULTIPLIER_LIMITS,
      optional: true,
      default: "",
    })
  ),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "showThemeToggle",
    path: "site-header.showThemeToggle",
    type: "boolean",
    default: false,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "showBrandText",
    path: "site-header.showBrandText",
    type: "boolean",
    default: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "brandLogoSize",
    path: "site-header.brandLogoSize",
    type: "enum",
    values: Object.freeze(["standard", "large", "full"]),
    default: "standard",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    name: "brandHoverGrow",
    path: "site-header.brandHoverGrow",
    type: "boolean",
    default: false,
  }),
  ...["brandColor", "lightBrandColor", "darkBrandColor"].map((name) =>
    Object.freeze({
      settingsType: SETTINGS_TYPE_SITE_HEADER,
      name,
      path: `site-header.${name}`,
      type: "appearance-color",
      allowedTokens: HEADER_BRAND_COLOR_TOKENS,
      default: "",
    })
  ),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "codeCopyEnabled",
    path: "site-publishing-preferences.codeCopyEnabled",
    type: "boolean",
    default: false,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "recipeJumpControl",
    path: "site-publishing-preferences.recipeJumpControl",
    type: "enum",
    values: RECIPE_JUMP_CONTROLS,
    default: DEFAULT_RECIPE_JUMP_CONTROL,
    emptyIsDefault: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "recipeTagsIcon",
    path: "site-publishing-preferences.recipeTagsIcon",
    type: "enum",
    values: RECIPE_TAGS_ICONS,
    default: DEFAULT_RECIPE_TAGS_ICON,
    emptyIsDefault: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "recipeTagsContent",
    path: "site-publishing-preferences.recipeTagsContent",
    type: "enum",
    values: RECIPE_TAGS_CONTENT,
    default: DEFAULT_RECIPE_TAGS_CONTENT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  ...["recipeTagsBarBackground", "recipeTagsBarBorderColor", "recipeTagsBarColor"].map(name =>
    Object.freeze({
      settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
      name,
      path: `site-publishing-preferences.${name}`,
      type: "appearance-color",
      allowedTokens: RECIPE_TAGS_BAR_COLOR_TOKENS,
      default: "",
      optional: true,
      onlyIfPresent: true,
    })
  ),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "listingCardInteraction",
    path: "site-publishing-preferences.listingCardInteraction",
    type: "enum",
    values: LATEST_POSTS_INTERACTIONS,
    default: LATEST_POSTS_INTERACTIONS[0],
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "listingCardBorderWidth",
    path: "site-publishing-preferences.listingCardBorderWidth",
    type: "number",
    integer: true,
    minimum: 0,
    maximum: LISTING_CARD_BORDER_WIDTH_MAX,
    default: 1,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "listingCardContext",
    path: "site-publishing-preferences.listingCardContext",
    type: "theme-context",
    default: "",
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "recipeMetadataDestinations",
    path: "site-publishing-preferences.recipeMetadataDestinations",
    type: "tag-destinations",
    onlyIfPresent: true,
    optional: true,
    default: Object.freeze({}),
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "pageTagBadges",
    path: "site-publishing-preferences.pageTagBadges",
    type: "enum",
    values: PAGE_TAG_BADGE_MODES,
    default: DEFAULT_PAGE_TAG_BADGES,
    emptyIsDefault: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "tagDestinations",
    path: "site-publishing-preferences.tagDestinations",
    type: "tag-destinations",
    onlyIfPresent: true,
    optional: true,
    default: Object.freeze({}),
  }),
]);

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

export const APPEARANCE_FOOTER_FIELDS = Object.freeze(FOOTER_PRESENTATION_FIELDS.map(name =>
  Object.freeze({
    file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES],
    path: `settings.footerSettings.${name}`,
    name,
    ...(name === "context" ? { type: "theme-context" } : { type: "enum", values: LOGO_VARIANTS }),
    optional: true,
    default: "",
  })
));

export const APPEARANCE_IMAGE_FIELDS = Object.freeze(
  APPEARANCE_SCALAR_FIELDS.filter((field) => field.type === "site-owned-image-id"),
);

export function appearanceImageIds(documents) {
  return [
    ...new Set(
      APPEARANCE_IMAGE_FIELDS
        .map((field) => documents[field.settingsType]?.[field.name])
        .filter((value) => isCanonicalUuid(value)),
    ),
  ].sort();
}

function fail(code, message, field) {
  throw new SiteAuthoringError(code, message, { field });
}

function requireString(value, field, maximum = 256 * 1024) {
  if (typeof value !== "string" || value.length > maximum || hasControlCharacter(value)) {
    fail("theme.setting_invalid", `${field} must be a bounded printable string.`, field);
  }
  return value;
}

const recipeMetadataDestinationPath = "site-publishing-preferences.recipeMetadataDestinations";

export function normalizeTagDestinations(value, path = "site-publishing-preferences.tagDestinations") {
  if (value === undefined) return {};
  const metadata = path === recipeMetadataDestinationPath;
  const label = metadata ? "Recipe metadata value" : "Tag";
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail("theme.tag_destinations_invalid", path + " maps names to page resource IDs.", path);
  }
  const destinations = new Map();
  for (const [name, resourceId] of Object.entries(value)) {
    const field = path + "." + name;
    if (!metadata) {
      const names = validateAuthoredTagNames([name]);
      if ("field" in names) fail("theme.tag_destinations_invalid", names.reason, field);
    }
    const slug = authoredTagSlug(name);
    if (metadata && (!AUTHORED_TAG_SLUG.test(slug) || slug.length > 100 || /[\p{Cc}\p{Cs}]/u.test(name))) {
      fail("theme.tag_destinations_invalid", "Use a metadata value that forms a slug of up to 100 characters.", field);
    }
    if (destinations.has(slug)) fail("theme.tag_destinations_invalid", label + " '" + name + "' is listed more than once.", field);
    if (!isCanonicalUuid(resourceId) || resourceId === "00000000-0000-0000-0000-000000000000") {
      fail("theme.tag_destination_page_invalid", label + " '" + name + "' needs a lowercase page resource ID from pull.", field);
    }
    destinations.set(slug, resourceId);
  }
  return Object.fromEntries([...destinations].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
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

function validateScalar(definition, value, knownImageIds) {
  switch (definition.type) {
    case "tag-destinations":
      return JSON.stringify(normalizeTagDestinations(value, definition.path));
    case "breadcrumb-artwork": {
      if (value === "") return "";
      const artwork = parseBreadcrumbArtwork(value);
      if (artwork === undefined) {
        fail("theme.breadcrumb_artwork_invalid", definition.path + " requires a supported SVG file or artwork from pull. See 'taproot-site help appearance'.", definition.path);
      }
      return JSON.stringify(artwork);
    }
    case "article-appearance":
      if (!isArticleAppearanceValue(definition.name, value)) {
        const choices = definition.values?.join(", ")
          ?? `a numeric string from ${definition.min} through ${definition.max}${definition.decimalPlaces ? "" : " (whole numbers)"}`;
        fail("theme.setting_invalid", `${definition.path} must be empty or one of these values: ${choices}.`, definition.path);
      }
      return value;
    case "heading-spacing":
      if (value !== "" && !isHeadingSpacing(value)) {
        fail(
          "theme.setting_invalid",
          `${definition.path} must be empty or a canonical string from ${definition.minimum} through ${definition.maximum} in ${definition.step} rem steps.`,
          definition.path,
        );
      }
      return value;
    case "header-height-multiplier": {
      const height = parseHeaderHeightMultiplier(value);
      if (!height) {
        fail(
          "theme.setting_invalid",
          `${definition.path} must be a string from 1.0 through 5.0 in 0.1 steps.`,
          definition.path,
        );
      }
      return height.canonical;
    }
    case "enum":
      if (typeof value !== "string" || !definition.values.includes(value)) {
        fail(
          "theme.setting_invalid",
          `${definition.path} must be one of ${definition.values.join(", ")}.`,
          definition.path,
        );
      }
      return value;
    case "string":
      return requireString(value, definition.path);
    case "theme-context":
      if (typeof value !== "string") {
        fail(
          "settings.context_unknown",
          `${definition.path} must name a shared theme context or be empty.`,
          definition.path,
        );
      }
      return value;
    case "plain-text": {
      const text = requireString(value, definition.path, definition.maximumLength);
      if ([...text].some((character) => character === "<" || character === ">" || character === "\"")) {
        fail("theme.setting_invalid", `${definition.path} cannot contain markup-breaking characters.`, definition.path);
      }
      return text;
    }
    case "site-owned-image-id":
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
    case "number":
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
    case "boolean":
      if (typeof value !== "boolean") {
        fail("theme.setting_invalid", `${definition.path} must be true or false.`, definition.path);
      }
      return String(value);
    case "appearance-color":
      return requireAppearanceColor(value, definition.allowedTokens, definition.path);
    default:
      throw new TypeError(`Unknown appearance field type '${definition.type}'.`);
  }
}

/** Compare authored aliases and omitted optional fields with the same values sent to Taproot. */
export function appearanceScalarInput(definition, value) {
  if (value === "" && definition.emptyIsDefault) return definition.default;
  const input = value === undefined && definition.optional ? definition.default : value;
  if (definition.type === "header-height-multiplier") return parseHeaderHeightMultiplier(input)?.canonical ?? input;
  return input;
}

/** Import local source files before comparing or saving the frozen presentation. */
export async function readBreadcrumbArtworkSettings(workspaceDir, settings) {
  const result = { ...settings };
  for (const name of BREADCRUMB_ARTWORK_FIELDS) {
    const reference = settings[name];
    if (reference === null || typeof reference !== "object" || !Object.hasOwn(reference, "file")) continue;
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
    let bytes;
    try {
      bytes = await readWorkspaceFile(workspaceDir, file, BREADCRUMB_ARTWORK_MAX_BYTES);
    } catch (error) {
      if (error instanceof SiteAuthoringError) {
        fail("theme.breadcrumb_artwork_invalid", error.message, field);
      }
      throw error;
    }
    const imported = importBreadcrumbSvg(bytes.toString("utf8"), color === "theme");
    if ("reason" in imported) {
      fail("theme.breadcrumb_artwork_invalid", "SVG file '" + file + "' " + imported.reason + ". See 'taproot-site help appearance'.", field);
    }
    result[name] = imported.artwork;
  }
  return result;
}

function checkedScalar(definition, settings, knownImageIds) {
  return validateScalar(definition, appearanceScalarInput(definition, settings?.[definition.name]), knownImageIds);
}

/** Optional report evidence can be checked independently of other settings groups. */
export function validateAppearanceScalarGroup(settingsType, settings, knownImageIds) {
  if (settingsType === SETTINGS_TYPE_TAPROOT_STYLES) refuseRetiredScalarFonts(settings);
  for (const definition of APPEARANCE_SCALAR_FIELDS) {
    if (definition.settingsType === settingsType) checkedScalar(definition, settings, knownImageIds);
  }
  return settings;
}

export function buildAppearanceScalarOperations(documents, knownImageIds) {
  if (!(knownImageIds instanceof Set)) {
    throw new TypeError("Appearance validation requires the known site-owned image identities.");
  }
  refuseRetiredScalarFonts(documents[SETTINGS_TYPE_TAPROOT_STYLES]);
  return APPEARANCE_SCALAR_FIELDS.filter((definition) =>
    !definition.onlyIfPresent || Object.hasOwn(documents[definition.settingsType], definition.name)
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
