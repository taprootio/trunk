import { readFileSync } from "node:fs";

import { FOOTER_DRAFT_VERSION } from "./footer-content.js";
import { FOOTER_CTA_STYLES } from "./footer-cta-styles.js";
import { CTA_ART_GUIDANCE } from "./content/cta-decoration-paint.js";

import { computeThemeProperties } from "@taprootio/espalier/shared/theme-properties";

import {
  DATA_SERIES_KEYS,
  DEFAULT_DATA_RAMP_STEPS,
  MAX_DATA_RAMP_STEPS,
  MIN_DATA_RAMP_STEPS,
} from "@taprootio/espalier/shared/data-colors";
import {
  COLOR_SOURCES,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  LIGHTNESS_KEYS,
  mergeTheme,
  NESTED_THEME_KEYS,
  ROLE_NAMES,
  SEMANTIC_COLOR_NAMES,
  STATUS_COLOR_SOURCES,
  TOKEN_PAIRINGS,
  VARIANT_COLOR_SOURCES,
} from "@taprootio/espalier/shared/theme";

import {
  APPEARANCE_FILES,
  APPEARANCE_FOOTER_FIELDS,
  APPEARANCE_READ_ONLY_FIELDS,
  APPEARANCE_SCALAR_FIELDS,
} from "./appearance-contract.js";
import {
  CHROME_NAVIGATION_UNAVAILABLE_MESSAGE,
  CHROME_OFFLINE_PAGE_LIMITATION,
  CHROME_REPORT_NAME_RULE,
} from "./chrome-input.js";
import { CLI_BINARY_NAME, PREVIEW_DESIGN_LOOP_POINTER } from "./constants.js";
import { getSettableComponentProperties } from "./espalier-shared.js";
import { FOOTER_ARTWORK_MAX_LAYERS, parseFooterArtwork } from "./footer-artwork.js";
import { withinByteBudget } from "./problems.js";
import { APPEARANCE_FIXED_VALUES, FOOTER_FIXED_VALUES, FOOTER_LINK_DEFAULTS, formatFixedValues } from "./styling-fixed-values.js";
import { FOOTER_LOGO_BOX, FOOTER_LOGO_SCALE_LIMITS } from "./footer-branding.js";
import { FOOTER_ALIGNMENT_LAYOUTS, FOOTER_POSITION_VALUES, FOOTER_TEXT_ALIGN_VALUES } from "./footer-alignment.js";
import {
  FOOTER_BACKGROUND_PRESENTATIONS,
  FOOTER_EXAMPLE,
  FOOTER_FADE_MODES,
  FOOTER_FIELD_INVENTORY,
  FOOTER_LIMITS,
  FOOTER_READ_ONLY_FIELDS,
  projectFooterSettingsForWorkspace,
  SOCIAL_LINK_URL_REQUIREMENT,
  SOCIAL_PLATFORM_KEYS,
  validateFooterDocument,
} from "./footer-contract.js";
import {
  describeSettingField,
  formatDefaultRendering,
  formatReferenceDefault,
  formatSettingSizes,
  formatSettingsReference,
  HEADING_SPACING_DEFAULTS,
  PAGE_BACKGROUND_IMAGE_RENDERING,
  PAGE_TEXTURE_BLEND_HELP,
  PAGE_TEXTURE_SIZE_HELP,
  PAGE_BACKGROUND_VERSUS_CANVAS,
} from "./setting-reference.js";
import { SETTINGS_TYPE_BRAND, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, SETTINGS_TYPE_TAPROOT_STYLES } from "./settings-catalog.js";
import {
  APPEARANCE_COLOR_CONSTRAINT,
  MAXIMUM_THEME_OPEN_MAP_ENTRIES,
  MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
  validateAndLintThemePair,
} from "./theme-validation.js";

let espalierVersion;

