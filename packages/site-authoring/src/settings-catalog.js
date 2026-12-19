import { parseTheme } from "@taprootio/espalier/shared/theme";

import { ARTICLE_APPEARANCE_FIELDS, isReadingLayoutField, normalizeReadingLayoutValue } from "./_shared/article-appearance.js";
import { HEADING_SPACING_FIELDS, normalizeHeadingSpacing } from "./_shared/block-flow.js";
import {
  ARTWORK_LIBRARY_FIELD,
  ARTWORK_VERDICT_FIELD,
  artworkFieldSlot,
  parseArtworkLibrary,
  parseArtworkUse,
  parseVerdictArtwork,
} from "./_shared/artwork.js";
import { ARTWORK_USE_FIELDS, BREADCRUMB_ARTWORK_FIELDS, decodeBreadcrumbArtwork } from "./_shared/breadcrumb-artwork.js";
import {
  normalizeBreadcrumbAlignment,
  normalizeBreadcrumbSeparator,
  normalizeBreadcrumbTrailEnd,
  normalizeBreadcrumbWidth,
} from "./_shared/breadcrumb-separators.js";
import { normalizeContentInset } from "./_shared/content-inset.js";
import { normalizeFormWidth } from "./_shared/form-placement-presentation.js";
import { parseSurfaceStyles } from "./_shared/surface-styles.js";
import { FOOTER_ARTWORK_FIELD, parseFooterArtwork } from "./_shared/footer-artwork.js";
import { SiteAuthoringError } from "./errors.js";
import { closeFieldMatch, unknownFieldHint } from "./field-suggestions.js";
import { projectFooterSettingsForWorkspace } from "./footer-contract.js";
import { parseHeaderHeightMultiplier, resolveLogoVariant } from "./_shared/header-presentation.js";
import { latestPostsInteraction, listingCardImageShape, listingCardLayout } from "./_shared/latest-posts-settings.js";
import { PAGE_ARTWORK_FIELD, parsePageArtwork } from "./_shared/page-artwork.js";
import { normalizePageTagBadges } from "./_shared/page-tag-badge-modes.js";
import {
  normalizePlaceCardLayout,
  normalizePlaceCardWidth,
  normalizePlaceVerdictPosition,
  normalizePlaceVerdictAlignment,
  normalizePlaceVerdictLabel,
  normalizeSaveButtonAlignment,
} from "./_shared/place-review-options.js";
import { normalizeSaveButtonStyle } from "./_shared/save-button-styles.js";
import { PLACE_TAXONOMY_FIELD, parsePlaceTaxonomy } from "./_shared/place-taxonomy.js";
import { normalizeRecipeJumpControl, normalizeRecipeTagsContent, normalizeRecipeTagsIcon } from "./_shared/recipe-page-options.js";
import { projectPulledTheme } from "./theme-projection.js";

/**
 * The settings surface the authoring CLI covers.
 *
 * `GetSettings` answers with a oneof-shaped envelope: one property per group,
 * and — because proto3 omits zero values — a field the site has never set is
 * simply absent rather than present-and-default. A snapshot that inherited that
 * omission would be unreadable: an agent could not tell "unset" from "not part
 * of this group", and a later diff would churn. So the projection below
 * materializes every in-scope field at its zero value, which is exactly what
 * the server would answer with.
 *
 * Scope (TR00604's refinement):
 * - The four theme-gated groups are covered. `SETTING_TYPE_SITE_RUNTIME_PREFERENCES`
 *   is not: it is gated on `site.settings.manage` rather than theme management,
 *   promotes immediately rather than through staging, and is site administration
 *   rather than authored presentation.
 * - `lightTheme` and `darkTheme` are decoded into readable JSON objects and
 *   projected to the complete effective theme (`theme-projection.js`). Theme
 *   push validates and re-encodes them only at the wire boundary.
 * - `footerSettings` is snapshotted as its structured document. Theme push
 *   owns its context through the atomic presentation save; footer push owns
 *   its content through the optimistic-concurrency footer endpoint.
 * - `membershipsEnabled` is excluded. It appears in the publishing-preferences
 *   message but not in the group's settable field set: it is a plan-derived
 *   flag the server computes, not site configuration a workspace owns.
 *
 * `wireType` records how a field crosses `SetSetting`, whose `value` is a bare
 * string for every type. Theme push uses it for scalar writes; complete themes
 * and footer settings take their dedicated validated paths. It also lets the
 * read projection normalize an omitted field to the right zero value.
 */

