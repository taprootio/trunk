// Generated from shared/site-settings-fields.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The names and value types of the design settings a site-authoring workspace holds, and how one value crosses between
 * the workspace's JSON, the API response and the text a save sends. The CLI's files and the app's Advanced settings
 * dialog both read this list (TR01580). Checks on the values themselves stay with the CLI and the API.
 */
import { encodeTheme, parseTheme } from "@taprootio/espalier/shared/theme";
import { ARTICLE_APPEARANCE_CONTRACT, ARTICLE_APPEARANCE_FIELDS, isArticleAppearanceValue, isReadingLayoutField, normalizeReadingLayoutValue, } from "./article-appearance.js";
import { ARTWORK_LIBRARY_FIELD, ARTWORK_VERDICT_FIELD, artworkFieldSlot, parseArtworkLibrary, parseArtworkUse, parseVerdictArtwork, } from "./artwork.js";
import { AUTHORED_TAG_SLUG, authoredTagSlug, validateAuthoredTagNames } from "./authored-tag-names.js";
import { BLOCK_SPACINGS, DEFAULT_BLOCK_SPACING, HEADING_SPACING_FIELDS, HEADING_SPACING_MAX, HEADING_SPACING_MIN, HEADING_SPACING_STEP, normalizeHeadingSpacing, } from "./block-flow.js";
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "./brand-color.js";
import { ARTWORK_USE_FIELDS, BREADCRUMB_ARTWORK_FIELDS, decodeBreadcrumbArtwork, parseBreadcrumbArtwork, } from "./breadcrumb-artwork.js";
import { BREADCRUMB_ALIGNMENT_DEFAULT, BREADCRUMB_ALIGNMENTS, BREADCRUMB_SEPARATOR_DEFAULT, BREADCRUMB_SEPARATOR_STYLES, BREADCRUMB_TRAIL_END_DEFAULT, BREADCRUMB_TRAIL_ENDS, BREADCRUMB_WIDTH_DEFAULT, BREADCRUMB_WIDTHS, normalizeBreadcrumbAlignment, normalizeBreadcrumbSeparator, normalizeBreadcrumbTrailEnd, normalizeBreadcrumbWidth, } from "./breadcrumb-separators.js";
import { CONTENT_INSET_OPTIONS, DEFAULT_CONTENT_INSET, normalizeContentInset } from "./content-inset.js";
import { normalizeFooterLogoBox, normalizeFooterResponsiveAlignment, normalizeFooterResponsiveInlineAlignment, } from "./footer-alignment.js";
import { FOOTER_ARTWORK_FIELD, parseFooterArtwork } from "./footer-artwork.js";
import { resolveFooterLogoScale } from "./footer-branding.js";
import { FOOTER_PRESENTATION_FIELDS } from "./footer-content.js";
import { resolveFooterCtaStyle } from "./footer-cta-styles.js";
import { normalizeFormWidth } from "./form-placement-presentation.js";
import { HEADER_HEIGHT_MULTIPLIER_LIMITS, LOGO_VARIANTS, parseHeaderHeightMultiplier, resolveLogoVariant, } from "./header-presentation.js";
import { parseJsonWithDuplicateGuard } from "./json-duplicate-guard.js";
import { latestPostsInteraction, LATEST_POSTS_INTERACTIONS, LISTING_CARD_BORDER_WIDTH_MAX, LISTING_CARD_IMAGE_SHAPE_DEFAULT, LISTING_CARD_IMAGE_SHAPES, LISTING_CARD_LAYOUT_DEFAULT, LISTING_CARD_LAYOUTS, listingCardImageShape, listingCardLayout, } from "./latest-posts-settings.js";
import { PAGE_ARTWORK_FIELD, parsePageArtwork } from "./page-artwork.js";
import { DEFAULT_PAGE_TAG_BADGES, normalizePageTagBadges, PAGE_TAG_BADGE_MODES } from "./page-tag-badge-modes.js";
import { DEFAULT_PLACE_CARD_LAYOUT, DEFAULT_PLACE_CARD_WIDTH, DEFAULT_PLACE_VERDICT_ALIGNMENT, DEFAULT_PLACE_VERDICT_LABEL, DEFAULT_PLACE_VERDICT_POSITION, DEFAULT_SAVE_BUTTON_ALIGNMENT, normalizePlaceCardLayout, normalizePlaceCardWidth, normalizePlaceVerdictAlignment, normalizePlaceVerdictLabel, normalizePlaceVerdictPosition, normalizeSaveButtonAlignment, PLACE_CARD_LAYOUTS, PLACE_CARD_WIDTHS, PLACE_VERDICT_ALIGNMENTS, PLACE_VERDICT_LABELS, PLACE_VERDICT_POSITIONS, SAVE_BUTTON_ALIGNMENTS, } from "./place-review-options.js";
import { PLACE_TAXONOMY_FIELD, parsePlaceTaxonomy } from "./place-taxonomy.js";
import { DEFAULT_RECIPE_JUMP_CONTROL, DEFAULT_RECIPE_TAGS_CONTENT, DEFAULT_RECIPE_TAGS_ICON, normalizeRecipeJumpControl, normalizeRecipeTagsContent, normalizeRecipeTagsIcon, RECIPE_JUMP_CONTROLS, RECIPE_TAGS_CONTENT, RECIPE_TAGS_ICONS, } from "./recipe-page-options.js";
import { DEFAULT_SAVE_BUTTON_STYLE, normalizeSaveButtonStyle, SAVE_BUTTON_STYLES } from "./save-button-styles.js";
import { parseSurfaceStyles } from "./surface-styles.js";
import { houseTheme, projectPulledTheme } from "./theme-checks.js";
/** A response value that cannot be read into a workspace. */
export class SettingReadError extends Error {
    constructor(reason, field) {
        super(`The setting '${field}' could not be read.`);
        this.reason = reason;
        this.field = field;
    }
}
export const SETTINGS_TYPE_TAPROOT_STYLES = "SETTING_TYPE_TAPROOT_STYLES";
export const SETTINGS_TYPE_BRAND = "SETTING_TYPE_BRAND";
export const SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES = "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES";
export const SETTINGS_TYPE_SITE_HEADER = "SETTING_TYPE_SITE_HEADER";
export const ARTWORK_SETTINGS = new Set([ARTWORK_LIBRARY_FIELD, ...ARTWORK_USE_FIELDS, PAGE_ARTWORK_FIELD, FOOTER_ARTWORK_FIELD, "surfaceStyles"]);
function stringFields(...names) {
    return names.map((name) => ({ name, wireType: "string" }));
}
/** The parsed JSON of a stored value, or the text itself when it is not JSON. */
function storedJson(value) {
    if (typeof value !== "string")
        return value;
    try {
        return JSON.parse(value);
    }
    catch {
        return value;
    }
}
/**
 * The reader for a library, a use or the verdict wrapper: the stored JSON text as an object, and an unset value as the
 * empty string.
 */