function getEspalierVersion() {
  espalierVersion ??= JSON.parse(
    readFileSync(new URL("package.json", import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json")), "utf8"),
  ).version;
  return espalierVersion;
}

export { OPTIONAL_THEME_FIELDS, THEME_FIELD_NAMES } from "./theme-validation.js";

const THEME_FIELD_TYPES = Object.freeze({
  componentProperties: "object",
  explicitMappingTokens: "semantic-token[]",
  stylesheets: "string[]",
  pageBackgroundImage: "string",
  pageBackgroundImageOpacity: "number",
  pageBackgroundImageSize: "string",
  pageBackgroundImageBlendMode: "string",
  boxBackgroundImage: "string",
  boxBackgroundImageOpacity: "number",
  vellumOpacity: "number",
  vellumBackgroundImage: "string",
  vellumBackgroundImageOpacity: "number",
  typeRatioMin: "number",
  // No default exists to infer a type from (ESP0285).
  contrastTargets: "object",
});

/** The lowest Lc a theme may declare (ESP0285, WCAG AA 4.5:1 still applies). */
const CONTRAST_TARGET_FLOOR_LC = 60;

/**
 * The paired inks whose APCA target a theme may lower, with their default Lc. Derived from Espalier's
 * pairing table the way Espalier derives its own list: above the floor, and not the action label.
 */
export function getContrastTargetMaximums() {
  return Object.fromEntries(
    Object.entries(TOKEN_PAIRINGS)
      .filter(([token, { targetLc }]) => token !== "actionText" && targetLc > CONTRAST_TARGET_FLOOR_LC)
      .map(([token, { targetLc }]) => [token, targetLc]),
  );
}

function exampleTheme(defaults, scheme) {
  return {
    ...structuredClone(defaults),
    seedColor: scheme === "light" ? "oklch(0.58 0.14 305)" : "oklch(0.72 0.11 305)",
    pageBackgroundImage: "",
    pageBackgroundImageOpacity: 0,
    // The shape pull writes for a theme authored through its roles: no cached
    // mappings and a marker that claims none. The defaults' complete
    // semanticMappings would hand every agent who copies this twenty entries
    // the resolver never applies, each one a warning.
    semanticMappings: {},
    explicitMappingTokens: [],
    anchors: {
      plum: { color: "#6f2a78", text: "#4b1553", hover: "#8a3d92" },
      paper: "#fffaf4",
      midnight: "#21172b",
    },
    // Contrasting on purpose: light headings sit in the dark anchor on the
    // light canvas, dark headings in the paper anchor on the dark canvas. The
    // pair is resolved and contrast-checked by assertPresentationExamples.
    roles: scheme === "light"
      ? {
        canvas: "primary",
        ink: { color: "primary", heading: "anchor:midnight" },
        accent: { color: "anchor:plum", text: "anchor:plum.text", hover: "anchor:plum.hover" },
        action: { color: "anchor:plum", ink: "anchor:paper" },
        structure: "primary",
      }
      : {
        canvas: "primary",
        ink: { color: "primary", heading: "anchor:paper" },
        accent: { color: "anchor:plum", text: "anchor:plum.hover", hover: "anchor:paper" },
        action: { color: "anchor:plum", ink: "anchor:paper" },
        structure: "primary",
      },
    contexts: {
      inverted: {
        canvas: "anchor:midnight",
        ink: { color: "anchor:paper", heading: "anchor:paper" },
        accent: { color: "anchor:plum", text: "anchor:paper", hover: "anchor:plum.hover" },
        action: { color: "anchor:paper", ink: "anchor:midnight" },
        structure: "anchor:paper",
        // Left to the engine, the paper action compiles to a grey button with
        // a pale label — the wrong way round for a swatch that wants dark ink.
        // A context declares its own action, so it needs its own pin; 0.88
        // carries the midnight label at Lc 83 without crowding the status
        // colours, which a paler stop does.
        tones: { "paper-band": 0.88 },
        // The band runs quieter than the root and relaxes its links to Lc 60.
        chroma: { background: { min: 0.01, max: 0.04 } },
        contrastTargets: { link: 60 },
        semanticMappings: { actionBackground: { source: "anchor:paper", lightness: "tone:paper-band" } },
        lightness: scheme === "light"
          ? { surface: 0.16, raised1: 0.2, raised2: 0.25, raised3: 0.3, raised4: 0.36, text: 0.96, ink: 0.99 }
          : { surface: 0.12, raised1: 0.16, raised2: 0.21, raised3: 0.27, raised4: 0.34, text: 0.96, ink: 0.99 },
      },
    },
    intents: { info: "#1467a8", danger: "#9c2433" },
    // Captions sit below body contrast on purpose: a deliberate theme choice, never below WCAG AA.
    contrastTargets: { typeCaption: 75 },
  };
}

export const THEME_EXAMPLE = Object.freeze({
  lightTheme: Object.freeze(exampleTheme(DEFAULT_LIGHT_THEME, "light")),
  darkTheme: Object.freeze(exampleTheme(DEFAULT_DARK_THEME, "dark")),
});

function themeField(name, description, constraints = {}) {
  const defaultValue = Object.hasOwn(DEFAULT_LIGHT_THEME, name)
    ? structuredClone(DEFAULT_LIGHT_THEME[name])
    : undefined;
  return Object.freeze({
    name,
    type: THEME_FIELD_TYPES[name]
      ?? (Array.isArray(defaultValue) ? "array" : typeof defaultValue === "object" ? "object" : typeof defaultValue),
    description,
    ...(defaultValue === undefined ? { inheritedWhenOmitted: true } : { default: defaultValue }),
    ...constraints,
  });
}

const THEME_GROUPS = Object.freeze([
  Object.freeze({
    name: "brand-color-model",
    summary: "Declare brand anchors, assign designer-facing roles, and retune fixed-meaning status families.",
    fields: Object.freeze([
      themeField("seedColor", "Base CSS color for geometric sources; accepts hex, rgb(), hsl(), and oklch()."),
      themeField("anchors", "Open map of named absolute colors and optional named slots.", {
        additionalProperties: true,
        maximumEntries: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
        namePattern: "lowercase slug beginning with a letter",
        maximumNameScalars: MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
      }),
      themeField("roles", "Closed map of designer-facing functional color roles.", { keys: ROLE_NAMES }),
      themeField("contexts", "Open map of named zones with role, lightness, tone, mapping, chroma, contrastTargets, and "
        + "component property overrides. A context may set its own chroma range, which replaces the root's for that token. "
        + "See taproot-site help tokens for the header and footer hairlines under border.", {
        additionalProperties: true,
        maximumEntries: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
      }),
      themeField("angles", "Closed geometric hue-angle map; finite values outside 0–360 produce warnings.", {
        keys: ["analogous", "complementary", "splitComplementary", "triadic"],
      }),
      themeField("semanticHues", "Closed hue-angle map for danger, success, warning, and info.", {
        keys: STATUS_COLOR_SOURCES,
      }),
      themeField("intents", "Closed optional color overrides for the four fixed-meaning status families.", {
        keys: STATUS_COLOR_SOURCES,
      }),
    ]),
  }),
  Object.freeze({
    name: "semantic-engine",
    summary: "Use roles first; pin individual semantic mappings only when roles cannot express the intent.",
    fields: Object.freeze([
      themeField("lightness", "Closed 0–1 lightness ramp.", { keys: LIGHTNESS_KEYS, minimum: 0, maximum: 1 }),
      themeField("tones", "Open map of named 0–1 lightness values for explicit mappings.", {
        additionalProperties: true,
        maximumEntries: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
        namePattern: "lowercase slug beginning with a letter",
        maximumNameScalars: MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
        minimum: 0,
        maximum: 1,
      }),
      themeField("chroma", "Closed semantic-token map of { min, max }; min ≥ 0, max ≤ 0.4, min ≤ max. A context may set "
        + "its own chroma map; its range replaces the root's for that token only, so a zone can run muted or saturated.", {
        keys: SEMANTIC_COLOR_NAMES,
        minimum: 0,
        maximum: 0.4,
      }),
      themeField("contrastTargets", "Optional map from a paired ink to the APCA Lc it is fitted to, set at the root or in "
        + "a context. A theme lowers a target from its default down to Lc 60 and never raises it; a lowered ink still "
        + "holds WCAG AA 4.5:1, so on a mid-tone ground it can land short of the declared Lc, and theme resolve and the "
        + "apca-target-unmet lint say so. theme resolve checks the full declared target; the lint stays quiet unless an ink "
        + "also misses Lc 75, so a caption lowered to Lc 85 that reaches Lc 80 is below target in resolve only. A context's "
        + "map merges over the root's per token. Example for a caption and a chrome band: {\"typeCaption\": 75, \"link\": 60}.", {
        keys: Object.keys(getContrastTargetMaximums()),
        minimum: CONTRAST_TARGET_FLOOR_LC,
        targetMaximums: getContrastTargetMaximums(),
      }),
      themeField("semanticMappings", "Closed semantic-token map of { source, lightness }.", {
        keys: SEMANTIC_COLOR_NAMES,
        sourceValues: COLOR_SOURCES,
        lightnessValues: LIGHTNESS_KEYS,
      }),
      themeField("explicitMappingTokens", "Espalier-maintained list of mappings intentionally pinned.", {
        values: SEMANTIC_COLOR_NAMES,
      }),
      themeField("variantChroma", "Closed optional 0–0.4 base-chroma overrides for non-primary sources.", {
        keys: VARIANT_COLOR_SOURCES,
        minimum: 0,
        maximum: 0.4,
      }),
    ]),
  }),
  Object.freeze({
    name: "typography-and-scale",
    summary: "Choose families and weights, then tune type, spacing, radius, and fluid viewport scales together.",
    fields: Object.freeze([
      ...["fontBody", "fontHeadings", "fontBrand", "fontMonospace"].map((name) =>
        themeField(
          name,
          "CSS font-family starting with a family from 'help fonts'; an unlisted family is not loaded. Empty "
            + "inherits the consuming surface's fallback.",
        )
      ),
      themeField(
        "fontMenu",
        "CSS font-family for navigation menu items and group labels, starting with a family from 'help fonts'; "
          + "empty falls back to fontBody, never to headings.",
      ),
      ...["fontWeightBody", "fontWeightHeadings", "fontWeightBrand", "fontWeightMonospace", "fontWeightMenu"].map(
        (name) =>
          themeField(
            name,
            "CSS font-weight. For a catalog family it must be one of the family's weights in 'help fonts' "
              + "(normal is 400, bold 700); validate and theme push refuse any other value, which would fail the "
              + "publish. Unset, it defaults to 400 for body and monospace and 700 for headings, brand and menu. A "
              + "single-face family needs its one weight; see 'help fonts'.",
          ),
      ),
      themeField("rootFontSize", "Root font size in px.", { minimum: 1, warningMaximum: 100 }),
      themeField("typeRatio", "Modular type-scale ratio.", { exclusiveMinimum: 1, warningMaximum: 1.3 }),
      themeField(
        "typeRatioMin",
        "Optional type-scale ratio at viewportMin, so headings step down on phones; typeRatio applies at viewportMax. "
          + "Above 1 and at most typeRatio. Unset, every viewport uses typeRatio.",
        { exclusiveMinimum: 1 },
      ),
      themeField("spaceRatio", "Modular spacing-scale ratio.", { exclusiveMinimum: 1, warningMaximum: 2 }),
      themeField("borderRadius", "Global border radius in rem.", { minimum: 0, warningMaximum: 10 }),
      themeField("viewportMin", "Minimum fluid-interpolation viewport in px.", { minimum: 100 }),
      themeField("viewportMax", "Maximum viewport in px; must exceed viewportMin.", { minimum: 200 }),
    ]),
  }),
  Object.freeze({
    name: "data-color",
    summary: "Keep categorical series distinguishable and use named ramps for ordered or diverging data.",
    fields: Object.freeze([
      themeField("dataPalette", "Closed eight-series map of CSS colors or anchor references.", {
        keys: DATA_SERIES_KEYS,
      }),
      themeField("dataRamps", "Open map of sequential or diverging ramp declarations.", {
        additionalProperties: true,
        maximumEntries: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
        stepMinimum: MIN_DATA_RAMP_STEPS,
        stepMaximum: MAX_DATA_RAMP_STEPS,
        stepDefault: DEFAULT_DATA_RAMP_STEPS,
      }),
    ]),
  }),
  Object.freeze({
    name: "surface-assets",
    summary: "Preserve pulled asset fields; use appearance image ids for the logos, favicon and canvas image. The page "
      + "background image is a theme field behind the page content, unlike the canvas image, which paints only the "
      + "side margins (help settings has both).",
    fields: Object.freeze([
      themeField("stylesheets", "Agent-authored site themes must keep this exact array empty.", { exact: [] }),
      themeField(
        "pageBackgroundImage",
        "CSS background-image (the app's Page style > Background image). " + PAGE_BACKGROUND_IMAGE_RENDERING
          + " Today it is a CSS url(...) of a delivered image, the src that .taproot-site-media.json records; it tiles "
          + "from the top-left at its natural pixel size unless pageBackgroundImageSize sets one. See canvas image in "
          + "help appearance for the separate side margins. The complete Taproot workspace includes an empty value.",
      ),
      themeField(
        "pageBackgroundImageOpacity",
        "How strongly the page background image shows, from 0 (invisible) to 1 (fully opaque).",
        { minimum: 0, maximum: 1 },
      ),
      themeField(
        "pageBackgroundImageSize",
        PAGE_TEXTURE_SIZE_HELP,
      ),
      themeField(
        "pageBackgroundImageBlendMode",
        PAGE_TEXTURE_BLEND_HELP,
      ),
      themeField(
        "boxBackgroundImage",
        "Optional background image on every box, painted above each box's fill. A component that sets its own box "
          + "background (--esp-box-background) shows that instead; no Taproot template does. Removing "
          + "boxBackgroundImage removes the image.",
      ),
      themeField(
        "boxBackgroundImageOpacity",
        "How strongly the box background image shows, from 0 (invisible) to 1 (fully opaque), fading it over each box's fill.",
        { minimum: 0, maximum: 1 },
      ),
      themeField("vellumOpacity", "Optional modal-vellum opacity.", { minimum: 0, maximum: 1 }),
      themeField("vellumBackgroundImage", "Optional inherited vellum background image."),
      themeField("vellumBackgroundImageOpacity", "Optional vellum image opacity.", { minimum: 0, maximum: 1 }),
    ]),
  }),
  Object.freeze({
    name: "component-properties",
    summary: "Set supported component styles in a scheme or a named context.",
    fields: Object.freeze([
      themeField("componentProperties", "Optional map of Espalier's settable CSS property names to authored values."),
    ]),
  }),
]);

/**
 * How a role binding becomes a rendered token, in the order the resolver
 * applies it. Stated once here so help theme, the walkthrough and the
 * validation warnings describe the same model (TR00801, TR00806).
 */
export const ROLE_RESOLUTION = Object.freeze({
  slots: Object.freeze({
    canvas: Object.freeze([]),
    ink: Object.freeze(["heading"]),
    accent: Object.freeze(["text", "hover"]),
    action: Object.freeze(["ink"]),
    structure: Object.freeze([]),
  }),
  bindingForms: Object.freeze([
    "A role takes one mapping source, or { color, ...slots } to bind its slots separately.",
    "A geometric source (" + COLOR_SOURCES.filter((source) => !STATUS_COLOR_SOURCES.includes(source)).join(", ")
    + ") is relative: it takes the seed hue through that family's angle and the token's lightness stop, so it moves "
    + "with seedColor and the lightness ramp. A status family (" + STATUS_COLOR_SOURCES.join(", ")
    + ") keeps its fixed hue from semanticHues (or its intents override) and does not move with seedColor.",
    "anchor:<name> is absolute in hue and chroma: the anchor's declared colour supplies both, and the token's own "
    + "lightness stop (with APCA enforcement) still sets its lightness. anchor:<name>.<slot> selects one of the "
    + "anchor's declared slots (text, hover, ...) as that hue-and-chroma source and resolves the same way; neither "
    + "form renders the declared colour verbatim.",
    "Because an anchor supplies the chroma, a near-white anchor makes a near-grey ramp. A canvas anchor around "
    + "#FFFDF4 carries about 1% chroma, so background, every layer, and every border resolve at that 1% however "
    + "vivid the rest of the palette is: the page reads grey and no role, lightness stop or seedColor can add the "
    + "colour back. Give the canvas anchor the brand's own colour at full strength and let the lightness stops do "
    + "the lightening — a violet #6136C9 canvas resolves to a pale violet background and carries about 11% chroma "
    + "by the third layer, where a pale lavender picked to 'look like a light background' caps the whole ramp at "
    + "its own 6%. Choose the hue before the chroma: saturating toward whichever hue holds the most chroma near "
    + "white gives a tan page whatever the brand is, because pale yellows survive there and pale violets and blues "
    + "do not.",
    "A canvas anchor needs to be its own anchor. The light ink on a dark band is usually the same near-white the "
    + "light scheme wanted for its page, so one anchor ends up serving both, and then it cannot be saturated "
    + "without putting brand-coloured text on a brand-coloured band. Declare a second anchor for the canvas and "
    + "leave the pale one to its ink duty.",
    "Anchors resolve per scheme: the same anchor:<name> in lightTheme and darkTheme reads each scheme's own anchors "
    + "table, so a dark scheme usually declares darker or lighter anchors under the same names.",
  ]),
  precedence: Object.freeze([
    "A mapping in semanticMappings wins for its token only when explicitMappingTokens names it. The marker is what "
    + "makes a mapping a pin: the resolver recompiles every token the marker leaves out, so a mapping it does not "
    + "name is a cached value that is never applied. To pin a token, set the mapping and add the token to the "
    + "marker; to let a role reach it, drop the token from the marker or delete the mapping. A document that "
    + "carries no explicitMappingTokens at all predates the marker, and every mapping in it is still a pin. The "
    + "marker is the root's alone: a mapping in a context's semanticMappings is a pin by itself, needs no marker, "
    + "and a context cannot carry one.",
    "Otherwise the token is compiled from the roles, and an APCA contrast check may nudge an action or ink stop so "
    + "the pair stays readable.",
    "Otherwise the Espalier default mapping applies.",
    "A context rebinds roles, lightness, tones and pins for one zone with the same precedence inside that zone. A root "
    + "pin applies inside every context unless that context pins the token itself. theme resolve shows the inherited "
    + "pin as inherited_pin. A root layer pin therefore reaches the header and footer contexts and the header drawer "
    + "(the header bar and footer paint their context's layer2, the drawer and vertical rail paint layer1) unless that "
    + "context pins the layer itself.",
  ]),
});

function themeLightness(value) {
  const match = /^oklch\(\s*([0-9.]+)/u.exec(value ?? "");
  return match ? Number(match[1]) : undefined;
}

/**
 * Each ink is checked against the surface it is actually painted on. A dark
 * example whose headings resolve to a dark anchor on a dark canvas validated
 * fine and read as a defect, so the examples must render as contrasting
 * pairs rather than merely validate. Action ink is the one that does not sit
 * on the canvas: it is painted on the action background, and pairing it with
 * the canvas asserts the wrong thing — an action ink chosen to read on a
 * dark button looked like a failure once the roles reached it.
 */
const EXAMPLE_CONTRAST_PAIRS = Object.freeze([
  ["--esp-color-text", "--esp-color-background"],
  ["--esp-color-headings", "--esp-color-background"],
  ["--esp-color-link", "--esp-color-background"],
  ["--esp-color-action-text", "--esp-color-action-background"],
]);

function assertExampleContrast(theme, scheme) {
  const properties = computeThemeProperties(
    mergeTheme(scheme === "light" ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME, theme),
    scheme,
  );
  for (const [token, surfaceToken] of EXAMPLE_CONTRAST_PAIRS) {
    const surface = themeLightness(properties[surfaceToken]);
    const lightness = themeLightness(properties[token]);
    if (surface === undefined || lightness === undefined || Math.abs(lightness - surface) < 0.4) {
      throw new Error(
        `${scheme} theme example: ${token} (${properties[token]}) does not contrast with ${surfaceToken} (${
          properties[surfaceToken]
        }).`,
      );
    }
  }
}

const HEADING_AND_QUOTE_COLORS = Object.freeze([
  "Per-level colors apply to native h1–h4 under esp-root, including prose, folder, archive, not-found, docs, and profile headings. The published page title uses the h1 color and the recipe card title uses the h2 color. Ingredients and group headings use their own rendered levels.",
  "Light-DOM component headings can inherit those colors, such as a slotted product-grid title. Component shadow headings and locally styled chrome headings keep the semantic headings color. This is guidance about the per-level heading tokens: --esp-footer-heading-color sets the footer heading ink.",
  "The editor and app draft preview color an authored h3 as h3. If publishing normalizes it to h2, the published page uses the h2 color.",
  "Set --esp-blockquote-bar-color for the quote bar and --esp-blockquote-glyph-color for the glyph. The glyph follows the bar when unset. --esp-blockquote-font-family sets the font of the quote's own paragraphs and lists. The quote fill defaults to layer 1, and --esp-blockquote-surface (layer1, layer2 or background) sets it.",
  "Espalier measures the native --esp-heading-N-color overrides against the scheme or context background at APCA Lc 60. The footer heading color is checked at WCAG 4.5:1 against the footer surface, or against the heading fill when one is set. The recipe card paints on layer1, where the same heading may have lower contrast.",
]);

/** TR01414: one elevation scale; components take a level, never their own geometry. */
const ELEVATION_RULE = Object.freeze([
  "Shadows have three levels, --esp-shadow-1 to --esp-shadow-3. A scheme root or a context sets each level's offsets and blur with --esp-shadow-N-geometry (an inline offset, a block offset and an optional blur), and every consumer of that level there follows. --esp-button-shadow-color recolors the theme elevation levels used for button rest and hover; other elevations and the focus glow keep the theme's shadow color, and a raw CSS shadow keeps its declared color. An outline button casts the theme shadow only when the theme sets --esp-button-outline-background in componentProperties.",
  "A component that takes a shadow takes a level (none, 1, 2 or 3), never its own geometry: --esp-box-shadow and --esp-button-shadow are examples. Raised and elevated sections, boxes and cards read the same levels.",
  "A card grid with interaction press rests on level 2, moves 0.125rem toward its shadow on hover and shows level 1, and moves 0.25rem with no shadow when pressed. It looks like a press when levels 1 and 2 are hard offsets, so set the geometry to match the steps.",
  'Example componentProperties for a hard-offset look: {"--esp-shadow-1-geometry": "2px 2px 0", "--esp-shadow-2-geometry": "4px 4px 0"}.',
]);

/** ESP0285: a zone's own chroma, and deliberately lowered contrast targets. */
const CONTEXT_CHROMA_AND_CONTRAST = Object.freeze([
  "A context may set chroma, a { min, max } range per semantic color. Its range replaces the root's for that color only, so one zone can run muted or saturated while the rest of the theme keeps its palette. Layered themes merge it per color.",
  "contrastTargets lowers a paired ink's APCA target from its default toward Lc 60, at the root or in a context: typeOverline and typeCaption (default Lc 90), and typeLabel, typeLead, text, link, linkHover and dangerText (default Lc 75). A theme only lowers a target, never raises it, and actionText cannot be set. A lowered ink still holds WCAG AA 4.5:1, so on a mid-tone ground it can land short of the declared Lc; theme resolve reports each pair against its full effective target and where it came from (theme or context). The apca-target-unmet lint judges against the lower of that target and Lc 75, so a caption lowered to Lc 85 that reaches Lc 80 is below target in resolve while the lint stays quiet. A context's map merges over the root's per token, so a context can set a token back to its default. Example: {\"typeCaption\": 75} at the root, and {\"link\": 60} in a chrome band's context.",
]);

/**
 * Example for the header control properties (ESP0289). The help text and the
 * tests share it, so the example cannot drift from what validate accepts.
 */
export const HEADER_CONTROLS_EXAMPLE = Object.freeze({
  "--esp-header-theme-toggle-style": "plain",
  "--esp-header-menu-button-style": "plain",
  "--esp-header-plain-icon-color": "--esp-color-headings",
});

/** Where the properties Espalier 7.15.0 and 7.16.0 add are found, so a designer need not read the manifest. */
const NEWER_PROPERTIES = Object.freeze([
  "Espalier 7.15.0 and 7.16.0 added these settable properties. help theme <component> lists each with its range and default, and help theme --find <text> finds a property by a word in its name or description.",
  "Breadcrumb pills (esp-breadcrumb): --esp-breadcrumb-background, --esp-breadcrumb-border-color, --esp-breadcrumb-border-width, --esp-breadcrumb-shape. The link and current-page inks are fitted to an authored fill.",
  "Header buttons (esp-header-button): --esp-header-button-background, --esp-header-button-color, --esp-header-button-border-color, --esp-header-button-border-width, --esp-header-button-shadow, --esp-header-button-shape. Use shadow elevation 1 or 2: a step-3 shadow can be clipped by a standard header.",
  "Button shape (esp-button): --esp-button-shape. Shapes take pill, theme or square.",
  "Image frame and banner overlay ink (esp-image): --esp-image-border-color, --esp-image-overlay-color.",
  "Info cards (esp-info): --esp-info-background, --esp-info-color, --esp-info-border-color, --esp-info-border-width, --esp-info-border-style, --esp-info-icon-color. The text color is fitted to an authored fill.",
  "Elevation opacity (esp-root): --esp-shadow-1-opacity, --esp-shadow-2-opacity, --esp-shadow-3-opacity.",
  "Heading glow (esp-root): --esp-heading-glow-color, --esp-heading-glow-blur, --esp-heading-glow-opacity. A context can turn it off or back on.",
  "Header controls (esp-header, 7.16.0): --esp-header-theme-toggle-style, --esp-header-menu-button-style, --esp-header-plain-icon-color. These are theme properties, set per scheme or in a context; Taproot has no setting for them. Set a style to plain to draw that control as a bare icon, which suits a header over a photograph or a tinted ground where a filled button looks heavy. The compiler fits the plain icon only against the solid grounds (layer 2 in the header bar, layer 1 for the full-screen drawer's close control), so check the icon and its focus ring against the real image in both schemes, including before scroll for a transparent header. Example componentProperties: " + JSON.stringify(HEADER_CONTROLS_EXAMPLE) + ".",
  "The page sheet is not a theme property: its width, corners and canvas inset are Taproot page settings.",
  "The gutter beside a page sheet is the page canvas fill, --esp-page-canvas-background (esp-page), and it is a theme property: set it per scheme under componentProperties, to a semantic color token such as --esp-color-layer-3 or a { source, lightness } mapping, never a literal color. It is layer 1 until you set it. A named context changes the gutter only when it contains esp-page.",
]);

export function getThemeReference() {
  const version = getEspalierVersion();
  return {
    title: "Espalier " + version + " complete site-theme contract",
    referenceKind: "theme",
    espalierVersion: version,
    workspaceFile: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
    themePaths: ["settings.lightTheme", "settings.darkTheme"],
    completeBaselineRequired: true,
    nestedMergeGroups: NESTED_THEME_KEYS,
    groups: THEME_GROUPS,
    componentProperties: structuredClone(getSettableComponentProperties()),
    headingAndQuoteColors: HEADING_AND_QUOTE_COLORS,
    elevationRule: ELEVATION_RULE,
    contextChromaAndContrast: CONTEXT_CHROMA_AND_CONTRAST,
    newerProperties: NEWER_PROPERTIES,
    vocabulary: {
      roles: ROLE_NAMES,
      colorSources: COLOR_SOURCES,
      statusFamilies: STATUS_COLOR_SOURCES,
      lightnessStops: LIGHTNESS_KEYS,
      semanticColors: SEMANTIC_COLOR_NAMES,
      dataSeries: DATA_SERIES_KEYS,
    },
    roleResolution: ROLE_RESOLUTION,
    workflow: [
      "Run taproot-site pull and edit its complete light/dark pair. It resolves stored values over the same defaults used to render the site.",
      "Define brand anchors, then canvas, ink, accent, action and structure roles in both schemes. Canvas chroma applies to the background, layers and borders, so use the saturation you want on those surfaces.",
      "Check filled actions early. The engine picks a mid-band stop independently of ramp seating and the action role. Set semanticMappings.actionBackground to pin it. Around L 0.55–0.83 no ink reaches APCA Lc 75 for a button label. An L 0.81 gold may compile to a brown fill with a pale label. Pinning L 0.85 instead reached Lc 76 with a dark label.",
      "Name custom tones with lowercase slugs such as gold-band. theme push refuses a mapping to an undeclared tone.",
      "Run taproot-site theme resolve offline after editing. Use --scheme, --context, --json or --site for stored values. It reports oklch and hex, origin (compiled, pinned, inherited_pin), and WCAG AA ratios (4.5:1 text, 3:1 large text and UI) for semantic and site-chrome pairs. Paired component properties include APCA measurements and adjustment. theme.contrast_text_below_aa flags the field without failing the run. When the printed report lists omittedSurfaces, add --out <file.json> to also write the complete report to a new file: every scheme and context, every token paint, no omissions; stdout still prints the bounded result with outFile.",
      "theme push, its --dry-run, and offline validate report each Espalier fit lint <id> in both schemes. A component pair is linted where it is authored or where a context changes its ground. Read action-anchor-inversion (a flipped fill), apca-target-unmet (an unresolved pair), action-canvas-separation and link-hover-ordering. Where available, 'Nearest passing value: …' was checked against the theme for new warnings. validate and theme push refuse missing font faces with theme.font_weight_unavailable and name the nearest weight.",
      "Use contexts for whole zones. When brightness changes, rebind lightness. A context's own action needs its own actionBackground pin to avoid the compiled mid-band or inherited root pin.",
      "Style place reviews through three site-publishing-preferences contexts: placeCardContext for the address card (esp-info), placeVerdictContext for the verdict badge (esp-badge) and saveButtonContext for the Save button (esp-button). Set componentProperties inside each named context.",
      "Set a published comments band's surface or top divider with the properties in help theme esp-section. "
      + "Use the scheme's componentProperties, or add them to a context named comments declared in both schemes. "
      + "Use transparent to show the page's texture, and set --esp-section-band-border-width to 0rem or "
      + "--esp-section-band-border-style to none to hide the divider.",
      "In the context named by saveButtonContext, set --esp-button-font-family to body or heading and "
      + "--esp-button-font-size to a size from 0.75rem through 2rem. See help theme esp-button.",
      "Set purpose to artwork on a context reserved for artwork tint. The compiler still checks semantic colors and component paint you explicitly opt into.",
      "Tune type, space ratios, radii and viewport interpolation together. Each scheme can use different heading, body and brand faces.",
      "For published preformatted code, set --esp-pre-background and --esp-pre-color together. Espalier checks "
      + "the pair for contrast. --esp-pre-shadow chooses an elevation using the theme’s shadow geometry. Set these "
      + "properties per scheme or context. Long lines scroll inside the code block. Inline code keeps its existing styling. "
      + "On Standard sites, enable codeCopyEnabled in site publishing preferences to add a keyboard-accessible Copy button.",
      `For call-to-action panels, the artwork's mask uses the tint token from the panel context. ${CTA_ART_GUIDANCE} Run validate for possible low contrast in each scheme, and see help component cta for the Markdown fields.`,
      "Retune status intents at the root and data palettes separately. Statuses and action are re-rendered at the action color's lightness stop and chroma. Fills closer than 0.045 apart in OKLab raise an advisory warning. Intents are set per scheme at the root; a context cannot set its own. For a context warning involving action, adjust that context's action color. For a warning between two statuses, adjust the root intents. statusWarningPaints shows which components paint the color and statusWarningPaintsOmitted counts dropped warnings. A proposal stays within 16 degrees of its hue. When none passes, adjust the action stop, chroma or other hue family.",
      "theme resolve reports contextUsage for every named context. scope is workspace or site, status is complete, partial or unavailable, and contexts holds { context, usedBy } rows. usedBy gives header, footer, listingCards, placeCard, placeVerdict and saveButton booleans (null if unknown), plus folders (folder pages that name the context as their card colors), sections and ctas counts (null without page evidence, including --site and settings-only Docs workspaces). Partial counts cover valid readable sources. Inventory errors supply reason. omitted counts rows left out of JSON. Use narrowWith or --context to narrow. An omitted report sets contextUsageOmitted if it fits, or prints progress. The text view prints usage rows. "
      + "Context warnings retain usedBy (null when no uses were found). The first paint record for each warning can include usedIn: { items: [{ file, kind, position }], total, truncated }, at most 20 in document order. position is the one-based ordinal among all sections or CTAs of that kind. contextUsageSkipped has the same limit and { file, code } rows for sources that fail the offline content checks. Text shows 'Not counted' and explains an unreadable inventory. JSON may omit these bounded details. validate reports skipped sources in progress.",
      "Use semanticMappings only for meanings roles and contexts cannot express; scattered pins shadow the coherent model. pull keeps only authored pins there and lists them in explicitMappingTokens; a mapping the marker does not name is never applied, so a hand-added pin at the root needs its token added to the marker or theme push reports it as inert. A pin inside a context needs no marker.",
      "Run theme push --dry-run and clear its warnings, fit lints included (a status-color warning in a context that renders no status UI may stay); then run theme push and verify text, actions, focus states, and both schemes in authoring previews. " + PREVIEW_DESIGN_LOOP_POINTER,
    ],
    example: THEME_EXAMPLE,
  };
}

/** The group name of the manifest entries that belong to no component. */
export const SHARED_HOOKS_GROUP = "shared-hooks";

function withoutRepeatedFields(entries) {
  return entries.map(({ category: _category, settable: _settable, ...entry }) => entry);
}

function propertyGroups(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const name = entry.component ?? SHARED_HOOKS_GROUP;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
  }
  return groups;
}

/**
 * `help theme --json` must fit the GitHub output limit (TR01476), so its default response lists each
 * component with its property names and counts, and `help theme <component>` returns the full entries.
 * `getThemeReference()` and the text listing stay complete.
 */
export function getThemeIndexReference() {
  const { componentProperties, ...reference } = getThemeReference();
  return {
    ...reference,
    componentPropertyGroups: [...propertyGroups(componentProperties)].map(([group, entries]) => ({
      group,
      count: entries.length,
      properties: entries.map(({ name }) => name),
      helpCommand: `${CLI_BINARY_NAME} help theme ${group}`,
    })),
  };
}

/** One component's full settable entries, or undefined for a name with none. */
export function getThemeComponentReference(group) {
  const entries = propertyGroups(getThemeReference().componentProperties).get(group);
  if (entries === undefined) return undefined;
  return {
    title: `Espalier ${getEspalierVersion()} settable properties: ${group}`,
    referenceKind: "theme-component",
    espalierVersion: getEspalierVersion(),
    group,
    usage: `${CLI_BINARY_NAME} help theme ${group} [--json]`,
    componentProperties: withoutRepeatedFields(entries),
  };
}

export function listThemeComponentGroups() {
  return [...propertyGroups(getSettableComponentProperties()).keys()];
}

// A search answer keeps well inside the 64 KiB output bound beside its envelope.
const THEME_SEARCH_BYTES = 40 * 1024;

/**
 * The settable properties whose name contains `text`, or, with `inDescriptions`, whose name or description does,
 * across every group (TR01485 F9). A designer who knows a feature by its words (`esp-heading`, `glow`) finds the
 * property and its owning group without reading each group. Undefined when nothing matches.
 */
export function searchThemeProperties(text, { inDescriptions = false } = {}) {
  // The trimmed term is what matches and what every echo below shows, so padding cannot grow the answer.
  const term = text.trim();
  const needle = term.toLowerCase();
  if (needle === "") return undefined;
  const matches = getSettableComponentProperties().filter((entry) =>
    entry.name.toLowerCase().includes(needle) || (inDescriptions && entry.description?.toLowerCase().includes(needle) === true)
  );
  if (matches.length === 0) return undefined;
  const entries = withoutRepeatedFields(matches).map((entry) => ({ group: entry.component ?? SHARED_HOOKS_GROUP, ...entry }));
  const shown = withinByteBudget(entries, THEME_SEARCH_BYTES);
  const flag = inDescriptions ? `--find ${JSON.stringify(term)}` : term;
  return {
    title: `Espalier ${getEspalierVersion()} settable properties matching '${term}'`,
    referenceKind: "theme-search",
    espalierVersion: getEspalierVersion(),
    search: term,
    searched: inDescriptions ? "names and descriptions" : "names",
    usage: `${CLI_BINARY_NAME} help theme ${flag} [--json]`,
    matchCount: matches.length,
    ...(shown.length < matches.length
      ? { truncated: true, narrowWith: `Search a longer term; ${matches.length - shown.length} more properties match.` }
      : {}),
    groups: [...new Set(matches.map((entry) => entry.component ?? SHARED_HOOKS_GROUP))].sort(),
    componentProperties: shown,
  };
}

function appearanceColorReference(definition) {
  return definition.type === "appearance-color"
    ? {
      allowedTokens: [...definition.allowedTokens],
      customForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
      maximumLength: APPEARANCE_COLOR_CONSTRAINT.maximumLength,
    }
    : {};
}

const TAG_LISTING_WORKFLOW = Object.freeze([
  "Assign tags: [Soups] to your recipes (help recipe).",
  'Create pages/soups.md with an introduction and a component:latest-posts fence containing {"tags":["Soups"],"count":"all"}.',
  "Run pages push and pull. Find the /soups resourceId in .taproot-site-manifest.json.",
  'Set settings.tagDestinations to {"Soups":"<resourceId>"} and pageTagBadges to "page-and-cards" in settings/site-publishing-preferences.json. Design permission (site.theme.manage) is required.',
  "Validate, run theme push --dry-run, then theme push. Approve the pages and deploy to staging.",
  "The Soups badges open /soups. Taproot does not generate tag pages.",
]);

/**
 * Values several appearance fields share. The JSON topic states each once under sharedValues and the fields name it
 * ("sharedValues.<name>"), which keeps help appearance --json inside the output bound.
 */
const APPEARANCE_SHARED_VALUES = Object.freeze({
  colorCustomForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
  ...HEADING_SPACING_DEFAULTS,
});
const SHARED_VALUE_PREFIX = "sharedValues.";
const SHARED_VALUE_KEYS = ["customForms", "defaultRendering"];

function withSharedValueNames(field) {
  const named = { ...field };
  for (const key of SHARED_VALUE_KEYS) {
    const name = Object.keys(APPEARANCE_SHARED_VALUES).find((candidate) => APPEARANCE_SHARED_VALUES[candidate] === field[key]);
    if (name !== undefined) named[key] = SHARED_VALUE_PREFIX + name;
  }
  return named;
}

/** Puts a field's shared values back for the text help. */
export function withSharedValues(reference, field) {
  const resolved = { ...field };
  for (const key of SHARED_VALUE_KEYS) {
    if (typeof field[key] === "string" && field[key].startsWith(SHARED_VALUE_PREFIX)) {
      resolved[key] = reference.sharedValues[field[key].slice(SHARED_VALUE_PREFIX.length)];
    }
  }
  return resolved;
}

export function getAppearanceReference() {
  const scalarFields = APPEARANCE_SCALAR_FIELDS.map((field) => ({
    file: APPEARANCE_FILES[field.settingsType],
    path: "settings." + field.name,
    ...describeSettingField(field.settingsType, field.name),
    type: field.type,
    ...(field.values ? { values: [...field.values] } : {}),
    ...(field.minimum !== undefined ? { minimum: field.minimum, maximum: field.maximum } : {}),
    ...(field.maximumLength !== undefined ? { maximumLength: field.maximumLength } : {}),
    ...(field.step !== undefined ? { step: field.step } : {}),
    ...(field.optional ? { optional: true } : {}),
    ...appearanceColorReference(field),
  }));
  return {
    title: "Site appearance workspace and theme-push contract",
    referenceKind: "appearance",
    usage: CLI_BINARY_NAME + " theme push",
    designLoop: PREVIEW_DESIGN_LOOP_POINTER,
    fixedValues: structuredClone(APPEARANCE_FIXED_VALUES),
    fields: [
      {
        file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
        path: "settings.lightTheme",
        ...describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, "lightTheme"),
        type: "complete-espalier-theme",
      },
      {
        file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
        path: "settings.darkTheme",
        ...describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, "darkTheme"),
        type: "complete-espalier-theme",
      },
      ...scalarFields,
      ...APPEARANCE_FOOTER_FIELDS.map(field => ({
        file: field.file,
        path: field.path,
        ...describeFooterField("FooterSettings", field.name),
        optional: field.optional,
      })),
    ].map(withSharedValueNames),
    sharedValues: APPEARANCE_SHARED_VALUES,
    readOnlyProjections: APPEARANCE_READ_ONLY_FIELDS.map((field) => ({
      ...field,
      ...describeSettingField(
        field.file === APPEARANCE_FILES[SETTINGS_TYPE_BRAND] ? SETTINGS_TYPE_BRAND : SETTINGS_TYPE_TAPROOT_STYLES,
        field.path.slice("settings.".length),
      ),
    })),
    pageBackgroundVersusCanvas: PAGE_BACKGROUND_VERSUS_CANVAS,
    tagListingWorkflow: TAG_LISTING_WORKFLOW,
    fieldMap: CLI_BINARY_NAME
      + " help settings maps every pulled field, including the read-only ones, to its app control.",
    imageReferences:
      "Use site-owned image ids retained from pull or returned by media upload. URLs are server projections, never authored inputs.",
    logoContract:
      "lightLogoId and darkLogoId supply expanded artwork. lightCompactLogoId and darkCompactLogoId supply compact artwork for Fixed headers above 1.0 when a regular logo resolves. "
      + "Pending or failed compact art keeps the regular logo. Inactive choices are retained. For each slot, upload the highest-resolution file you have and assign it. Taproot makes WebP sizes from one image ID. "
      + "An @2x or @3x suffix is just a filename, and nothing pairs it with another file. Standard sites fall back to the other scheme, then brand text. Profiles fall back to Taproot for light and to light for dark. "
      + "Use PNG or WebP with genuine alpha, including inside letters. Trim padding and check the delivered mark in both schemes.",
    faviconContract:
      "Upload a square, simplified brand mark and set brand.faviconId in settings/brand.json, then run theme push. "
      + "faviconUrl is read-only. Check that the published icon loads and reads at 16 and 32 pixels in light and dark tabs.",
    logoContrastContract:
      "logoVariant is empty (Match the color scheme), light (Light-background logo), or dark (Dark-background logo). The header and footer choose independently. Deleting the key resets it on theme push. Footer overrides and scale still apply. "
      + "validate flags brand.logo_on_surface as a layer2 brightness heuristic. Footer background art and unknown offline profile fallbacks are unchecked. "
      + "Evaluate lightLogoId against the rendered light-scheme header and darkLogoId against the rendered dark-scheme header at desktop and compact/mobile widths. "
      + "Transparent pixels provide no contrast. Inspect the visible mark and supply scheme-specific logo assets if one mark lacks contrast in either scheme.",
    chromeContrastContract:
      "theme resolve, validate and theme push check registered header and footer colors in both schemes. Text needs 4.5:1. Icons and focus indicators need 3:1. "
      + "Inspect background artwork and states outside the audited interactions on staging. "
      + `Offline reports leave ${CHROME_OFFLINE_PAGE_LIMITATION} unchecked. `
      + "Approved pages count as links on staging. skippedNavigationLinks lists draft_page, missing_page or unknown_path with location, resourceId and path. The path is null when no known page has that ID. "
      + "theme resolve --site reads the page inventory. A staged edit to a live page or a truncated inventory can leave its production path unknown. "
      + "Settings-only Docs validation lacks the navigation and page inventory. "
      + CHROME_NAVIGATION_UNAVAILABLE_MESSAGE + " If report-name eligibility is unknown, only validate "
      + `lists ${CHROME_REPORT_NAME_RULE} in siteChecks.skipped.`,
    headerWidthContract: "headerWidth 'contained' aligns the brand and controls with content. 'wide' moves them to the viewport edges. "
      + "For viewport-wide image banners, pair headerWidth 'wide' with headerLayout 'centered-menu'. validate hints when a root-band page keeps a contained header.",
    blockSpacingContract:
      "Block spacing scales gaps and heading margins with text size. Compact uses ¾ of standard and roomy 1½ in both schemes. "
      + "A padded section keeps its last text gap. Banners stay flush and spacers add height. Select Taproot styles at deploy. "
      + 'For heading gaps, use 0 to 6 rem in 0.25 steps as strings such as "2.5" or "0". Omit units and extra zeroes. Empty follows Block spacing. Gaps apply beside eligible adjacent blocks. '
      + "The before value takes precedence over the previous heading’s after value, including zero. "
      + "Page preview styles its authored levels. Published pages and staged server preview use the normalized published outline. "
      + "Content edges and boundaries beside banners, spacers, layout-empty blocks or unclassified elements follow Block spacing. "
      + "A flow with a float or an inheriting image whose effective placement is unknown keeps the preset. "
      + "A body with adopted content or an integration placement keeps the preset throughout its sections and columns. "
      + "Headings outside authored flows, such as generated introductions and managed static output, keep their original geometry. "
      + "In articles, albums, recipes and place reviews, headingH1SpaceAfter also customizes the gap to the first metadata row. "
      + "By default, the title-to-metadata and byline-to-tags gaps follow Block spacing. The header-to-body gap is separate.",
    breadcrumbContract:
      "On Standard sites, published breadcrumb trails show folder ancestors only. breadcrumbSeparator requires at least two folder ancestors. "
      + "breadcrumbTrailEnd 'same' reuses it and 'none' hides the end. Set --esp-breadcrumb-separator-color and --esp-breadcrumb-separator-size per theme. "
      + "For spacing and unframed shape at 50em and narrower, see help theme --find breadcrumb. "
      + "Built-in chevron, line-arrow and slash take --esp-breadcrumb-separator-stroke-width from 0.5 to 6 (default 2). "
      + 'In taproot-styles.json, set breadcrumbSeparatorArtwork or breadcrumbTrailEndArtwork to a workspace file such as {"file":"sprig.svg","color":"theme"}. '
      + 'Paths are workspace-relative. "theme" follows each scheme and "original" preserves paint. Pull returns geometry. Clear with "". The separator mirrors in RTL and a separate end mark keeps its direction. '
      + "Use an ASCII SVG up to 8 KiB, a positive viewBox, and 1 to 16 direct paths of up to 1024 characters each. "
      + "Paint accepts #RGB, #RRGGBB, currentColor or none. Stroke width is 0 to 64. Separate viewBox numbers and arc flags with spaces. Coordinates must fit ±32768. "
      + "Groups, transforms, styles, links, XML declarations, DOCTYPE and scripts are refused with theme.breadcrumb_artwork_invalid, which names the file. Help artwork covers the library uses.",
    menuContract:
      "navDrawerStyle 'full-screen' (the published default) centers the brand above the mobile menu. 'panel' keeps a side panel for grouped menus. "
      + "navDrawerTransition chooses fade, slide-down, slide-up, slide-left or slide-right. Set fontMenu and fontWeightMenu per theme alongside fontBrand, and an empty fontMenu falls back to the body font.",
    changeSet: [
      "the footer context and logo variant, saved alongside the theme and header presentation",
      "default scheme, assets, favicon, breadcrumbs, heading spacing, article and header settings. Omit article fields to preserve them. Use an empty string to reset.",
      'recipeJumpControl, recipeTagsIcon, recipeTagsContent, tag bar colors, pageTagBadges, listing cards (e.g. "listingCardLayout": "below", "listingCardImageShape": "arch"), place review contexts, Save button style and alignment, and optional destination maps in settings/site-publishing-preferences.json',
      "the complete light theme and the complete dark theme",
    ],
    atomic: true,
    revision:
      "pull records the appearance revision. theme push saves atomically against it or returns theme.concurrent_modification. "
      + "The revision includes recipeJumpControl, recipeTagsIcon and pageTagBadges when they differ from their defaults. "
      + "Nondefault appearance (including recipeTagsContent and codeCopyEnabled), destination maps, reusable blocks and article-end rules also count, including explicit zero heading gaps. "
      + "Footer prose, links, images and other publishing scalars are outside the revision. Footer saves retain context and baseline.",
    dryRun: CLI_BINARY_NAME + " theme push --dry-run lists changed JSON paths and shows whether the baseline is current or a pending save would replay, without writing.",
    retry: "theme push records a pending save before sending it. After a lost response, rerun with the same files to replay the original baseline. "
      + "The site returns applied=false when the change is already saved. Editing the files breaks the replay, so pull again if the revision moved.",
    recovery: "On theme.concurrent_modification save copies of your edits, run " + CLI_BINARY_NAME
      + " pull, reapply the edits and push again. A server without atomic save returns theme.server_unsupported.",
    footerBoundary:
      "theme push owns header and footer contexts and logo variants. Use footer push for prose, links, layout, logos, images, fade and padding.",
    surfaceContexts:
      "Header, footer, listing card, place card, verdict and Save contexts must be declared in both themes. Empty follows the page. Omitted header and footer contexts clear on theme push, and omitted publishing contexts stay. "
      + "Unknown names fail settings.context_unknown. Repoint a surface in the same push when dropping its context to avoid theme.context_in_use. Clear any folder card colors that use it and push the page first (help page generated).",
    footerContentGuard: "theme push --dry-run lists unpushed footerContent differences separately. A live push returns theme.unpushed_footer_content until those edits are saved with footer push or discarded with pull. "
      + "For theme.pull_required on an older workspace, footer push records the baseline while keeping edits. Pull records it and discards edits.",
  };
}