export const SETTINGS_TYPE_TAPROOT_STYLES = "SETTING_TYPE_TAPROOT_STYLES";
export const SETTINGS_TYPE_BRAND = "SETTING_TYPE_BRAND";
export const SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES = "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES";
export const SETTINGS_TYPE_SITE_HEADER = "SETTING_TYPE_SITE_HEADER";

function stringFields(...names) {
  return names.map((name) => ({ name, wireType: "string" }));
}

/** The parsed JSON of a stored value, or the text itself when it is not JSON. */
function storedJson(value) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/**
 * The reader for a library, a use or the verdict wrapper: the stored JSON text as an object, and an unset value as the
 * empty string.
 */
function normalizeArtworkValue(name) {
  return value => {
    if (value === undefined || value === null || value === "") return "";
    if (name === ARTWORK_LIBRARY_FIELD) {
      const library = parseArtworkLibrary(value);
      if (library.ok) return library.canonical === "" ? "" : library.library;
    } else if (name === ARTWORK_VERDICT_FIELD) {
      const verdict = parseVerdictArtwork(value);
      if (verdict.ok) return verdict.verdict;
    } else {
      const use = parseArtworkUse(value, artworkFieldSlot(name));
      if (use.ok) return use.use;
    }
    // A value stored in a retired form is not this contract's to refuse. The workspace shows it as stored, so offline
    // validation names the new form and a push that replaces it succeeds (TR01479).
    return storedJson(value);
  };
}

/** The reader for page layers: the stored JSON text as an object, and an unset value as the empty string. */
function normalizePageArtwork(value) {
  if (value === undefined || value === null || value === "") return "";
  const layers = parsePageArtwork(value);
  if (layers.ok) return layers.canonical === "" ? "" : JSON.parse(layers.canonical);
  return storedJson(value);
}

/**
 * The footer's artwork layers as the workspace holds them: an array, with `[]` for none. Taproot omits an empty
 * string over the wire, so an absent value reads as `[]` too (TR01481).
 */
function normalizeFooterArtwork(value) {
  if (value === undefined || value === null || value === "") return [];
  const parsed = parseFooterArtwork(value);
  // A stored value this contract refuses shows as stored, so offline validation names the fault.
  return parsed.ok ? parsed.layers : storedJson(value);
}