function normalizeArtworkValue(name) {
    return (value) => {
        if (value === undefined || value === null || value === "")
            return "";
        if (name === ARTWORK_LIBRARY_FIELD) {
            const library = parseArtworkLibrary(value);
            if (library.ok)
                return library.canonical === "" ? "" : library.library;
        }
        else if (name === ARTWORK_VERDICT_FIELD) {
            const verdict = parseVerdictArtwork(value);
            if (verdict.ok)
                return verdict.verdict;
        }
        else {
            const use = parseArtworkUse(value, artworkFieldSlot(name));
            if (use.ok)
                return use.use;
        }
        // A value stored in a retired form is not this contract's to refuse. The workspace shows it as stored, so offline
        // validation names the new form and a push that replaces it succeeds (TR01479).
        return storedJson(value);
    };
}
/** The reader for page layers: the stored JSON text as an object, and an unset value as the empty string. */
function normalizePageArtwork(value) {
    if (value === undefined || value === null || value === "")
        return "";
    const layers = parsePageArtwork(value);
    if (layers.ok)
        return layers.canonical === "" ? "" : JSON.parse(layers.canonical);
    return storedJson(value);
}
/**
 * The footer's artwork layers as the workspace holds them: an array, with `[]` for none. Taproot omits an empty
 * string over the wire, so an absent value reads as `[]` too (TR01481).
 */