const FOOTER_DEFAULTS = projectFooterSettingsForWorkspace({});
const FOOTER_SCHEME_DEFAULTS = FOOTER_DEFAULTS.light;
const FOOTER_LOGO_RENDERS = "The brand logo in the enabled footer, in this color scheme.";
const FOOTER_BACKGROUND_RENDERS = "The background behind the enabled footer content, in this color scheme.";
const FOOTER_FIELD_DETAILS = Object.freeze({
  "FooterSettings.logoVariant": {
    appLabel: "Footer > Logo",
    description: "Theme-owned artwork choice: empty matches the scheme. Light or dark forces that scheme's effective artwork after its footer override. Footer push strips it and retains the local choice. Only empty, light and dark are accepted.",
    renders: "The brand logo in the enabled footer.",
  },
  "FooterSettings.context": {
    appLabel: "Footer > Colors",
    description:
      "Theme-owned color context. Empty follows the page. Declare the name in both schemes and save it with theme push. Footer push preserves local presentation edits. The footer base paints the context's layer2, so a layer2 pin in the root theme or in this context sets its background.",
    renders: "The enabled footer's background (the context's layer2), text, links and controls.",
  },
  "FooterSettings.enabled": {
    type: "boolean",
    renders: "Controls whether every published page has the configured footer.",
  },
  "FooterSettings.showBrand": {
    type: "boolean",
    renders: "Controls whether the enabled footer includes the brand region.",
  },
  "FooterSettings.showBrandText": {
    type: "boolean",
    renders: "Shows the name in the enabled footer's brand region when the brand is on.",
  },
  "FooterSettings.brandSpan": {
    type: "integer",
    minimum: 1,
    maximum: FOOTER_LIMITS.brandSpanMax,
    renders: "The number of grid columns the brand region spans in the footer's wide layout.",
  },
  "FooterSettings.asideSpan": {
    type: "integer",
    minimum: 1,
    maximum: FOOTER_LIMITS.asideSpanMax,
    renders: "The number of grid columns the aside region spans in the footer's wide and wrapped layouts.",
  },
  "FooterSettings.asideCtaStyle": {
    type: "enum",
    values: FOOTER_CTA_STYLES,
    description: "Choose a regular link, bold link or a compact button. An empty value selects link.",
    renders: "The call to action in the enabled footer's aside region.",
  },
  "FooterSettings.brandHoverGrow": {
    type: "boolean",
    description:
      "Grows the footer brand slightly on hover, by the same fixed scale as the header's brandHoverGrow. Save it with footer push.",
    renders: "Footer logo and brand text on hover",
  },
  "FooterSettings.brandSize": {
    type: "enum",
    values: ["standard", "large"],
    description: "Brand text size; logoScale independently sets the logo size.",
    renders: "The name in the enabled footer's brand region.",
  },
  "FooterSettings.logoScale": {
    type: "decimal-string",
    ...FOOTER_LOGO_SCALE_LIMITS,
    description:
      "Logo size from 1.0 through 5.0 in 0.1 steps. Empty and 1 normalize to 1.0. An old absent or null value migrates to 1.5 for large brand text, otherwise 1.0; pull and footer push materialize it. Whitespace, exponents, numeric JSON values and extra decimal places are refused.",
    renders: "The brand logo at every width in the enabled footer.",
  },
  "FooterSettings.logoBox": {
    type: "enum",
    values: ["fixed", "natural"],
    description:
      "Fixed keeps scaled logo height, including unused image-box space. Natural fits the constrained artwork dimensions without cropping alpha padding. Omitted, null or empty is fixed.",
    renders: "The image box in the enabled footer's brand region.",
  },
  ...Object.fromEntries(Object.entries({
    alignment: "The default alignment across the enabled footer's content regions in each layout.",
    brandAlignment: "The brand region in each footer layout.",
    asideAlignment: "The aside region in each footer layout.",
  }).map(([name, renders]) => [
    `FooterSettings.${name}`, { type: "FooterResponsiveAlignment|null", default: null, inheritedWhenOmitted: true, renders },
  ])),
  "FooterSettings.bottomAlignment": {
    type: "FooterResponsiveInlineAlignment|null",
    default: null,
    inheritedWhenOmitted: true,
    renders: "The bottom row's horizontal and text alignment in each footer layout.",
  },
  ...Object.fromEntries(
    ["FooterResponsiveAlignment", "FooterResponsiveInlineAlignment"].flatMap(type =>
      FOOTER_ALIGNMENT_LAYOUTS.map(layout => [
        `${type}.${layout}`,
        {
          type: type === "FooterResponsiveAlignment" ? "FooterAlignment|null" : "FooterInlineAlignment|null",
          inheritedWhenOmitted: true,
        },
      ])
    ),
  ),
  ...Object.fromEntries(["FooterAlignment", "FooterInlineAlignment"].flatMap(type => [
    [`${type}.horizontal`, { type: "enum", values: ["", ...FOOTER_POSITION_VALUES], inheritedWhenOmitted: true }],
    [`${type}.textAlign`, { type: "enum", values: ["", ...FOOTER_TEXT_ALIGN_VALUES], inheritedWhenOmitted: true }],
  ])),
  "FooterAlignment.vertical": { type: "enum", values: ["", ...FOOTER_POSITION_VALUES], inheritedWhenOmitted: true },
  "FooterSettings.linkColumns": {
    type: "FooterLinkColumn[]",
    maximumItems: FOOTER_LIMITS.linkColumns,
    renders: "Grouped navigation between the brand and aside in the enabled footer.",
  },
  "FooterSettings.asideHeadingContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.asideHeadingLength,
    maximumParagraphs: 1,
    renders: "The heading above the footer aside's body and call to action.",
  },
  "FooterSettings.asideBodyContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.asideBodyLength,
    maximumParagraphs: FOOTER_LIMITS.richTextParagraphs,
    renders: "The body copy in the enabled footer's aside.",
  },
  "FooterSettings.asideCta": {
    type: "FooterLink|null",
    default: null,
    renders: "The call-to-action link in the enabled footer's aside.",
  },
  "FooterSettings.bottomContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.bottomTextLength,
    maximumParagraphs: FOOTER_LIMITS.richTextParagraphs,
    renders: "The copy in the bottom row of the enabled footer.",
  },
  "FooterSettings.bottomLinks": {
    type: "FooterLink[]",
    maximumItems: FOOTER_LIMITS.bottomLinks,
    renders: "The utility navigation links in the enabled footer's bottom row.",
  },
  "FooterSettings.socialLinks": {
    type: "FooterSocialLink[]",
    maximumItems: FOOTER_LIMITS.socialLinks,
    renders: "The social icons in the enabled footer's bottom row.",
  },
  "FooterSettings.light": {
    type: "FooterSchemeSettings",
    renders: "The logo override, background artwork and top padding of the enabled footer in the light scheme.",
  },
  "FooterSettings.dark": {
    type: "FooterSchemeSettings",
    renders: "The logo override, background artwork and top padding of the enabled footer in the dark scheme.",
  },
  "FooterSettings.featureImage": {
    type: "FooterFeatureImageSettings|null",
    default: null,
    renders: "The full-width feature image in the enabled footer's media area.",
  },
  "FooterLinkColumn.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLinkColumn.span": { type: "integer", default: 1, minimum: 1, maximum: FOOTER_LIMITS.columnSpanMax },
  "FooterLinkColumn.alignment": { type: "FooterResponsiveAlignment|null", inheritedWhenOmitted: true },
  "FooterLinkColumn.groups": { type: "FooterLinkGroup[]", default: [], maximumItems: FOOTER_LIMITS.groupsPerColumn },
  "FooterLinkGroup.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLinkGroup.heading": {
    type: "plain-text",
    default: "",
    description: "An empty string shows only the links. The navigation is labeled Footer links.",
    maximumLength: FOOTER_LIMITS.groupHeadingLength,
  },
  "FooterLinkGroup.links": { type: "FooterLink[]", default: [], maximumItems: FOOTER_LIMITS.linksPerGroup },
  "FooterLinkGroup.layout": {
    type: "enum",
    values: ["stack", "inline"],
    default: "stack",
    description: "stack puts one link per row. inline wraps the links in a row. A stacked group writes no layout.",
    renders: "The links of this group in the enabled footer.",
    omittedWhenDefault: true,
  },
  "FooterLink.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLink.label": { type: "plain-text", required: true, maximumLength: FOOTER_LIMITS.linkLabelLength },
  "FooterLink.pageResourceId": { type: "tracked-page-resource-uuid", exclusiveWith: "externalUrl" },
  "FooterLink.externalUrl": {
    type: "contact-or-web-url",
    exclusiveWith: "pageResourceId",
    maximumLength: FOOTER_LIMITS.externalUrlLength,
  },
  "FooterSocialLink.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterSocialLink.platform": { type: "social-platform-key", required: true, values: SOCIAL_PLATFORM_KEYS },
  "FooterSocialLink.url": { type: "https-url", required: true, maximumLength: FOOTER_LIMITS.externalUrlLength },
  "FooterSocialLink.label": {
    type: "plain-text",
    requiredWhen: "platform is other",
    maximumLength: FOOTER_LIMITS.linkLabelLength,
  },
  "FooterRichText.paragraphs": { type: "FooterRichTextParagraph[]", default: [] },
  "FooterRichTextParagraph.runs": { type: "FooterRichTextRun[]", default: [] },
  "FooterRichTextRun.text": { type: "string", required: true },
  "FooterRichTextRun.bold": { type: "boolean", default: false },
  "FooterRichTextRun.italic": { type: "boolean", default: false },
  "FooterRichTextRun.underline": { type: "boolean", default: false },
  "FooterRichTextRun.link": { type: "FooterInlineLink|null", default: null },
  "FooterInlineLink.pageResourceId": { type: "tracked-page-resource-uuid", exclusiveWith: "externalUrl" },
  "FooterInlineLink.externalUrl": {
    type: "contact-or-web-url",
    exclusiveWith: "pageResourceId",
    maximumLength: FOOTER_LIMITS.externalUrlLength,
  },
  "FooterSchemeSettings.logoId": {
    type: "site-owned-png-or-webp-image-uuid",
    description:
      "An optional footer logo override for this scheme. Empty inherits that scheme's site logo; clearing an override leaves the site logo and media unchanged.",
    renders: FOOTER_LOGO_RENDERS,
  },
  "FooterSchemeSettings.logoUrl": {
    type: "url",
    readOnly: true,
    noDefault: true,
    renders: `${FOOTER_LOGO_RENDERS} The server fills this read-only URL from the ready logo override.`,
  },
  "FooterSchemeSettings.backgroundImageId": {
    type: "site-owned-image-uuid",
    renders: FOOTER_BACKGROUND_RENDERS,
  },
  "FooterSchemeSettings.backgroundImageUrl": {
    type: "url",
    readOnly: true,
    noDefault: true,
    renders: `${FOOTER_BACKGROUND_RENDERS} The server fills this read-only URL from the ready background image.`,
  },
  "FooterSchemeSettings.backgroundImageOpacity": {
    type: "number",
    minimum: 0,
    maximum: 1,
    renders: "The opacity of the footer background image in this color scheme.",
  },
  "FooterSchemeSettings.backgroundPresentation": {
    type: "enum",
    values: FOOTER_BACKGROUND_PRESENTATIONS,
    renders: "How the footer background image tiles, repeats horizontally, or covers the footer in this color scheme.",
  },
  "FooterSchemeSettings.backgroundFade": {
    type: "enum",
    values: FOOTER_FADE_MODES,
    renders: "The fade at the bottom of the footer background image in this color scheme.",
  },
  "FooterSchemeSettings.backgroundRepeatHeightPx": {
    type: "integer",
    minimum: FOOTER_LIMITS.backgroundRepeatHeightMinimum,
    maximum: FOOTER_LIMITS.backgroundRepeatHeightMaximum,
    step: FOOTER_LIMITS.backgroundRepeatHeightStep,
    renders: "The background image height when it repeats horizontally, in this color scheme.",
  },
  "FooterSchemeSettings.additionalTopPaddingRem": {
    type: "number",
    minimum: 0,
    maximum: FOOTER_LIMITS.additionalTopPaddingRemMaximum,
    renders: "Space at the top of the footer content in this color scheme.",
  },
  "FooterFeatureImageSettings.imageId": { type: "site-owned-image-uuid", requiredWith: "alt" },
  "FooterFeatureImageSettings.imageUrl": { type: "url", readOnly: true },
  "FooterFeatureImageSettings.alt": {
    type: "plain-text",
    requiredWith: "imageId",
    maximumLength: FOOTER_LIMITS.featureImageAltLength,
  },
  "FooterFeatureImageSettings.responsiveUrls": { type: "FooterFeatureResponsiveImageUrl[]", readOnly: true },
  "FooterFeatureResponsiveImageUrl.minWidth": { type: "integer", readOnly: true },
  "FooterFeatureResponsiveImageUrl.url": { type: "url", readOnly: true },
});

