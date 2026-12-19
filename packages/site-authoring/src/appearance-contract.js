import { parseSurfaceStyles, surfaceArtworkUses } from "./_shared/surface-styles.js";
import {
  ARTICLE_APPEARANCE_CONTRACT,
  ARTICLE_APPEARANCE_FIELDS,
  isArticleAppearanceValue,
  isReadingLayoutField,
  normalizeReadingLayoutValue,
} from "./_shared/article-appearance.js";
import {
  BLOCK_SPACINGS,
  DEFAULT_BLOCK_SPACING,
  HEADING_SPACING_FIELDS,
  HEADING_SPACING_MAX,
  HEADING_SPACING_MIN,
  HEADING_SPACING_STEP,
  isHeadingSpacing,
} from "./_shared/block-flow.js";
import {
  BREADCRUMB_ALIGNMENT_DEFAULT,
  BREADCRUMB_ALIGNMENTS,
  BREADCRUMB_WIDTH_DEFAULT,
  BREADCRUMB_WIDTHS,
  BREADCRUMB_SEPARATOR_DEFAULT,
  BREADCRUMB_SEPARATOR_STYLES,
  BREADCRUMB_TRAIL_END_DEFAULT,
  BREADCRUMB_TRAIL_ENDS,
} from "./_shared/breadcrumb-separators.js";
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
import { PLACE_TAXONOMY_FIELD, parsePlaceTaxonomy } from "./_shared/place-taxonomy.js";
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "./_shared/brand-color.js";
import {
  FOOTER_ARTWORK_FIELD,
  footerArtworkReferenceField,
  footerArtworkUses,
  parseFooterArtwork,
} from "./_shared/footer-artwork.js";
import { AUTHORED_TAG_SLUG, authoredTagSlug, validateAuthoredTagNames } from "./_shared/authored-tag-names.js";
import { CONTENT_INSET_OPTIONS, DEFAULT_CONTENT_INSET } from "./_shared/content-inset.js";
import { hasControlCharacter, isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { parseJsonWithDuplicateGuard } from "./json-guard.js";
import { FOOTER_PRESENTATION_FIELDS } from "./_shared/footer-content.js";
import {
  LATEST_POSTS_INTERACTIONS,
  LISTING_CARD_BORDER_WIDTH_MAX,
  LISTING_CARD_IMAGE_SHAPE_DEFAULT,
  LISTING_CARD_IMAGE_SHAPES,
  LISTING_CARD_LAYOUT_DEFAULT,
  LISTING_CARD_LAYOUTS,
} from "./_shared/latest-posts-settings.js";
import {
  DEFAULT_PLACE_CARD_LAYOUT,
  DEFAULT_PLACE_CARD_WIDTH,
  DEFAULT_PLACE_VERDICT_POSITION,
  DEFAULT_PLACE_VERDICT_ALIGNMENT,
  DEFAULT_PLACE_VERDICT_LABEL,
  DEFAULT_SAVE_BUTTON_ALIGNMENT,
  PLACE_CARD_LAYOUTS,
  PLACE_CARD_WIDTHS,
  PLACE_VERDICT_POSITIONS,
  PLACE_VERDICT_ALIGNMENTS,
  PLACE_VERDICT_LABELS,
  SAVE_BUTTON_ALIGNMENTS,
} from "./_shared/place-review-options.js";
import { DEFAULT_SAVE_BUTTON_STYLE, SAVE_BUTTON_STYLES } from "./_shared/save-button-styles.js";
import { DEFAULT_PAGE_TAG_BADGES, PAGE_TAG_BADGE_MODES } from "./_shared/page-tag-badge-modes.js";
import { refuseRetiredFooterColors } from "./footer-contract.js";
import { HEADER_HEIGHT_MULTIPLIER_LIMITS, LOGO_VARIANTS, parseHeaderHeightMultiplier } from "./_shared/header-presentation.js";
import {
  DEFAULT_RECIPE_JUMP_CONTROL,
  DEFAULT_RECIPE_TAGS_ICON,
  DEFAULT_RECIPE_TAGS_CONTENT,
  RECIPE_TAGS_CONTENT,
  RECIPE_JUMP_CONTROLS,
  RECIPE_TAGS_ICONS,
} from "./_shared/recipe-page-options.js";
import {
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./settings-catalog.js";
import { normalizeFormWidth } from "./_shared/form-placement-presentation.js";
import { contentHash } from "./image-metadata.js";
import { sharedDeclaredThemeContextNames } from "./_shared/theme-contexts.js";
import { HEADER_BRAND_COLOR_TOKENS, requireAppearanceColor } from "./theme-validation.js";

import { readWorkspaceFile, WORKSPACE_LIMITS } from "./workspace.js";

export const APPEARANCE_FILES = Object.freeze({
  [SETTINGS_TYPE_TAPROOT_STYLES]: "settings/taproot-styles.json",
  [SETTINGS_TYPE_BRAND]: "settings/brand.json",
  [SETTINGS_TYPE_SITE_HEADER]: "settings/site-header.json",
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: "settings/site-publishing-preferences.json",
});

export const ARTWORK_SETTINGS = new Set([ARTWORK_LIBRARY_FIELD, ...ARTWORK_USE_FIELDS, PAGE_ARTWORK_FIELD, FOOTER_ARTWORK_FIELD, "surfaceStyles"]);

export function duplicateArtworkProperty(setting) {
  const field = setting === undefined ? "taproot-styles" : `taproot-styles.${setting}`;
  return new SiteAuthoringError("theme.artwork_invalid", `${field} cannot repeat a property.`, { field });
}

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
  ...ARTICLE_APPEARANCE_FIELDS.map(name => {
    const contract = ARTICLE_APPEARANCE_CONTRACT[name];
    return Object.freeze({
      settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
      name,
      path: `taproot-styles.${name}`,
      type: "article-appearance",
      ...contract,
      ...(contract.step === undefined ? {} : { minimum: contract.min, maximum: contract.max }),
      optional: true,
      onlyIfPresent: true,
      default: "",
    });
  }),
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
  ...[
    ["breadcrumbWidth", BREADCRUMB_WIDTHS, BREADCRUMB_WIDTH_DEFAULT],
    ["breadcrumbAlignment", BREADCRUMB_ALIGNMENTS, BREADCRUMB_ALIGNMENT_DEFAULT],
  ].map(([name, values, defaultValue]) => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: `taproot-styles.${name}`,
    type: "enum",
    values,
    default: defaultValue,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  })),
  ...BREADCRUMB_ARTWORK_FIELDS.map(name => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: "taproot-styles." + name,
    type: "breadcrumb-artwork",
    optional: true,
    default: "",
  })),
  // The library and the slots that hold a use of it are sent only when the workspace file carries them, so a push
  // that leaves artwork out never clears it, and an older server never sees a field it lacks (TR01473, TR01479).
  ...[ARTWORK_LIBRARY_FIELD, ...ARTWORK_USE_FIELDS].map(name => Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name,
    path: "taproot-styles." + name,
    type: name === ARTWORK_LIBRARY_FIELD ? "artwork-library" : name === ARTWORK_VERDICT_FIELD ? "verdict-artwork" : "artwork-use",
    optional: true,
    onlyIfPresent: true,
    default: "",
  })),
  // The page layers are sent only when the workspace file carries them, as the artwork slots are (TR01480).
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: PAGE_ARTWORK_FIELD,
    path: `taproot-styles.${PAGE_ARTWORK_FIELD}`,
    type: "page-artwork",
    optional: true,
    onlyIfPresent: true,
    default: "",
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: "surfaceStyles",
    path: "taproot-styles.surfaceStyles",
    type: "surface-styles",
    optional: true,
    onlyIfPresent: true,
  }),
  // The footer's layers: an array in the workspace, canonical JSON text on the wire. Like the slots above, a workspace
  // that leaves the key out never clears or sends it (TR01481).
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    name: FOOTER_ARTWORK_FIELD,
    path: "taproot-styles." + FOOTER_ARTWORK_FIELD,
    type: "footer-artwork",
    optional: true,
    onlyIfPresent: true,
    default: "",
  }),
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
    name: "codeHighlightingEnabled",
    path: "site-publishing-preferences.codeHighlightingEnabled",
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
  ...["recipeTagsBarBackground", "recipeTagsBarBorderColor", "recipeTagsBarColor", "formBoxBorderColor"].map(name =>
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
    name: "formBoxWidth",
    path: "site-publishing-preferences.formBoxWidth",
    type: "form-width",
    optional: true,
    onlyIfPresent: true,
  }),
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
    name: "listingCardLayout",
    path: "site-publishing-preferences.listingCardLayout",
    type: "enum",
    values: LISTING_CARD_LAYOUTS,
    default: LISTING_CARD_LAYOUT_DEFAULT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "listingCardImageShape",
    path: "site-publishing-preferences.listingCardImageShape",
    type: "enum",
    values: LISTING_CARD_IMAGE_SHAPES,
    default: LISTING_CARD_IMAGE_SHAPE_DEFAULT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeCardContext",
    path: "site-publishing-preferences.placeCardContext",
    type: "theme-context",
    default: "",
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeVerdictContext",
    path: "site-publishing-preferences.placeVerdictContext",
    type: "theme-context",
    default: "",
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "saveButtonStyle",
    path: "site-publishing-preferences.saveButtonStyle",
    type: "enum",
    values: SAVE_BUTTON_STYLES,
    default: DEFAULT_SAVE_BUTTON_STYLE,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "saveButtonContext",
    path: "site-publishing-preferences.saveButtonContext",
    type: "theme-context",
    default: "",
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "saveButtonAlignment",
    path: "site-publishing-preferences.saveButtonAlignment",
    type: "enum",
    values: SAVE_BUTTON_ALIGNMENTS,
    default: DEFAULT_SAVE_BUTTON_ALIGNMENT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  // What the place card holds and where the verdict sits (TR01482).
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeCardLayout",
    path: "site-publishing-preferences.placeCardLayout",
    type: "enum",
    values: PLACE_CARD_LAYOUTS,
    default: DEFAULT_PLACE_CARD_LAYOUT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeCardWidth",
    path: "site-publishing-preferences.placeCardWidth",
    type: "enum",
    values: PLACE_CARD_WIDTHS,
    default: DEFAULT_PLACE_CARD_WIDTH,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeVerdictLabel",
    path: "site-publishing-preferences.placeVerdictLabel",
    type: "enum",
    values: PLACE_VERDICT_LABELS,
    default: DEFAULT_PLACE_VERDICT_LABEL,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeVerdictAlignment",
    path: "site-publishing-preferences.placeVerdictAlignment",
    type: "enum",
    values: PLACE_VERDICT_ALIGNMENTS,
    default: DEFAULT_PLACE_VERDICT_ALIGNMENT,
    emptyIsDefault: true,
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: PLACE_TAXONOMY_FIELD,
    path: "site-publishing-preferences.placeTaxonomy",
    type: "place-taxonomy",
    default: Object.freeze({}),
    optional: true,
    onlyIfPresent: true,
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    name: "placeVerdictPosition",
    path: "site-publishing-preferences.placeVerdictPosition",
    type: "enum",
    values: PLACE_VERDICT_POSITIONS,
    default: DEFAULT_PLACE_VERDICT_POSITION,
    emptyIsDefault: true,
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
    if (typeof value !== "string" || !definition.values.includes(value)) {
      fail(
        "theme.setting_invalid",
        `${definition.path} must be one of ${definition.values.join(", ")}.`,
        definition.path,
      );
    }
    return value;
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