function normalizeFooterArtwork(value) {
    if (value === undefined || value === null || value === "")
        return [];
    const parsed = parseFooterArtwork(value);
    // A stored value this contract refuses shows as stored, so offline validation names the fault.
    return parsed.ok ? parsed.layers : storedJson(value);
}
const fieldList = (fields) => Object.freeze(fields);
export const SETTINGS_GROUPS = Object.freeze([
    Object.freeze({
        settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
        // The property `GetSettingsResponse` carries this group's message under.
        responseProperty: "styleSettings",
        // The workspace file `pull` writes this group into.
        file: "taproot-styles.json",
        candidateSelectable: true,
        fields: fieldList([
            { name: "lightTheme", wireType: "theme" },
            { name: "darkTheme", wireType: "theme" },
            ...stringFields("defaultScheme", "blockSpacing", "lightLogoId", "lightLogoUrl", "darkLogoId", "darkLogoUrl", "lightCompactLogoId", "lightCompactLogoUrl", "darkCompactLogoId", "darkCompactLogoUrl", "lightCanvasImageId", "lightCanvasImageUrl", "darkCanvasImageId", "darkCanvasImageUrl"),
            ...ARTICLE_APPEARANCE_FIELDS.map((name) => ({ name, wireType: "string", optional: true })),
            ...HEADING_SPACING_FIELDS.map((name) => ({ name, wireType: "string", normalize: normalizeHeadingSpacing })),
            { name: "contentInset", wireType: "string", normalize: normalizeContentInset },
            { name: "breadcrumbSeparator", wireType: "string", normalize: normalizeBreadcrumbSeparator },
            { name: "breadcrumbTrailEnd", wireType: "string", normalize: normalizeBreadcrumbTrailEnd },
            { name: "breadcrumbWidth", wireType: "string", normalize: normalizeBreadcrumbWidth, optional: true },
            { name: "breadcrumbAlignment", wireType: "string", normalize: normalizeBreadcrumbAlignment, optional: true },
            ...BREADCRUMB_ARTWORK_FIELDS.map((name) => ({
                name,
                wireType: "string",
                normalize(value) {
                    if (value === undefined || value === null || value === "")
                        return "";
                    const artwork = decodeBreadcrumbArtwork(value);
                    if (artwork === undefined) {
                        throw new SettingReadError("artwork", name);
                    }
                    return artwork;
                },
            })),
            // The library and the slots that use it come back as the stored text and are written as objects, the way the
            // workspace holds them. A server older than the setting omits them; keep the verdict slot and the library absent
            // then (TR01473, TR01479).
            { name: ARTWORK_LIBRARY_FIELD, wireType: "string", optional: true, normalize: normalizeArtworkValue(ARTWORK_LIBRARY_FIELD) },
            ...ARTWORK_USE_FIELDS.map((name) => ({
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
        fields: fieldList([
            ...stringFields("headerLayout", "headerWidth", "navDrawerStyle", "navDrawerTransition", "brandText", "navMenuDisplay", "headerPosition", "headerHeightMultiplier", "headerMinHeightMultiplier", "context", "logoVariant"),
            { name: "showThemeToggle", wireType: "boolean" },
            { name: "brandLogoSize", wireType: "string" },
            { name: "brandHoverGrow", wireType: "boolean" },
        ]),
    }),
    Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
        responseProperty: "sitePublishingPreferences",
        file: "site-publishing-preferences.json",
        candidateSelectable: true,
        fields: fieldList([
            // `commentsMode` is an enum; on the wire it is the enum's name string,
            // and an omitted value reads as the zero member — which is spelled
            // UNSPECIFIED here, not UNKNOWN as most of this contract's enums are
            // (protos/Settings.proto). A snapshot naming a member that does not
            // exist is worse than one that omits the field.
            { name: "commentsMode", wireType: "enum", zero: "SITE_COMMENTS_MODE_UNSPECIFIED" },
            { name: "tiptapImagePlacement", wireType: "string", zero: "left" },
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
            { name: "googleAnalyticsMeasurementId", wireType: "string", optional: true },
            { name: "formBoxBackground", wireType: "boolean", zero: true },
            { name: "formBoxBorder", wireType: "boolean" },
            { name: "formBoxBorderColor", wireType: "string", optional: true },
            { name: "formBoxShadow", wireType: "boolean", zero: true },
            { name: "formBoxWidth", wireType: "string", normalize: (value) => normalizeFormWidth(value) ?? value, optional: true },
            // These are never zero, so an omitted value reads as the default the site renders.
            { name: "tiptapImageMaxHeightVh", wireType: "int", zero: 60 },
            { name: "tiptapImageMaxImagesPerRow", wireType: "int", zero: 2 },
            { name: "tiptapImageBorderWidth", wireType: "int" },
            { name: "albumBorderWidth", wireType: "int" },
            { name: "albumMaxImagesPerRow", wireType: "int", zero: 2 },
            { name: "albumMaxRowHeightVh", wireType: "int", zero: 90 },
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
            { name: PLACE_TAXONOMY_FIELD, wireType: "document", normalize: (value) => parsePlaceTaxonomy(value ?? ""), optional: true },
            { name: "footerSettings", wireType: "document", zero: {} },
        ]),
    }),
]);
function zeroValue(field) {
    if (field.wireType === "boolean")
        return field.zero ?? false;
    if (field.wireType === "int" || field.wireType === "double")
        return field.zero ?? 0;
    if (field.wireType === "theme" || field.wireType === "document")
        return field.zero ?? {};
    return field.zero ?? "";
}
function omitOptional(field, value) {
    return field.optional === true && (value === undefined || (field.name === "surfaceStyles" && value === ""));
}
function normalizeField(field, value, projectFooter) {
    if (field.normalize)
        return field.normalize(value);
    if (value === undefined || value === null) {
        const zero = zeroValue(field);
        return field.wireType === "document" && field.name === "footerSettings"
            ? projectFooter(zero)
            : zero;
    }
    if (field.wireType === "theme")
        return decodeTheme(value, field.name);
    if (field.wireType === "document") {
        const document_ = typeof value === "object" && !Array.isArray(value) ? value : zeroValue(field);
        return field.name === "footerSettings" ? projectFooter(document_) : document_;
    }
    if (field.wireType === "boolean")
        return value === true;
    if (field.wireType === "int" || field.wireType === "double") {
        // Transcoded 64-bit and some 32-bit numerics arrive as strings.
        const numeric = typeof value === "string" ? Number(value) : value;
        return typeof numeric === "number" && Number.isFinite(numeric) ? numeric : zeroValue(field);
    }
    return typeof value === "string" ? value : zeroValue(field);
}
function decodeTheme(value, field) {
    if (value === "")
        return {};
    const theme = typeof value === "string" ? parseTheme(value) : undefined;
    if (!theme)
        throw new SettingReadError("theme", field);
    return theme;
}
function projectHeaderHeight(value, name) {
    const height = parseHeaderHeightMultiplier(value);
    if (!height)
        throw new SettingReadError("header_height", name);
    return height.canonical;
}
const headerStringProjectors = new Map([
    ["logoVariant", resolveLogoVariant],
    ["headerHeightMultiplier", projectHeaderHeight],
    ["headerMinHeightMultiplier", projectHeaderHeight],
]);
function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** The group's message in a `GetSettings` response, or an empty one. */
function groupMessage(responseProperty, response) {
    const message = isPlainObject(response) ? response[responseProperty] : undefined;
    return isPlainObject(message) ? message : {};
}
/**
 * A stored theme is what was written, possibly before a required key existed. The workspace gets the complete theme
 * consumers render, resolved the way they resolve it (TR00775): as stored, over Espalier's defaults alone (TR01060).
 * A site without a stored theme shows Taproot's own (TR01580).
 */
function readTheme(field, raw, value, completeTheme) {
    const scheme = field.name === "lightTheme" ? "light" : "dark";
    return completeTheme(raw ? value : houseTheme(scheme), scheme);
}
/** One field's workspace value, or `present: false` when the workspace leaves it out. */
function readField(field, source, { projectFooter = (footer) => footer, completeTheme = projectPulledTheme }) {
    const raw = source[field.name];
    const projectString = headerStringProjectors.get(field.name);
    if (projectString !== undefined || isReadingLayoutField(field.name)) {
        const value = projectString === undefined
            ? normalizeReadingLayoutValue(field.name, raw)
            : projectString(raw, field.name);
        return value === "" ? { present: false } : { present: true, value };
    }
    if (omitOptional(field, raw))
        return { present: false };
    const value = normalizeField(field, raw, projectFooter);
    if (field.wireType !== "theme")
        return { present: true, value };
    return { present: true, value: readTheme(field, raw, value, completeTheme) };
}
/**
 * Projects one `GetSettings` response down to the listed fields, materializing
 * the zero value for every field proto3 omitted. Fields outside the list are
 * dropped, so a workspace never records something it cannot round-trip.
 */
export function projectSettingsGroup(group, response, options = {}) {
    const source = groupMessage(group.responseProperty, response);
    const projected = {};
    for (const field of group.fields) {
        const read = readField(field, source, options);
        if (read.present)
            projected[field.name] = read.value;
    }
    return projected;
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
        .map((name) => Object.freeze({
        settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
        name,
        path: `taproot-styles.${name}`,
        type: "site-owned-image-id",
        optional: name === "lightCompactLogoId" || name === "darkCompactLogoId",
        default: "",
    })),
    ...["lightCanvasImageOpacity", "darkCanvasImageOpacity"].map((name) => Object.freeze({
        settingsType: SETTINGS_TYPE_TAPROOT_STYLES,
        name,
        path: `taproot-styles.${name}`,
        type: "number",
        minimum: 0,
        maximum: 1,
        default: 1,
    })),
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
    ...["headerHeightMultiplier", "headerMinHeightMultiplier"].map(name => Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_HEADER,
        name,
        path: `site-header.${name}`,
        type: "header-height-multiplier",
        ...HEADER_HEIGHT_MULTIPLIER_LIMITS,
        optional: true,
        default: "",
    })),
    Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_HEADER,
        name: "showThemeToggle",
        path: "site-header.showThemeToggle",
        type: "boolean",
        default: false,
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
    ...["recipeTagsBarBackground", "recipeTagsBarBorderColor", "recipeTagsBarColor", "formBoxBorderColor"].map(name => Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
        name,
        path: `site-publishing-preferences.${name}`,
        type: "appearance-color",
        allowedTokens: RECIPE_TAGS_BAR_COLOR_TOKENS,
        default: "",
        optional: true,
        onlyIfPresent: true,
    })),
    Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
        name: "formBoxWidth",
        path: "site-publishing-preferences.formBoxWidth",
        type: "form-width",
        optional: true,
        onlyIfPresent: true,
    }),
    // Form box, in-text image and album layout. A workspace without a key keeps the site's choice (TR01580). The
    // limits and defaults match the API's in SiteSettings.cs.
    ...[
        ["formBoxBackground", { type: "boolean", default: true }],
        ["formBoxBorder", { type: "boolean", default: false }],
        ["formBoxShadow", { type: "boolean", default: true }],
        ["tiptapImagePlacement", {
                type: "enum",
                values: Object.freeze(["left", "left-text-right", "center", "right", "right-text-left"]),
                default: "left",
            }],
        ["tiptapImageMaxHeightVh", { type: "enum", values: Object.freeze([45, 60, 75, 90]), default: 60 }],
        ["tiptapImageMaxImagesPerRow", { type: "number", integer: true, minimum: 1, maximum: 3, default: 2 }],
        ["tiptapImageBorderWidth", { type: "number", integer: true, minimum: 0, maximum: 20, default: 2 }],
        ["albumSeamless", { type: "boolean", default: false }],
        ["albumBorderWidth", { type: "number", integer: true, minimum: 0, maximum: 20, default: 0 }],
        ["albumMaxImagesPerRow", { type: "number", integer: true, minimum: 1, maximum: 5, default: 2 }],
        ["albumMaxRowHeightVh", { type: "number", integer: true, minimum: 1, maximum: 100, default: 90 }],
    ].map(([name, contract]) => Object.freeze({
        settingsType: SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
        name,
        path: `site-publishing-preferences.${name}`,
        ...contract,
        optional: true,
        onlyIfPresent: true,
    })),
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
        if (!parsed.ok)
            return input;
        return parsed.canonical === "" ? "" : JSON.parse(parsed.canonical);
    },
    "verdict-artwork"(input) {
        const parsed = parseVerdictArtwork(input);
        return parsed.ok ? parsed.verdict : input;
    },
    "surface-styles"(input, definition, refusals) {
        if (input === undefined)
            return {};
        if (!isPlainObject(input))
            return input;
        const parsed = parseSurfaceStyles(input);
        if (parsed.ok && parsed.canonical === "" && Object.keys(input).length > 0) {
            throw refusals.emptySurfaceMaps(definition);
        }
        return parsed.ok ? parsed.value : input;
    },
    // The canonical layers, so key order and `[]` against an unset field never read as a change.
    "footer-artwork"(input) {
        const parsed = parseFooterArtwork(input);
        return parsed.ok ? parsed.layers : input;
    },
});
function canonicalArtworkInput(definition, input, refusals) {
    const canonicalize = CANONICAL_ARTWORK_INPUTS[definition.type];
    return canonicalize === undefined ? input : canonicalize(input, definition, refusals);
}
function canonicalTaxonomyInput(definition, input, refusals) {
    if (typeof input === "string" && input !== "") {
        const invalid = () => refusals.invalidTaxonomy(definition);
        parseJsonWithDuplicateGuard(input, { onDuplicate: invalid, onInvalid: invalid });
    }
    return parsePlaceTaxonomy(input) ?? input;
}
function checkedArtworkInput(definition, input, refusals) {
    const canonical = canonicalArtworkInput(definition, input, refusals);
    // Leave invalid values for the shape and size checks. For accepted serialized values, inspect the original
    // text so a duplicate cannot silently replace or clear artwork in the canonical value.
    if (typeof input === "string" && input !== "" && canonical !== input) {
        parseJsonWithDuplicateGuard(input, {
            onDuplicate: () => refusals.duplicateArtwork(definition),
            onInvalid: () => refusals.invalidArtwork(definition),
        });
    }
    return canonical;
}
const CANONICAL_SCALAR_INPUTS = Object.freeze({
    "header-height-multiplier": (input) => parseHeaderHeightMultiplier(input)?.canonical ?? input,
    "form-width": (input) => normalizeFormWidth(input) ?? input,
});
/** Compare authored aliases and omitted optional fields with the same values sent to Taproot. */
export function canonicalSettingInput(definition, value, refusals) {
    if (value === "" && definition.emptyIsDefault)
        return definition.default;
    const input = value === undefined && definition.optional ? definition.default : value;
    const canonicalize = CANONICAL_SCALAR_INPUTS[definition.type];
    if (canonicalize !== undefined)
        return canonicalize(input);
    if (isReadingLayoutField(definition.name) && isArticleAppearanceValue(definition.name, input)) {
        return normalizeReadingLayoutValue(definition.name, input);
    }
    if (definition.name === PLACE_TAXONOMY_FIELD)
        return canonicalTaxonomyInput(definition, input, refusals);
    if (!ARTWORK_SETTINGS.has(definition.name))
        return input;
    return checkedArtworkInput(definition, input, refusals);
}
// ---------------------------------------------------------------------------
// Writable footer fields and tag destinations
// ---------------------------------------------------------------------------
/** The footer fields a presentation save owns; `footer push` owns the rest of the footer. */
export const FOOTER_PRESENTATION_WRITERS = Object.freeze(FOOTER_PRESENTATION_FIELDS.map((name) => Object.freeze({
    name,
    ...(name === "context" ? { type: "theme-context" } : { type: "enum", values: LOGO_VARIANTS }),
    optional: true,
    default: "",
})));
const footerScheme = (value) => {
    const scheme = isPlainObject(value) ? value : {};
    return {
        backgroundPresentation: scheme.backgroundPresentation ?? "FOOTER_BACKGROUND_PRESENTATION_TILE",
        backgroundFade: scheme.backgroundFade ?? "FOOTER_FADE_MODE_NONE",
        backgroundRepeatHeightPx: scheme.backgroundRepeatHeightPx,
        additionalTopPaddingRem: scheme.additionalTopPaddingRem ?? 0,
    };
};
const footerColumns = (value) => (Array.isArray(value) ? value : []).filter(isPlainObject).map(({ id, span, alignment }) => ({
    id,
    span: span ?? 1,
    alignment: normalizeFooterResponsiveAlignment(alignment) ?? {},
}));
/**
 * How the footer looks, field by field, as Advanced settings shows it. The API checks each field and saves it on its
 * own. In a workspace they are part of the footer document, so `footer push` sends them and `theme push` does not
 * (TR01580).
 */