function describeFooterField(message, name) {
  const details = FOOTER_FIELD_DETAILS[`${message}.${name}`];
  if (message === "FooterSettings") {
    const presentation = APPEARANCE_FOOTER_FIELDS.find((field) => field.name === name);
    if (presentation) {
      const { type, values, default: defaultValue } = presentation;
      return { ...details, type, ...(values ? { values } : {}), default: defaultValue };
    }
    if (Object.hasOwn(details, "default")) return details;
    return { ...details, default: structuredClone(FOOTER_DEFAULTS[name]) };
  }
  if (message === "FooterSchemeSettings" && !details.noDefault) {
    return { ...details, default: FOOTER_SCHEME_DEFAULTS[name] };
  }
  return details;
}

function footerMessages() {
  return Object.entries(FOOTER_FIELD_INVENTORY).map(([name, fields]) => ({
    name,
    additionalProperties: false,
    fields: fields.map((field) => ({ name: field, ...describeFooterField(name, field) })),
  }));
}

/** The footer artwork a site copies, with the library entries it names. The tests run it through the real validators. */
export const FOOTER_STYLES_EXAMPLE = Object.freeze({
  file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
  note: "Styles, not footer content: save with theme push. The second layer fades into the footer band.",
  settings: Object.freeze({
    artworkLibrary: Object.freeze({
      hills: Object.freeze({ file: "artwork/hills.svg" }),
      mist: Object.freeze({ file: "artwork/mist.svg" }),
    }),
    footerArtwork: Object.freeze([
      Object.freeze({ art: "hills", height: Object.freeze({ wide: 6, compact: 3 }), fill: "--esp-color-border" }),
      Object.freeze({
        art: "mist",
        height: Object.freeze({ wide: 4, compact: 0 }),
        fill: Object.freeze({ from: "--esp-color-layer-1", to: "--esp-color-layer-2", direction: "to bottom" }),
        repeat: "none",
        align: "end",
      }),
    ]),
  }),
});