const CANONICAL_ARTWORK_INPUTS = Object.freeze({
  // Both sides of a comparison take the canonical object, so key order and an empty library never read as a change.
  "artwork-library"(input) {
    const parsed = parseArtworkLibrary(input);
    return parsed.ok ? (parsed.canonical === "" ? "" : parsed.library) : input;
  },
  "artwork-use"(input, definition) {
    const parsed = parseArtworkUse(input, artworkFieldSlot(definition.name));
    return parsed.ok ? parsed.use : input;
  },
  // The canonical object, so `{ "items": [] }` and an unset value compare equal. A value that fails to parse is
  // returned as written, so the shape check refuses it instead of reading it as a clear.
  "page-artwork"(input) {
    const parsed = parsePageArtwork(input);
    if (!parsed.ok) return input;
    return parsed.canonical === "" ? "" : JSON.parse(parsed.canonical);
  },
  "verdict-artwork"(input) {
    const parsed = parseVerdictArtwork(input);
    return parsed.ok ? parsed.verdict : input;
  },
  "surface-styles"(input, definition) {
    if (input === undefined) return {};
    if (!isPlainObject(input)) return input;
    const parsed = parseSurfaceStyles(input);
    if (parsed.ok && parsed.canonical === "" && Object.keys(input).length > 0) {
      fail("theme.setting_invalid", definition.path + " contains only empty maps. Use {} to clear all surface styles or omit the setting to keep them.", definition.path);
    }
    return parsed.ok ? parsed.value : input;
  },
  // The canonical layers, so key order and `[]` against an unset field never read as a change.
  "footer-artwork"(input) {
    const parsed = parseFooterArtwork(input);
    return parsed.ok ? parsed.layers : input;
  },
});