const FOOTER_DESIGN = Object.freeze({
    brandSpan: ["number", (footer) => footer.brandSpan ?? 1],
    asideSpan: ["number", (footer) => footer.asideSpan ?? 1],
    brandSize: ["string", (footer) => footer.brandSize || "standard"],
    logoScale: ["string", (footer) => resolveFooterLogoScale(footer.logoScale, footer.brandSize).canonical],
    logoBox: ["string", (footer) => normalizeFooterLogoBox(footer.logoBox)],
    brandHoverGrow: ["boolean", (footer) => footer.brandHoverGrow === true],
    asideCtaStyle: ["string", (footer) => resolveFooterCtaStyle(footer.asideCtaStyle)],
    alignment: ["object", (footer) => normalizeFooterResponsiveAlignment(footer.alignment) ?? {}],
    brandAlignment: ["object", (footer) => normalizeFooterResponsiveAlignment(footer.brandAlignment) ?? {}],
    asideAlignment: ["object", (footer) => normalizeFooterResponsiveAlignment(footer.asideAlignment) ?? {}],
    bottomAlignment: ["object", (footer) => normalizeFooterResponsiveInlineAlignment(footer.bottomAlignment) ?? {}],
    light: ["object", (footer) => footerScheme(footer.light)],
    dark: ["object", (footer) => footerScheme(footer.dark)],
    linkColumns: ["array", (footer) => footerColumns(footer.linkColumns)],
});
const RECIPE_METADATA_DESTINATION_PATH = "site-publishing-preferences.recipeMetadataDestinations";
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
/** Tag or recipe metadata names mapped to page resource IDs, keyed by slug in a stable order. */
export function normalizeTagDestinations(value, path, { isPageId }) {
    const metadata = path === RECIPE_METADATA_DESTINATION_PATH;
    const label = metadata ? "Recipe metadata value" : "Tag";
    const invalid = (message, field, code = "theme.tag_destinations_invalid") => ({ ok: false, code, field, message });
    if (value === undefined)
        return { ok: true, value: {} };
    if (!isPlainObject(value))
        return invalid(path + " maps names to page resource IDs.", path);
    const destinations = new Map();
    for (const [name, resourceId] of Object.entries(value)) {
        const field = path + "." + name;
        if (!metadata) {
            const names = validateAuthoredTagNames([name]);
            if ("field" in names)
                return invalid(names.reason, field);
        }
        const slug = authoredTagSlug(name);
        if (metadata && (!AUTHORED_TAG_SLUG.test(slug) || slug.length > 100 || /[\p{Cc}\p{Cs}]/u.test(name))) {
            return invalid("Use a metadata value that forms a slug of up to 100 characters.", field);
        }
        if (destinations.has(slug))
            return invalid(label + " '" + name + "' is listed more than once.", field);
        if (!isPageId(resourceId) || resourceId === EMPTY_ID) {
            return invalid(label + " '" + name + "' needs a lowercase page resource ID from pull.", field, "theme.tag_destination_page_invalid");
        }
        destinations.set(slug, resourceId);
    }
    return { ok: true, value: Object.fromEntries([...destinations].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) };
}
/** Settings a presentation save accepts that have their own editors. */
export const EXCLUDED_SITE_SETTINGS = Object.freeze(["reusableBlockDefinitions", "articleEnd"]);
const JSON_OBJECT = { workspaceType: "object", savedType: "json" };
const TEXT = { workspaceType: "string", savedType: "text" };
const THEME = { workspaceType: "object", savedType: "theme" };
const WRITER_SHAPES = Object.freeze({
    "tag-destinations": JSON_OBJECT,
    "place-taxonomy": JSON_OBJECT,
    "surface-styles": JSON_OBJECT,
    "breadcrumb-artwork": JSON_OBJECT,
    "artwork-library": JSON_OBJECT,
    "artwork-use": JSON_OBJECT,
    "verdict-artwork": JSON_OBJECT,
    "page-artwork": JSON_OBJECT,
    "footer-artwork": { workspaceType: "array", savedType: "json" },
    "boolean": { workspaceType: "boolean", savedType: "boolean" },
});
function writerShape(writer) {
    const numeric = writer.type === "number" || (writer.type === "enum" && typeof writer.default === "number");
    if (numeric) {
        const whole = writer.integer === true || writer.type === "enum";
        return { workspaceType: "number", savedType: whole ? "integer" : "number" };
    }
    return WRITER_SHAPES[writer.type] ?? TEXT;
}
const READ_SHAPES = Object.freeze({
    string: TEXT,
    enum: TEXT,
    theme: THEME,
    document: JSON_OBJECT,
    boolean: { workspaceType: "boolean", savedType: "boolean" },
    int: { workspaceType: "number", savedType: "integer" },
    double: { workspaceType: "number", savedType: "number" },
});
const EMPTY_SPELLINGS = Object.freeze({
    "surface-styles": {},
    "tag-destinations": {},
    "place-taxonomy": {},
    "footer-artwork": [],
});
function emptyRule(writer) {
    if (writer.emptyIsDefault)
        return { kind: "resets", to: writer.default };
    const refused = ["boolean", "number", "form-width"].includes(writer.type)
        || (writer.type === "enum" && !writer.values?.includes(""));
    return refused ? { kind: "refused" } : { kind: "clears", value: EMPTY_SPELLINGS[writer.type] ?? "" };
}
function groupSettings(group) {
    const base = { settingsType: group.settingsType, responseProperty: group.responseProperty, file: group.file };
    return group.fields.flatMap((field) => {
        const named = { ...base, name: field.name };
        if (field.wireType === "theme") {
            return [{ ...named, ...THEME, optional: false, writable: true, empty: { kind: "refused" }, savedAs: "setting" }];
        }
        const writer = APPEARANCE_SCALAR_FIELDS.find((candidate) => candidate.settingsType === group.settingsType && candidate.name === field.name);
        if (writer) {
            return [{
                    ...named,
                    ...writerShape(writer),
                    optional: writer.optional === true,
                    writable: true,
                    empty: emptyRule(writer),
                    savedAs: "setting",
                    writer,
                }];
        }
        const readOnly = { ...named, ...READ_SHAPES[field.wireType], optional: field.optional === true, writable: false };
        if (field.name !== "footerSettings")
            return [readOnly];
        return [readOnly, ...FOOTER_PRESENTATION_WRITERS.map((footer) => {
                const writer = { ...footer, settingsType: group.settingsType, path: `footerSettings.${footer.name}` };
                return {
                    ...base,
                    name: writer.path,
                    ...TEXT,
                    optional: true,
                    writable: true,
                    empty: emptyRule(writer),
                    savedAs: footer.name === "context" ? "footerContext" : "footerLogoVariant",
                    writer,
                };
            }), ...Object.entries(FOOTER_DESIGN).map(([name, [workspaceType]]) => ({
                ...base,
                name: `footerSettings.${name}`,
                workspaceType,
                savedType: "json",
                optional: true,
                writable: true,
                empty: { kind: "refused" },
                savedAs: "setting",
            }))];
    });
}
/** Every setting in the four groups, in workspace order. */
export const SITE_SETTING_FIELDS = Object.freeze(SETTINGS_GROUPS.flatMap(groupSettings));
// ---------------------------------------------------------------------------
// Converting one value
// ---------------------------------------------------------------------------
/** One field's workspace value from a `GetSettings`-shaped response. */
export function settingFromResponse(field, response, options = {}) {
    const source = groupMessage(field.responseProperty, response);
    const [name, footerField] = field.name.split(".");
    if (footerField !== undefined) {
        const footer = isPlainObject(source[name]) ? source[name] : {};
        return { present: true, value: FOOTER_DESIGN[footerField]?.[1](footer) ?? footer[footerField] ?? "" };
    }
    const read = SETTINGS_GROUPS.find((group) => group.settingsType === field.settingsType)
        .fields.find((candidate) => candidate.name === name);
    return readField(read, source, options);
}
class InputRefusal extends Error {
}
const PLAIN_INPUT_REFUSALS = Object.freeze({
    duplicateArtwork: (definition) => new InputRefusal(`${definition.path} cannot repeat a property.`),
    invalidArtwork: (definition) => new InputRefusal(`${definition.path} must be valid artwork JSON.`),
    invalidTaxonomy: (definition) => new InputRefusal(`${definition.path} must contain one value for each category or tag.`),
    emptySurfaceMaps: (definition) => new InputRefusal(`${definition.path} contains only empty maps. Use {} to clear all surface styles.`),
});
const WRONG_TYPE = { reason: "wrong_type" };
function parsed(result) {
    return result.ok ? { saved: result.canonical } : { reason: "invalid", message: result.message };
}
function ofType(input, type) {
    return typeof input === type && (type !== "number" || Number.isFinite(input)) ? { saved: String(input) } : WRONG_TYPE;
}
const SERIALIZERS = Object.freeze({
    "boolean": (input) => ofType(input, "boolean"),
    "number": (input) => ofType(input, "number"),
    "enum": (input, writer) => ofType(input, typeof writer.default === "number" ? "number" : "string"),
    "tag-destinations": (input, writer, { isPageId = (id) => typeof id === "string" }) => {
        const result = normalizeTagDestinations(input, writer.path, { isPageId });
        return result.ok ? { saved: JSON.stringify(result.value) } : { reason: "invalid", message: result.message };
    },
    "place-taxonomy": (input) => {
        const taxonomy = parsePlaceTaxonomy(input);
        if (taxonomy === undefined)
            return { reason: "invalid" };
        return { saved: Object.keys(taxonomy).length > 0 ? JSON.stringify(taxonomy) : "" };
    },
    "breadcrumb-artwork": (input) => {
        if (input === "")
            return { saved: "" };
        const artwork = parseBreadcrumbArtwork(input);
        return artwork === undefined ? { reason: "invalid" } : { saved: JSON.stringify(artwork) };
    },
    "artwork-library": (input) => parsed(parseArtworkLibrary(input)),
    "artwork-use": (input, writer) => input === "" ? { saved: "" } : parsed(parseArtworkUse(input, artworkFieldSlot(writer.name))),
    "verdict-artwork": (input) => input === "" ? { saved: "" } : parsed(parseVerdictArtwork(input)),
    "page-artwork": (input) => parsed(parsePageArtwork(input)),
    "footer-artwork": (input) => parsed(parseFooterArtwork(input)),
    "surface-styles": (input) => isPlainObject(input) ? parsed(parseSurfaceStyles(input)) : WRONG_TYPE,
});
function serializeTheme(value) {
    if (!isPlainObject(value))
        return WRONG_TYPE;
    try {
        return { saved: encodeTheme(value) };
    }
    catch {
        return { reason: "invalid" };
    }
}
function serializeJson(field, value) {
    const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    return type === field.workspaceType ? { saved: JSON.stringify(value) } : WRONG_TYPE;
}
function serialize(field, value, options) {
    if (!field.writable)
        return { reason: "read_only" };
    if (value === "" && field.empty?.kind === "refused")
        return { reason: "empty_refused" };
    const writer = field.writer;
    if (writer === undefined)
        return field.savedType === "theme" ? serializeTheme(value) : serializeJson(field, value);
    let input;
    try {
        input = canonicalSettingInput(writer, value, PLAIN_INPUT_REFUSALS);
    }
    catch (error) {
        if (!(error instanceof InputRefusal))
            throw error;
        return { reason: "invalid", message: error.message };
    }
    const serializer = SERIALIZERS[writer.type];
    return serializer === undefined ? ofType(input, "string") : serializer(input, writer, options);
}
/**
 * The text a save sends for one workspace value. It converts and applies the empty-value rule; the API still checks
 * the value. A theme pair must also pass `checkThemePair`.
 */
export function settingToSaved(field, value, options = {}) {
    const result = serialize(field, value, options);
    return "saved" in result ? { ok: true, saved: result.saved } : { ok: false, field: field.name, ...result };
}