export function getFooterReference() {
  return {
    title: "Complete footer workspace and save contract",
    referenceKind: "footer",
    usage: CLI_BINARY_NAME + " footer push [--dry-run]",
    fixedValues: structuredClone(FOOTER_FIXED_VALUES),
    // The manifest owns which properties the footer has, so a new one shows up here without an edit.
    componentProperties: structuredClone(getSettableComponentProperties().filter(({ component }) => component === "esp-footer")),
    linkDefaults: structuredClone(FOOTER_LINK_DEFAULTS),
    footerStyleRule:
      "Both footer headings default to the normal text size. The link properties cover column, bottom and brand links, "
      + "links in the aside and bottom rich text, and the link and bold-link aside actions. Set resting decoration, "
      + "offset and thickness in the scheme or footer context. Offset is in em. Divide the target pixels by the "
      + "rendered link font size in pixels, for example 4 px at 16 px is 0.25em. Covered links underline on hover. Social icons keep "
      + "their own decoration and the button uses the footer action colors. Heading marks (the --esp-heading-N-mark-* "
      + "properties) do not reach footer headings; set --esp-footer-heading-background to fill behind them.",
    navigationRule:
      "Footer columns and bottom links are footer document data. They never come from nav.json, and a page in the header "
      + "navigation is not in the footer unless you add it as a link here.",
    groupLayoutRule:
      "A group's layout is stack (one link per row, the default and the omitted form) or inline (the links wrap in a row "
      + "under the heading when present). Set heading to an empty string for a group of links without a visible title. "
      + "Screen readers announce its navigation as Footer links. Combine layout with a column's span and alignment.",
    borderRule:
      "The footer's top border and the divider above the bottom content are esp-footer theme properties: "
      + "--esp-footer-border-width, -style and -color, and --esp-footer-bottom-border-width, -style and -color. Set them "
      + "per scheme or in the footer context, and save with theme push. They are listed under the component properties "
      + "below; no Taproot setting exists for either.",
    borderExample: {
      componentProperties: {
        "--esp-footer-border-width": "0.125rem",
        "--esp-footer-border-style": "solid",
        "--esp-footer-border-color": "--esp-color-link",
        "--esp-footer-bottom-border-width": "0.0625rem",
        "--esp-footer-bottom-border-style": "solid",
        "--esp-footer-bottom-border-color": "--esp-color-border",
      },
    },
    artworkRule:
      `footerArtwork in ${APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES]} raises up to ${FOOTER_ARTWORK_MAX_LAYERS} layers of artwork out of the top of the footer. `
      + "It is styles, not footer content: footer push never reads or writes it, and theme push saves it. Each layer is an "
      + "artwork use from artworkLibrary (help artwork) with height { wide 1-20 rem, compact 0-12 rem }, align "
      + "(start, center or end) and repeat (x or none). x tiles edge to edge from align before any flip or rotation of "
      + "the strip. An outer edge can crop a tile. "
      + "none draws one aligned tile. Compact applies at 50em and narrower, defaults to the lesser of wide and 12, "
      + "and 0 hides the layer there. Budget: at most four layers, 8 KiB of geometry per SVG entry, and a raster of "
      + "about 200 KiB at most 2400 px wide; prefer SVG line art. Art that sits inside the footer band stays the per-scheme "
      + "background image in footerSettings. For a seamless join, use an opaque mask that reaches the footer edge "
      + "without rotation or vertical flip. Use a solid base color and keep the footer's top edge clear of background images. "
      + "Set --esp-footer-border-width to 0rem in both themes' componentProperties and in any footer context that overrides it. "
      + "Fill the mask from --esp-color-layer-1 to --esp-color-layer-2, to bottom. The "
      + "last stop follows the footer band, including a background set in CSS through --esp-footer-background, "
      + "a hook outside theme componentProperties. "
      + "For a longer plateau, use a fill with direction and two to four ordered stops such as "
      + '[["--esp-color-layer-1",0],["--esp-color-layer-1",45],["--esp-color-layer-2",100]]. '
      + "Each stop is [token, percent] and the percent runs from 0 to 100. Artwork draws only while footerSettings.enabled "
      + "is true; validate warns (appearance.footer_artwork_inert) otherwise. [] clears it.",
    stylesExample: structuredClone(FOOTER_STYLES_EXAMPLE),
    workspaceFile: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES],
    workspacePath: "settings.footerSettings",
    messages: footerMessages(),
    totalGroupMaximum: FOOTER_LIMITS.linkGroups,
    totalRichTextRunsMaximum: FOOTER_LIMITS.richTextRuns,
    targetRule: "Each link has exactly one target: a tracked pageResourceId, or an externalUrl that is an absolute "
      + "credential-free http/https URL, or a mailto:/tel: contact URL such as tel:+15555550123. A contact URL is "
      + "published exactly as authored, so write the number the way it should be dialled.",
    socialLinkRule: "Each social link names a platform key (" + SOCIAL_PLATFORM_KEYS.join(", ") + ") and a url that "
      + SOCIAL_LINK_URL_REQUIREMENT + ". The label is the link's text and what screen readers announce; "
      + "leave it empty to use the platform's name, and give one to every other (Website) link. Domain names "
      + "with accented or non-English letters are not supported here; use a bottom link for that site. "
      + "The row renders between the bottom content and the bottom links.",
    imageRule:
      "Image ids come from pull or media upload. Each scheme's logoId is an optional site-owned PNG/WebP override; "
      + "an empty id inherits the site's logo for that scheme independently. logoUrl is response-only metadata. "
      + "Feature images require alt text; background art is decorative.",
    layoutRule: "Brand, link columns and aside share equal tracks; each span adds tracks, with no total limit. "
      + "The brand gets its own row at tablet width, and all regions stack on phones. brandSize changes only brand text; "
      + `logoScale independently scales the logo's normal ${FOOTER_LOGO_BOX.heightRem}rem height and ${FOOTER_LOGO_BOX.maxWidthRem}rem maximum width at every width. `
      + "The available width still constrains it.",
    alignmentRule: "Save sparse wide, wrapped (Brand row) and stacked profiles on alignment (whole-footer default), "
      + "brandAlignment, asideAlignment and each column's alignment. bottomAlignment has horizontal and textAlign only. "
      + "For each axis, search from the active layout toward wider layouts, trying the region then whole-footer choice "
      + "at each layout. Empty or omitted axes inherit; null or empty profiles disappear on pull. Explicit start stays "
      + "authored intent. Horizontal and vertical accept start, center and end; start/end are logical and reverse "
      + "physical sides in RTL. Text also accepts auto and justify. Auto follows current horizontal alignment and can "
      + "reset inherited justification. Justify affects prose with a normal last line; headings, brand, menus and CTA "
      + "labels follow horizontal placement. Invalid, whitespace-padded, non-string and wrong-axis values are refused.",
    logoSpaceRule: "logoBox fixed preserves scaled image height; start moves spare height below the artwork. "
      + "Natural fits the width-constrained artwork, including its loading reservation, without changing scale or "
      + "cropping transparent padding. Absent, null or empty logoBox is fixed. Header geometry is unchanged.",
    fitCheck:
      "validate reports footer.word_breaks at five widths: desktop, small desktop, tablet, phone and Small phone (320px); footer push "
      + "prints the same warnings before saving. At most 12 are shown, with the true count and any remainder. "
      + "Estimates use default fonts, spacing and the normal footer heading size. Authored fonts, spacing or heading size can change the result. "
      + "A button stays on one line, including its padding and borders. The report calls out button overflow and suggests shortening the label or choosing a link style. "
      + "Supported whitespace, hyphen and zero-width break opportunities are estimated; contextual shaping is bounded, "
      + "and Han, Kana or Thai fragments are skipped. When local upload dimensions are unavailable the CLI assumes a maximum "
      + "4:1 logo ratio, so it can over-report brand words beside a narrow logo. Known dimensions follow the footer's own forced artwork. Warnings never refuse a save. "
      + "The deployment check covers standard and profile sites; managed Docs sites use validate and the Footer tab.",
    readOnlyProjections: FOOTER_READ_ONLY_FIELDS,
    concurrency:
      `pull computes expectedDraftHash for the connected API. With ${FOOTER_DRAFT_VERSION} it covers asideCtaStyle, brandHoverGrow, `
      + "effective logoScale, logoBox, each group's layout, all sparse profiles and both logo ids. It excludes context, "
      + "logoVariant, retired colors, response URLs and effective inherited choices. When sign-in reports the previous API, "
      + "the CLI uses its v10 hash for ordinary edits. Without a reported release it uses the current hash. Inline groups "
      + "require the new API. After an API upgrade, pull again. "
      + "A conflict returns footer.concurrent_modification. Pull, reconcile, and retry.",
    colorMigration:
      "Before upgrading a site with custom footer colors, pull and record its five values per scheme. In each theme declare a context: the background is layer2, text is ink.color, headings are ink.heading, links are accent.text and hover is accent.hover. Add named color anchors for literal values and bind those roles to the anchors. For a semantic background such as --esp-color-layer-1, copy that token's source/lightness mapping into the context's semanticMappings.layer2. Set footerSettings.context to the shared name, remove backgroundColor/textColor/headingColor/linkColor/linkHoverColor from both footer schemes, then theme push. Retired keys fail appearance.retired_footer_color; images, fade and padding remain footer content.",
    themeInteraction:
      "theme push saves the footer context and logoVariant atomically with the themes and rewrites the file from the saved result. "
      + "A live theme push refuses while unpushed footer-content edits exist (theme.unpushed_footer_content); run " + CLI_BINARY_NAME
      + " footer push first, or pull to discard the edit. Footer push strips the context and logoVariant from its request and restores "
      + "the local choice after projecting the response, so presentation edits not yet sent by theme push are preserved.",
    workflow: [
      CLI_BINARY_NAME + " pull",
      "edit settings/site-publishing-preferences.json at settings.footerSettings",
      CLI_BINARY_NAME + " footer push --dry-run to compare with the current draft and check the baseline",
      CLI_BINARY_NAME + " footer push",
      CLI_BINARY_NAME + " pull to verify the semantic round trip",
    ],
    example: FOOTER_EXAMPLE,
  };
}