function canonicalArtworkInput(definition, input) {
  if (!Object.hasOwn(CANONICAL_ARTWORK_INPUTS, definition.type)) return input;
  return CANONICAL_ARTWORK_INPUTS[definition.type](input, definition);
}

function canonicalTaxonomyInput(definition, input) {
  if (typeof input === "string" && input !== "") {
    const invalid = () => new SiteAuthoringError("theme.setting_invalid",
      `${definition.path} must contain one value for each category or tag.`, { field: definition.path });
    parseJsonWithDuplicateGuard(input, { onDuplicate: invalid, onInvalid: invalid });
  }
  return parsePlaceTaxonomy(input) ?? input;
}

function checkedArtworkInput(definition, input) {
  const canonical = canonicalArtworkInput(definition, input);
  // Leave invalid values for the shape and size checks. For accepted serialized values, inspect the original
  // text so a duplicate cannot silently replace or clear artwork in the canonical value.
  if (typeof input === "string" && input !== "" && canonical !== input) {
    parseJsonWithDuplicateGuard(input, {
      onDuplicate: () => duplicateArtworkProperty(definition.name),
      onInvalid: () => new SiteAuthoringError(
        "theme.artwork_invalid", `${definition.path} must be valid artwork JSON.`, { field: definition.path },
      ),
    });
  }
  return canonical;
}

const CANONICAL_SCALAR_INPUTS = Object.freeze({
  "header-height-multiplier": input => parseHeaderHeightMultiplier(input)?.canonical ?? input,
  "form-width": input => normalizeFormWidth(input) ?? input,
});

/** Compare authored aliases and omitted optional fields with the same values sent to Taproot. */
export function appearanceScalarInput(definition, value) {
  if (value === "" && definition.emptyIsDefault) return definition.default;
  const input = value === undefined && definition.optional ? definition.default : value;
  const canonicalize = CANONICAL_SCALAR_INPUTS[definition.type];
  if (canonicalize !== undefined) return canonicalize(input);
  if (isReadingLayoutField(definition.name) && isArticleAppearanceValue(definition.name, input)) {
    return normalizeReadingLayoutValue(definition.name, input);
  }
  if (definition.name === PLACE_TAXONOMY_FIELD) return canonicalTaxonomyInput(definition, input);
  if (!ARTWORK_SETTINGS.has(definition.name)) return input;

  return checkedArtworkInput(definition, input);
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