export const SETTINGS_GROUPS = Object.freeze([
  Object.freeze({
    settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
    // The property `GetSettingsResponse` carries this group's message under.
    responseProperty: "styleSettings",
    // The workspace file `pull` writes this group into.
    file: "taproot-styles.json",
    candidateSelectable: true,
    fields: Object.freeze([
      { name: "lightTheme", wireType: "theme" },
      { name: "darkTheme", wireType: "theme" },
      ...stringFields(
        "defaultScheme",
        "blockSpacing",
        "lightLogoId",
        "lightLogoUrl",
        "darkLogoId",
        "darkLogoUrl",
        "lightCompactLogoId",
        "lightCompactLogoUrl",
        "darkCompactLogoId",
        "darkCompactLogoUrl",
        "lightCanvasImageId",
        "lightCanvasImageUrl",
        "darkCanvasImageId",
        "darkCanvasImageUrl",
      ),
      ...ARTICLE_APPEARANCE_FIELDS.map(name => ({ name, wireType: "string", optional: true })),
      ...HEADING_SPACING_FIELDS.map(name => ({ name, wireType: "string", normalize: normalizeHeadingSpacing })),
      { name: "contentInset", wireType: "string", normalize: normalizeContentInset },
      { name: "breadcrumbSeparator", wireType: "string", normalize: normalizeBreadcrumbSeparator },
      { name: "breadcrumbTrailEnd", wireType: "string", normalize: normalizeBreadcrumbTrailEnd },
      { name: "breadcrumbWidth", wireType: "string", normalize: normalizeBreadcrumbWidth, optional: true },
      { name: "breadcrumbAlignment", wireType: "string", normalize: normalizeBreadcrumbAlignment, optional: true },
      ...BREADCRUMB_ARTWORK_FIELDS.map(name => ({
        name,
        wireType: "string",
        normalize(value) {
          if (value === undefined || value === null || value === "") return "";
          const artwork = decodeBreadcrumbArtwork(value);
          if (artwork === undefined) {
            throw new SiteAuthoringError("api.setting_contract", "Taproot returned invalid artwork.", { field: name });
          }
          return artwork;
        },
      })),
      // The library and the slots that use it come back as the stored text and are written as objects, the way the
      // workspace holds them. A server older than the setting omits them; keep the verdict slot and the library absent
      // then (TR01473, TR01479).
      { name: ARTWORK_LIBRARY_FIELD, wireType: "string", optional: true, normalize: normalizeArtworkValue(ARTWORK_LIBRARY_FIELD) },
      ...ARTWORK_USE_FIELDS.map(name => ({
        name,
        wireType: "string",
        optional: name === "placeVerdictArtwork",
        normalize: normalizeArtworkValue(name),
      })),
      // The layers come back as the stored text and are written as an object, the way the workspace holds them. A server
      // older than the setting omits it (TR01480).
      { name: PAGE_ARTWORK_FIELD, wireType: "string", optional: true, normalize: normalizePageArtwork },
      { name: "surfaceStyles", wireType: "string", optional: true, normalize(value) {
        const parsed = parseSurfaceStyles(value);
        return parsed.ok ? parsed.value : storedJson(value);
      } },
      { name: FOOTER_ARTWORK_FIELD, wireType: "string", normalize: normalizeFooterArtwork },
      { name: "lightCanvasImageOpacity", wireType: "double" },
      { name: "darkCanvasImageOpacity", wireType: "double" },
    ]),
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_BRAND,
    responseProperty: "brandSettings",
    file: "brand.json",
    candidateSelectable: true,
    fields: Object.freeze(stringFields("faviconId", "faviconUrl")),
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_HEADER,
    responseProperty: "headerSettings",
    file: "site-header.json",
    candidateSelectable: true,
    fields: Object.freeze([
      ...stringFields(
        "headerLayout",
        "headerWidth",
        "navDrawerStyle",
        "navDrawerTransition",
        "brandText",
        "brandColor",
        "logoAlt",
        "navMenuDisplay",
        "headerPosition",
        "headerHeightMultiplier",
        "headerMinHeightMultiplier",
        "lightBrandColor",
        "darkBrandColor",
        "context",
        "logoVariant",
      ),
      { name: "showThemeToggle", wireType: "boolean" },
      { name: "showBrandText", wireType: "boolean" },
      { name: "brandLogoSize", wireType: "string" },
      { name: "brandHoverGrow", wireType: "boolean" },
    ]),
  }),
  Object.freeze({
    settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
    responseProperty: "sitePublishingPreferences",
    file: "site-publishing-preferences.json",
    candidateSelectable: true,
    fields: Object.freeze([
      // `commentsMode` is an enum; on the wire it is the enum's name string,
      // and an omitted value reads as the zero member — which is spelled
      // UNSPECIFIED here, not UNKNOWN as most of this contract's enums are
      // (protos/Settings.proto). A snapshot naming a member that does not
      // exist is worse than one that omits the field.
      { name: "commentsMode", wireType: "enum", zero: "SITE_COMMENTS_MODE_UNSPECIFIED" },
      ...stringFields("tiptapImagePlacement"),
      // One IANA zone id (TR01091). The server answers UTC for a site that
      // never set one, so a pulled snapshot is never empty.
      ...stringFields("timeZone"),
      { name: "allowSearch", wireType: "boolean" },
      { name: "codeCopyEnabled", wireType: "boolean" },
      { name: "codeHighlightingEnabled", wireType: "boolean" },
      { name: "albumSeamless", wireType: "boolean" },
      // Negative sense on the wire (TR00868): an omitted value means the site
      // shows lightbox comments, which is also what `false` means here, so the
      // zero and the default agree and a snapshot of an untouched site reads
      // the same as the site behaves.
      { name: "hideLightboxComments", wireType: "boolean" },
      // Asks readers before the visit cookie is set (TR01263). Off is what an omitted value means, so a snapshot of
      // an untouched site reads the same as the site behaves.
      { name: "analyticsConsentPrompt", wireType: "boolean" },
      { name: "formBoxBackground", wireType: "boolean", zero: true },
      { name: "formBoxBorder", wireType: "boolean" },
      { name: "formBoxBorderColor", wireType: "string", optional: true },
      { name: "formBoxShadow", wireType: "boolean", zero: true },
      { name: "formBoxWidth", wireType: "string", normalize: value => normalizeFormWidth(value) ?? value, optional: true },
      { name: "tiptapImageMaxHeightVh", wireType: "int" },
      { name: "tiptapImageMaxImagesPerRow", wireType: "int" },
      { name: "tiptapImageBorderWidth", wireType: "int" },
      { name: "albumBorderWidth", wireType: "int" },
      { name: "albumMaxImagesPerRow", wireType: "int" },
      { name: "albumMaxRowHeightVh", wireType: "int" },
      { name: "recipeJumpControl", wireType: "string", normalize: normalizeRecipeJumpControl },
      { name: "recipeTagsIcon", wireType: "string", normalize: normalizeRecipeTagsIcon },
      { name: "pageTagBadges", wireType: "string", normalize: normalizePageTagBadges },
      { name: "tagDestinations", wireType: "document", optional: true },
      { name: "recipeTagsContent", wireType: "string", normalize: normalizeRecipeTagsContent, optional: true },
      { name: "recipeMetadataDestinations", wireType: "document", optional: true },
      { name: "recipeTagsBarBackground", wireType: "string", optional: true },
      { name: "recipeTagsBarBorderColor", wireType: "string", optional: true },
      { name: "recipeTagsBarColor", wireType: "string", optional: true },
      // The site's listing card default (TR01438). An unset width stays absent so it reads as "1".
      { name: "listingCardInteraction", wireType: "string", normalize: latestPostsInteraction, optional: true },
      { name: "listingCardBorderWidth", wireType: "int", optional: true },
      { name: "listingCardContext", wireType: "string", optional: true },
      // Where a card's title sits and the shape of its image (TR01483). An unset choice reads as overlay and theme.
      { name: "listingCardLayout", wireType: "string", normalize: listingCardLayout, optional: true },
      { name: "listingCardImageShape", wireType: "string", normalize: listingCardImageShape, optional: true },
      // Place review surfaces (TR01473). An unset style stays absent so it reads as filled.
      { name: "placeCardContext", wireType: "string", optional: true },
      { name: "placeVerdictContext", wireType: "string", optional: true },
      { name: "saveButtonStyle", wireType: "string", normalize: normalizeSaveButtonStyle, optional: true },
      { name: "saveButtonContext", wireType: "string", optional: true },
      { name: "saveButtonAlignment", wireType: "string", normalize: normalizeSaveButtonAlignment, optional: true },
      // The card layout and verdict position (TR01482). An unset value stays absent so it reads as the default.
      { name: "placeCardLayout", wireType: "string", normalize: normalizePlaceCardLayout, optional: true },
      { name: "placeCardWidth", wireType: "string", normalize: normalizePlaceCardWidth, optional: true },
      { name: "placeVerdictPosition", wireType: "string", normalize: normalizePlaceVerdictPosition, optional: true },
      { name: "placeVerdictAlignment", wireType: "string", normalize: normalizePlaceVerdictAlignment, optional: true },
      { name: "placeVerdictLabel", wireType: "string", normalize: normalizePlaceVerdictLabel, optional: true },
      { name: PLACE_TAXONOMY_FIELD, wireType: "document", normalize: value => parsePlaceTaxonomy(value ?? ""), optional: true },
      { name: "footerSettings", wireType: "document", zero: {} },
    ]),
  }),
]);