export async function assertPresentationExamples() {
  const themes = await validateAndLintThemePair(THEME_EXAMPLE.lightTheme, THEME_EXAMPLE.darkTheme);
  // The example is what an agent copies, so it has to look like a finished
  // theme: nothing for validate to warn about, fit lints included.
  if (themes.warningCount > 0) {
    throw new Error(`The theme example raises ${themes.warningCount} warning(s): ${themes.warnings.join(" | ")}`);
  }
  assertExampleContrast(THEME_EXAMPLE.lightTheme, "light");
  assertExampleContrast(THEME_EXAMPLE.darkTheme, "dark");
  validateFooterDocument(FOOTER_EXAMPLE);
  const parsed = parseFooterArtwork(FOOTER_STYLES_EXAMPLE.settings.footerArtwork);
  if (!parsed.ok) throw new Error(`The footer artwork example is invalid: ${parsed.message}`);
}

const FIELD_COUNT_BOUNDS = [
  ["warningMaximum", "warning above", ""],
  ["maximumItems", "maximum", " items"],
  ["maximumEntries", "maximum", " entries"],
  ["maximumLength", "maximum", " characters"],
  ["maximumCharacters", "maximum", " characters total"],
  ["maximumParagraphs", "maximum", " paragraphs"],
  ["maximumNameScalars", "maximum", " name characters"],
];

function appendFieldBounds(details, field) {
  if (field.minimum !== undefined) details.push(`minimum ${field.minimum}`);
  if (field.exclusiveMinimum !== undefined) details.push(`greater than ${field.exclusiveMinimum}`);
  if (field.maximum !== undefined) details.push(`maximum ${field.maximum}`);
  if (field.targetMaximums !== undefined) {
    details.push(`maximum Lc per token ${Object.entries(field.targetMaximums).map(([token, lc]) => `${token} ${lc}`).join(", ")}`);
  }
  for (const [name, label, unit] of FIELD_COUNT_BOUNDS) {
    if (field[name] !== undefined) details.push(`${label} ${field[name]}${unit}`);
  }
}

function fieldConstraint(field) {
  const details = [];
  if (field.readOnly) details.push("read-only");
  if (field.required) details.push("required");
  if (field.requiredWhen) details.push(`required when ${field.requiredWhen}`);
  if (field.requiredWith) details.push(`required with ${field.requiredWith}`);
  if (field.exclusiveWith) details.push(`exclusive with ${field.exclusiveWith}`);
  const defaultDetail = formatReferenceDefault(field);
  if (defaultDetail) details.push(defaultDetail);
  if (field.inheritedWhenOmitted) details.push("inherits when omitted");
  if (field.additionalProperties === true) details.push("open named map");
  if (field.additionalProperties === false) details.push("unlisted keys rejected");
  if (field.values) details.push(`values ${field.values.join(", ")}`);
  if (field.allowedTokens) details.push(`tokens ${field.allowedTokens.join(", ")}`);
  if (field.customForms) {
    details.push(
      "custom colors " + field.customForms.map((form) =>
        form.lightness
          ? `${form.syntax} with lightness ${form.lightness.minimum}..${form.lightness.maximum}, `
            + `chroma ${form.chroma.minimum}..${form.chroma.maximum}, hue ${form.hue.minimum}..${form.hue.maximum}`
          : form.syntax
      ).join(" or "),
    );
  }
  if (field.keys) details.push(`keys ${field.keys.join(", ")}`);
  appendFieldBounds(details, field);
  if (field.namePattern) details.push(`names are ${field.namePattern}`);
  if (field.sourceValues) details.push(`sources ${field.sourceValues.join(", ")}`);
  if (field.lightnessValues) details.push(`lightness ${field.lightnessValues.join(", ")}`);
  if (field.step !== undefined) details.push(`step ${field.step}`);
  if (field.stepMinimum !== undefined) {
    details.push(`steps ${field.stepMinimum}..${field.stepMaximum}; default ${field.stepDefault}`);
  }
  if (field.exact !== undefined) details.push(`exactly ${JSON.stringify(field.exact)}`);
  return (field.type ?? "object") + (details.length > 0 ? `; ${details.join("; ")}` : "");
}