export const CANDIDATE_SELECTABLE_SETTINGS_TYPES = Object.freeze(
  SETTINGS_GROUPS.filter((group) => group.candidateSelectable).map((group) => group.settingsType),
);

function zeroValue(field) {
  if (field.wireType === "boolean") return field.zero ?? false;
  if (field.wireType === "int" || field.wireType === "double") return 0;
  if (field.wireType === "theme" || field.wireType === "document") return field.zero ?? {};
  return field.zero ?? "";
}

function omitOptional(field, value) {
  return field.optional && (value === undefined || (field.name === "surfaceStyles" && value === ""));
}

function normalizeField(field, value) {
  if (field.normalize) return field.normalize(value);
  if (value === undefined || value === null) {
    const zero = zeroValue(field);
    return field.wireType === "document" && field.name === "footerSettings"
      ? projectFooterSettingsForWorkspace(zero)
      : zero;
  }
  if (field.wireType === "theme") return decodeTheme(value, field.name);
  if (field.wireType === "document") {
    const document_ = typeof value === "object" && !Array.isArray(value) ? value : zeroValue(field);
    return field.name === "footerSettings" ? projectFooterSettingsForWorkspace(document_) : document_;
  }
  if (field.wireType === "boolean") return value === true;
  if (field.wireType === "int" || field.wireType === "double") {
    // Transcoded 64-bit and some 32-bit numerics arrive as strings.
    const numeric = typeof value === "string" ? Number(value) : value;
    return typeof numeric === "number" && Number.isFinite(numeric) ? numeric : zeroValue(field);
  }
  return typeof value === "string" ? value : zeroValue(field);
}

function decodeTheme(value, field) {
  if (value === "") return {};
  const theme = typeof value === "string" ? parseTheme(value) : undefined;
  if (!theme) {
    throw new SiteAuthoringError(
      "api.theme_contract",
      "Taproot returned a non-empty theme that could not be decoded.",
      { field },
    );
  }
  return theme;
}

function projectHeaderHeight(value, name) {
  const height = parseHeaderHeightMultiplier(value);
  if (!height) {
    throw new SiteAuthoringError("api.setting_contract", "Taproot returned an invalid header height multiplier.", { field: name });
  }
  return height.canonical;
}

const headerStringProjectors = new Map([
  ["logoVariant", resolveLogoVariant],
  ["headerHeightMultiplier", projectHeaderHeight],
  ["headerMinHeightMultiplier", projectHeaderHeight],
]);

/**
 * Projects one `GetSettings` response down to the fields this CLI covers,
 * materializing the zero value for every field proto3 omitted. Fields outside
 * the catalog are dropped rather than snapshotted, so the workspace never
 * records something the CLI cannot round-trip.
 */
export function projectSettingsGroup(group, response) {
  const message = response !== null && typeof response === "object" && !Array.isArray(response)
    ? response[group.responseProperty]
    : undefined;
  const source = message !== null && typeof message === "object" && !Array.isArray(message) ? message : {};
  const projected = {};
  for (const field of group.fields) {
    const projectString = headerStringProjectors.get(field.name);
    if (projectString !== undefined || isReadingLayoutField(field.name)) {
      const raw = source[field.name];
      const value = projectString === undefined ? normalizeReadingLayoutValue(field.name, raw) : projectString(raw, field.name);
      if (value !== "") projected[field.name] = value;
      continue;
    }
    if (omitOptional(field, source[field.name])) continue;
    projected[field.name] = normalizeField(field, source[field.name]);
    if (field.wireType === "theme") {
      // A stored theme is what was written, possibly before a required key
      // existed; the workspace gets the complete theme consumers actually
      // render, resolved the way they resolve it (TR00775): as stored, over
      // Espalier's defaults alone (TR01060).
      projected[field.name] = projectPulledTheme(
        projected[field.name],
        field.name === "lightTheme" ? "light" : "dark",
      );
    }
  }
  return projected;
}

/** Validate against the pull projection, including fields that only the server writes. */
export function requireKnownAppearanceSettings(documents) {
  const problems = [];
  let alternatives;
  for (const group of SETTINGS_GROUPS) {
    const type = group.settingsType;
    if (type !== SETTINGS_TYPE_TAPROOT_STYLES && type !== SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES) continue;
    const names = group.fields.map(({ name }) => name);
    const helpTopic = type === SETTINGS_TYPE_TAPROOT_STYLES ? "appearance" : "settings";
    for (const key of Object.keys(documents[type])) {
      if (names.includes(key)) continue;
      const nearest = closeFieldMatch(key, names);
      const field = group.file.slice(0, -".json".length) + "." + key;
      if (problems.length === 0 && nearest !== undefined) alternatives = [nearest];
      problems.push({
        code: "theme.setting_unknown",
        file: "settings/" + group.file,
        field,
        message: `Unknown setting '${field}'.${unknownFieldHint(nearest, helpTopic)}`,
      });
    }
  }
  if (problems.length === 0) return;
  const first = problems[0];
  throw new SiteAuthoringError(first.code, first.message, {
    field: first.field, alternatives,
  }).withProblems(problems);
}