function formatComponentProperties(entries, { tables = false } = {}) {
  const guidance = [
    "Set componentProperties at a scheme root or within one of its contexts. Context values override root values for that context.",
    'For colors, use a semantic token name such as "--esp-color-border" or a mapping such as {"source":"analogous-left","lightness":"border"}.',
    // TR01464: a brand hex is the natural first try, and the theme refuses it.
    'A color takes no hex literal. Declare the brand color under anchors and a lightness under tones, then map it with {"source":"anchor:<name>","lightness":"tone:<name>"}.',
    'For lengths, use the listed unit and inclusive range, or the string "0". Set the same lengths and keywords in both schemes to keep layout and decoration consistent.',
    "Theme push compares each context value with the other scheme. An omitted value uses the scheme root and then the listed default. Some footer link roles have their own native CSS fallback.",
    "CSS defaults describe what Espalier renders when a property is omitted. Use the listed authored forms when setting it.",
    ...(tables
      ? ["Taproot paints the --esp-table-* properties and supplies their fallbacks, which reproduce the default table look."]
      : []),
  ];
  const rows = entries.map((entry) => {
    const constraints = [`Authored syntax ${entry.syntax}.`];
    if (entry.unit !== undefined) constraints.push(`Range ${entry.min}${entry.unit} to ${entry.max}${entry.unit}.`);
    if (entry.allowedValues !== undefined) constraints.push(`Allowed values ${entry.allowedValues.join(", ")}.`);
    if (entry.pairsWith !== undefined) constraints.push(`Pairs with ${entry.pairsWith} at APCA Lc ${entry.targetLc}.`);
    const cssDefault = entry.default === undefined ? [] : [`CSS default ${entry.default}.`];
    // A search row names its group as `help theme <group>` accepts it, so a shared hook reads `shared-hooks`.
    return `  ${entry.name} (${entry.group ?? entry.component ?? "shared hook"})\n    ${entry.description}\n`
      + `    ${[...cssDefault, ...constraints].join(" ")}`;
  });
  return ["Component properties", ...guidance, "", ...rows].join("\n");
}

export function formatPresentationReference(reference) {
  if (reference.referenceKind === "theme-search") {
    const lines = [
      reference.title,
      `Usage: ${reference.usage}`,
      `Searched ${reference.searched}; ${reference.matchCount} ${reference.matchCount === 1 ? "property matches" : "properties match"}.`,
      `Each property's group is in parentheses. Run '${CLI_BINARY_NAME} help theme <group>' for the whole group: ${reference.groups.join(", ")}.`,
      ...(reference.truncated ? [reference.narrowWith] : []),
    ];
    return lines.join("\n") + "\n\n" + formatComponentProperties(reference.componentProperties, {
      tables: reference.componentProperties.some(({ name }) => name.startsWith("--esp-table-")),
    }) + "\n";
  }
  if (reference.referenceKind === "theme-component") {
    return reference.title + "\nUsage: " + reference.usage + "\n\n" + formatComponentProperties(reference.componentProperties, {
      tables: reference.componentProperties.some(({ name }) => name.startsWith("--esp-table-")),
    }) + "\n";
  }
  if (reference.referenceKind === "theme") {
    const groups = reference.groups.map((group) =>
      "\n" + group.name + ": " + group.summary + "\n"
      + group.fields.map((field) => "  " + field.name.padEnd(30) + field.description + " " + fieldConstraint(field))
        .join("\n")
    ).join("\n");
    return reference.title + "\nWorkspace: " + reference.workspaceFile + " ("
      + reference.themePaths.join(", ") + ")\nComplete pulled baseline required: yes\nNested merge groups: "
      + reference.nestedMergeGroups.join(", ") + "\n\nDesign workflow:\n"
      + reference.workflow.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\n\nRole slots:\n"
      + Object.entries(reference.roleResolution.slots).map(([role, slots]) =>
        "  " + role.padEnd(10) + (slots.length === 0 ? "color only" : "color, " + slots.join(", "))
      ).join("\n")
      + "\n\nHow a binding resolves:\n"
      + reference.roleResolution.bindingForms.map((line) => "  - " + line).join("\n")
      + "\n\nPrecedence:\n"
      + reference.roleResolution.precedence.map((line, index) => "  " + (index + 1) + ". " + line).join("\n")
      + "\n\nTheme groups:\n" + groups + "\n\n" + formatComponentProperties(reference.componentProperties, { tables: true })
      + "\n\nElevation\n" + reference.elevationRule.map((line) => "  " + line).join("\n")
      + "\n\nHeading and quote colors\n" + reference.headingAndQuoteColors.map((line) => "  " + line).join("\n")
      + "\n\nContext chroma and contrast targets\n" + reference.contextChromaAndContrast.map((line) => "  " + line).join("\n")
      + "\n\nNewer settable properties\n" + reference.newerProperties.map((line) => "  " + line).join("\n")
      + "\n\nValid complete pair (both schemes resolved and contrast-checked):\n"
      + JSON.stringify(reference.example, null, 2) + "\n";
  }
  if (reference.referenceKind === "appearance") {
    return reference.title + "\nUsage: " + reference.usage + "\n\nWritable fields:\n"
      + reference.fields.map((field) => withSharedValues(reference, field)).map((field) =>
        "  " + field.file + " :: " + field.path + " — " + fieldConstraint(field)
        + "\n      app: " + field.appLabel + ". " + field.description
        + (field.renders === undefined ? "" : "\n      renders: " + field.renders)
        + (field.defaultRendering === undefined ? "" : "\n      " + formatDefaultRendering(field))
        + formatSettingSizes(field)
      ).join("\n")
      + "\n\nRead-only server projections:\n"
      + reference.readOnlyProjections.map((field) =>
        "  " + field.file + " :: " + field.path + " — " + formatReferenceDefault(field)
        + "\n      renders: " + field.renders
      ).join("\n")
      + "\n\nDesign loop: " + reference.designLoop
      + "\n\nPage background image versus canvas image:\n  - " + reference.pageBackgroundVersusCanvas.pageBackground
      + "\n  - " + reference.pageBackgroundVersusCanvas.canvas
      + "\n  - " + reference.pageBackgroundVersusCanvas.shared
      + "\n\nBuild a tag listing\n" + reference.tagListingWorkflow.map(step => "  - " + step).join("\n")
      + "\n\nField map: " + reference.fieldMap
      + "\n\nImages: " + reference.imageReferences + "\nLogos: " + reference.logoContract
      + "\nLogo contrast: " + reference.logoContrastContract
      + "\nHeader and footer contrast\n  " + reference.chromeContrastContract
      + "\nFavicon: " + reference.faviconContract
      + "\nHeader width: " + reference.headerWidthContract
      + "\nBlock spacing: " + reference.blockSpacingContract
      + "\nBreadcrumbs: " + reference.breadcrumbContract
      + "\nMobile menu and menu font: " + reference.menuContract
      + "\nSurface contexts: " + reference.surfaceContexts
      + "\nRetired footer colors: help footer gives the migration to a footer context (appearance.retired_footer_color)."
      + "\nFooter: " + reference.footerBoundary
      + "\nFooter content guard: " + reference.footerContentGuard + "\n\nAtomic change set (one transaction):\n"
      + reference.changeSet.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\nRevision: " + reference.revision
      + "\nDry run: " + reference.dryRun
      + "\nRetry: " + reference.retry
      + "\nRecovery: " + reference.recovery + formatFixedValues(reference.fixedValues);
  }
  if (reference.referenceKind === "settings") return formatSettingsReference(reference);
  if (reference.referenceKind === "footer") {
    const messages = reference.messages.map((message) =>
      message.name + " (unlisted fields rejected)\n"
      + message.fields.map((field) =>
        "  " + field.name.padEnd(30) + fieldConstraint(field)
        + (field.description ? "; " + field.description : "")
        + (field.renders ? "\n    renders: " + field.renders : "")
      ).join("\n")
    ).join("\n\n");
    return reference.title + "\nUsage: " + reference.usage + "\nWorkspace: "
      + reference.workspaceFile + " :: " + reference.workspacePath + "\n\nClosed schema:\n"
      + messages + "\n\nTargets: " + reference.targetRule + "\nSocial links: " + reference.socialLinkRule
      + "\nImages: " + reference.imageRule
      + "\nNavigation: " + reference.navigationRule + "\nGroup layout: " + reference.groupLayoutRule
      + "\nLayout: " + reference.layoutRule + "\nAlignment: " + reference.alignmentRule
      + "\nLogo space: " + reference.logoSpaceRule + "\nFit check: " + reference.fitCheck
      + "\n\nFooter styling: " + reference.footerStyleRule + "\nFooter border: " + reference.borderRule
      + "\nFooter artwork: " + reference.artworkRule + "\n"
      + formatComponentProperties(reference.componentProperties)
      + "\nDefault link appearance by role:\n"
      + Object.entries(reference.linkDefaults).map(([role, values]) => `  ${role}: ${JSON.stringify(values)}`).join("\n")
      + "\nConcurrency: " + reference.concurrency
      + "\nTheme interaction: " + reference.themeInteraction
      + "\nRetired footer color recipe: " + reference.colorMigration + "\nRead-only projections: "
      + reference.readOnlyProjections.join(", ") + "\n\nWorkflow:\n"
      + reference.workflow.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\n\nValid marketing-site example:\n"
      + JSON.stringify(reference.example, null, 2)
      + "\n\nFooter border and divider example (scheme or footer context):\n"
      + JSON.stringify(reference.borderExample, null, 2)
      + "\n\nFooter artwork example (" + reference.stylesExample.file + "; " + reference.stylesExample.note + "):\n"
      + JSON.stringify(reference.stylesExample.settings, null, 2) + formatFixedValues(reference.fixedValues);
  }
  throw new TypeError("Unknown presentation reference kind '" + reference.referenceKind + "'.");
}
