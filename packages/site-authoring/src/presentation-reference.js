import { readFileSync } from "node:fs";

import { FOOTER_DRAFT_VERSION } from "./footer-content.js";
import { FOOTER_CTA_STYLES } from "./footer-cta-styles.js";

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
import { CLI_BINARY_NAME } from "./constants.js";
import { getSettableComponentProperties } from "./espalier-shared.js";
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
  PAGE_BACKGROUND_IMAGE_RENDERING,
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
  boxBackgroundImage: "string",
  boxBackgroundImageOpacity: "number",
  vellumOpacity: "number",
  vellumBackgroundImage: "string",
  vellumBackgroundImageOpacity: "number",
  typeRatioMin: "number",
});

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
        semanticMappings: { actionBackground: { source: "anchor:paper", lightness: "tone:paper-band" } },
        lightness: scheme === "light"
          ? { surface: 0.16, raised1: 0.2, raised2: 0.25, raised3: 0.3, raised4: 0.36, text: 0.96, ink: 0.99 }
          : { surface: 0.12, raised1: 0.16, raised2: 0.21, raised3: 0.27, raised4: 0.34, text: 0.96, ink: 0.99 },
      },
    },
    intents: { info: "#1467a8", danger: "#9c2433" },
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
      themeField("contexts", "Open map of named zones with role, lightness, tone, mapping, and component property overrides. "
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
      themeField("chroma", "Closed semantic-token map of { min, max }; min ≥ 0, max ≤ 0.4, min ≤ max.", {
        keys: SEMANTIC_COLOR_NAMES,
        minimum: 0,
        maximum: 0.4,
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
              + "publish. Unset, it defaults to 400 for body and monospace and 700 for headings, brand and menu.",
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
          + "at the image's natural pixel size from the top-left. See canvas image in help appearance for the "
          + "separate side margins. The complete Taproot workspace includes an empty value.",
      ),
      themeField(
        "pageBackgroundImageOpacity",
        "How strongly the page background image shows, from 0 (invisible) to 1 (fully opaque).",
        { minimum: 0, maximum: 1 },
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
      "Run taproot-site pull and edit the complete light/dark pair it writes; never build a sparse theme from memory. pull resolves the stored theme over the same defaults every consumer renders, so a fresh workspace validates and every group carries its effective value.",
      "Define brand anchors first, then assign canvas, ink, accent, action, and structure roles in both schemes. Give the canvas anchor as much chroma as the design's saturation calls for: it sets the chroma of the background, every layer and every border, so a near-white paper anchor produces a grey page that no other setting can rescue.",
      "Check the filled action before anything else looks finished. Its ramp stop is chosen by the engine near a mid-band target rather than named by the theme, so seating the ramp — the remedy for every other anchored token — cannot move it, and declaring an action role does not either. The only lever is pinning semanticMappings.actionBackground.",
      "A brand colour between roughly L 0.55 and L 0.83 cannot be a button surface at its own lightness: across that band no ink, not even pure black, reaches the Lc 75 APCA asks of a button label. Espalier then walks the label to the far end of the ramp and the button renders inverted — a dark surface carrying a pale label where the swatch wanted the opposite. Pin the stop just past the band instead. A gold at L 0.81 pinned to a tone at L 0.85 carries a dark label at Lc 76; the same gold left to the engine compiles to a brown one.",
      "Name a tone as a lowercase slug — gold-band, not goldBand. theme push refuses any other name, and refuses a mapping that names a tone its theme or context never declares.",
      "Run taproot-site theme resolve (offline; add --scheme, --context, or --json) after every edit to see what the theme compiles to: for the root page and each context in both schemes, every semantic color as oklch and hex, whether it is compiled from the roles or pinned (origin compiled, pinned, inherited_pin), and the WCAG ratios for semantic and site-chrome pairs against AA (4.5:1 text, 3:1 large text and UI). Paired component properties show Espalier's APCA measurements and adjustment. A pair under AA is listed in flags as theme.contrast_text_below_aa with the field to edit; it never fails the run, so decide whether it is a deliberate choice. theme resolve --site shows the site's stored theme for comparison.",
      "theme push runs Espalier's fit report over the root and every context in both schemes and lists each finding as a warning reading 'fit lint <id>'; theme push --dry-run does the same and writes nothing, and validate does it for an offline fixture. Read the lints before calling a theme done: action-anchor-inversion names a filled action that rendered the opposite way round from the swatches it declares, apca-target-unmet names a pair enforcement could not rescue, and action-canvas-separation and link-hover-ordering cover an action lost in its canvas and a hover weaker than its link. A lint is a warning, not a refusal, so a push still goes through with one — the lints are what tell an agent the design did not survive the compile. Contrast and status-color warnings end with 'Nearest passing value: …' when the CLI finds one: it applied that value to a copy of the theme and checked that the warning clears without raising another, so start there and check again. validate and theme push refuse a font weight a catalog family has no face for (theme.font_weight_unavailable), because the publish would fail, and name the nearest weight it has.",
      "Add named contexts for whole zones, including inverted zones, and rebind lightness when the zone changes brightness. A context that declares its own action needs its own actionBackground pin: without one it compiles at the engine's mid-band stop, and where the root is pinned it carries the root's pin instead, whatever action colour the context declares.",
      "Tune typography, type/space ratios, radii, and viewport interpolation as one layout system.",
      "Typography is per scheme on purpose: light and dark set their own moods, so a heading, body, or brand face that differs between them is a design choice, and theme push never warns about it.",
      "Retune danger/success/warning/info through intents without changing their meanings; design data palettes separately. "
      + "Espalier compares the four statuses and the action color as action fills: each is re-rendered at the action color's lightness stop and "
      + "the actionBackground chroma band, and two that land closer than 0.045 apart in OKLab (ΔE-OK) raise a 'Status colors' warning. "
      + "Intents are set once per scheme and every context inherits them; a context cannot set its own, so a warning that starts with "
      + "'contexts.<name>:' and involves action is fixed by that context's action color (the advice names the field), or left alone; one "
      + "between two statuses is retuned through root intents and applies to every zone. A context that "
      + "renders no status UI, such as a decorative band, can keep its warning: it is advisory, and each status warning lists the "
      + "components that paint that color in statusWarningPaints (statusWarningPaintsOmitted counts warnings left out). A proposal keeps a status within 16 degrees of its hue; when none "
      + "clears the warning it says so and names the action lightness stop, the chroma band and the other family as the levers.",
      "A status warning for a named context also says what in the workspace uses that context. usedBy counts the header, "
      + "the footer, the listing cards (the boolean listingCards, set when the site's listingCardContext names it), and the sections and calls to action that name it (usedBy: null means nothing was found). The first record of "
      + "each warning adds usedIn: { items: [{ file, kind, position }], total, truncated }, where kind is section or cta and position is "
      + "the 1-based ordinal among all of the page's sections (or calls to action), with or without a context, in document order. "
      + "items holds at most 20 rows, in page-walk order, and total is the full count. A page counts only when it reads, converts and passes "
      + "the same content checks validate runs, against the theme being evaluated; any other page is listed in contextUsageSkipped: "
      + "{ items: [{ file, code }], total, truncated }, also at most 20, and the text output adds a 'Not counted' line. When the pages "
      + "folder cannot be listed, no usage is claimed and the text says why. theme push and theme resolve add these fields last, "
      + "from the bytes the result has left, so a full result can omit usedIn or contextUsageSkipped (the text still reports the total). "
      + "validate prints the skipped sources in its progress text and returns its error envelope without contextUsageSkipped.",
      "Use semanticMappings only for meanings roles and contexts cannot express; scattered pins shadow the coherent model. pull keeps only authored pins there and lists them in explicitMappingTokens; a mapping the marker does not name is never applied, so a hand-added pin at the root needs its token added to the marker or theme push reports it as inert. A pin inside a context needs no marker.",
      "Run theme push --dry-run and clear its warnings, fit lints included (a status-color warning in a context that renders no status UI may stay); then run theme push and verify text, actions, focus states, and both schemes in authoring previews.",
    ],
    example: THEME_EXAMPLE,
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
  "Set tags: [Soups] on your recipes (see help recipe), then run pages push.",
  'Create pages/soups.md with an introduction and a component:latest-posts fence containing {"tags":["Soups"],"count":"all"}.',
  "Run pages push and pull, then find the /soups page's resourceId in .taproot-site-manifest.json.",
  'In settings/site-publishing-preferences.json set settings.tagDestinations to {"Soups":"<resourceId>"} '
    + 'and pageTagBadges to "page-and-cards". Teammates need Design permission (site.theme.manage) for these settings.',
  "Run validate, preview with theme push --dry-run, then run theme push. Approve the pages and deploy to staging.",
  "The Soups badge on each published recipe and card opens /soups. Taproot does not generate tag pages.",
]);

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
    ],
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
      "lightLogoId and darkLogoId are the expanded scheme logos; optional lightCompactLogoId and darkCompactLogoId "
      + "supply compact logos for Fixed headers above 1.0 when a regular logo resolves. A ready compact logo appears when shrinking starts; pending or failed artwork keeps the regular logo. Inactive choices are retained. "
      + "Each takes one image id: upload the highest-resolution file you have and assign it. An @2x or @3x suffix is only "
      + "part of a filename, nothing pairs it with another file, and the platform generates the sizes. "
      + "Prefer transparent PNG or WebP artwork with genuine alpha so the header background shows through, including "
      + "inside letter counters. Avoid baked-in background rectangles unless the brand intentionally uses a badge. "
      + "Keep padding tight and verify the delivered image preserves transparency. Logo style and coloration are "
      + "project-specific: choose monochrome, an accent, or multiple colors to suit the brand, not a universal recipe. "
      + "Keep the lettering readable and test the visible artwork against each header scheme.",
    faviconContract:
      "Include a favicon when designing a site: upload a square, simplified brand mark and set brand.faviconId "
      + "in settings/brand.json, then run theme push; faviconUrl is a read-only projection. Do not shrink a full wordmark into a favicon. "
      + "Inspect at 16 and 32 pixels in light and dark browser tabs; a deliberate contrasting badge can help a favicon "
      + "remain recognizable independently of the header theme. Verify the published icon loads, not just the setting.",
    logoContrastContract:
      "logoVariant is empty (Match the color scheme), light (Light-background logo), or dark (Dark-background logo); auto is refused. Header and footer choose independently. Deleting the key clears a forced choice on theme push. Footer artwork is chosen after its per-scheme overrides and keeps its own scale. validate reports brand.logo_on_surface when a changeable artwork slot appears on the opposite layer2 brightness; it is a heuristic, not a pixel test, and ignores footer background art. Offline workspaces do not know profile fallback metadata; unknown fallback slots are unchecked. "
      + "Evaluate lightLogoId against the rendered light-scheme header and darkLogoId against the rendered dark-scheme "
      + "header at desktop and compact/mobile widths. Transparent pixels provide no contrast: inspect the visible mark, "
      + "not its canvas bounds. When one asset does not remain distinct in both schemes, supply scheme-specific logo "
      + "assets rather than relying on a shadow, outline, or header color that has not been previewed.",
    chromeContrastContract:
      "Theme resolve, validate and theme push check registered header and footer text, icons and focus indicators against the "
      + "base colors they use in both schemes. Text needs 4.5:1. Icons and focus indicators need 3:1. Inspect "
      + "background artwork and states outside the audited interactions on staging. "
      + `Offline reports leave ${CHROME_OFFLINE_PAGE_LIMITATION} unchecked. `
      + "Approved pages count as links, as staging renders them. A draft page, a page the inventory lacks, or a page "
      + "with no usable path is left out and listed in skippedNavigationLinks with the reason draft_page, missing_page "
      + "or unknown_path. Each item also names its location (header or footer), resourceId and path (null when no known page has that id), so the two copies of one page are told apart. theme resolve --site reads the site's page inventory instead of assuming every page is linked. "
      + "A staged edit to a live page or a truncated inventory can leave its production path unknown. "
      + "Settings-only Docs validation lacks the navigation and page inventory for navigation and footer page links. "
      + CHROME_NAVIGATION_UNAVAILABLE_MESSAGE + " When report-name display eligibility is unknown, only validate "
      + `lists ${CHROME_REPORT_NAME_RULE} in siteChecks.skipped.`,
    headerWidthContract: "headerWidth 'contained' keeps the brand and the header buttons at the page content edges; "
      + "'wide' moves them to the viewport edges. Pages with root-band components (image-banner) span the viewport, "
      + "so full-bleed designs usually pair headerWidth 'wide' with headerLayout 'centered-menu', which keeps the "
      + "brand left, the buttons right, and the navigation centered. validate prints a hint, never a failure, when a "
      + "root-band page ships with a contained header.",
    blockSpacingContract:
      "Blocks on a page space themselves: text, tables and components all sit one gap apart, and the gap follows the "
      + "site's text size. blockSpacing scales it for the whole site in both color schemes: 'standard' keeps the gap "
      + "equal to the text spacing, 'compact' is three quarters of it and 'roomy' is one and a half times it. "
      + "A heading's top margin scales the same way. The last text block in a padded section gets the gap as extra "
      + "room before the section ends, and an image banner stays flush with its neighbors. A spacer block adds its "
      + "own height to the gap, so review spacers placed by hand. A site shows the change after its next whole-site "
      + "render. Heading spacing fields take canonical strings from 0 to 6 rem in 0.25 steps, with no units, "
      + 'leading zeroes or trailing decimal zeroes. For example, "2.5" sets two and a half rem, "0" sets an '
      + "exact zero gap, and an empty string follows Block spacing. Each value sets the distance between an "
      + "authored heading and an eligible immediate sibling. Together, the heading’s before value takes precedence "
      + "over the previous heading’s after value, including zero. Page preview styles its authored levels. Published "
      + "pages and staged server preview use the normalized published outline. Content edges and boundaries beside "
      + "banners, spacers, layout-empty blocks or unclassified elements follow Block spacing. A flow with a float "
      + "or an inheriting image whose effective placement is unknown also keeps the preset. An authored body with "
      + "adopted content or an integration placement keeps the preset throughout its sections and columns. "
      + "Headings outside authored flows, such as generated introductions and managed static output, keep their original geometry. "
      + "For article, album, recipe and place review titles, headingH1SpaceAfter also customizes the gap to the first metadata row. "
      + "By default, the gaps from the title to metadata and from the byline to tags follow Block spacing. "
      + "The header has its own gap before the body.",
    breadcrumbContract:
      "On Standard sites, published breadcrumb trails show folder ancestors only. breadcrumbSeparator chooses the mark between crumbs, "
      + "so it needs at least two folder ancestors to be visible. breadcrumbTrailEnd chooses the mark after the last "
      + "ancestor, with 'same' using the separator and 'none' hiding the end. The marks are site-wide. Set "
      + "--esp-breadcrumb-separator-color and --esp-breadcrumb-separator-size in each scheme's theme component properties. "
      + "Set --esp-breadcrumb-separator-stroke-width to a number string from 0.5 to 6 (default 2) for built-in chevron, line-arrow and slash. "
      + 'For custom artwork, set breadcrumbSeparatorArtwork or breadcrumbTrailEndArtwork under settings in taproot-styles.json '
      + 'to { "file": "sprig.svg", "color": "theme" }. The file path is relative to the workspace. Theme color follows each scheme. '
      + 'Use "original" to keep solid artwork colors. Pull returns the normalized geometry, which can be kept or replaced with a new file. '
      + 'Set an artwork field to "" to restore its preset. Custom between-crumb marks mirror in right-to-left trails. '
      + "A separate end mark keeps its orientation. The 'same' end reuses the between-crumb mark. "
      + "Use an ASCII SVG up to 8 KiB with one positive viewBox and 1 to 16 direct paths, up to 1024 characters each. "
      + "Use solid #RGB, #RRGGBB, currentColor or none paints and optional numeric stroke width from 0 to 64. "
      + "Separate viewBox numbers and arc flags with spaces. Coordinates must fit ±32768. "
      + "Groups, transforms, styles, links, XML declarations, DOCTYPE and scripts are refused. "
      + "An invalid file reports theme.breadcrumb_artwork_invalid and names the file.",
    menuContract:
      "navDrawerStyle 'full-screen' (the published default) opens the mobile menu over the whole viewport with the "
      + "brand centered above large centered items and navDrawerTransition choosing how it appears (fade, slide-down, "
      + "slide-up, slide-left, or slide-right); 'panel' keeps the side panel, which exists for application-style "
      + "menus with many groups. The navigation face itself is not an appearance scalar: fontMenu and fontWeightMenu "
      + "are per-scheme theme fields set in settings.lightTheme/darkTheme the same way fontBrand is, and an empty "
      + "fontMenu falls back to the body font, never to headings.",
    changeSet: [
      "the footer context and logo variant, saved alongside the theme and header presentation",
      "default scheme, assets, favicon, breadcrumbs, heading spacing, article and header settings. Omit article fields to preserve them. Use an empty string to reset.",
      "recipeJumpControl, recipeTagsIcon, recipeTagsContent, tag bar colors, pageTagBadges, the listing card default and optional destination maps in settings/site-publishing-preferences.json",
      "the complete light theme and the complete dark theme",
    ],
    atomic: true,
    revision:
      "pull reads the four settings documents and the site's presentation revision — a server hash over exactly "
      + "the fields theme push writes — from one snapshot, so the recorded baseline is the revision of the "
      + "documents the workspace holds; theme push sends it back as the baseline. The whole change set commits in "
      + "one transaction or none of it does; a change to any of those fields since the pull refuses the push "
      + "(theme.concurrent_modification) and nothing is written. The revision includes recipeJumpControl, recipeTagsIcon and pageTagBadges "
      + "when they differ from their defaults, and so do the listing card interaction, border width and context. The same holds for breadcrumbSeparator and breadcrumbTrailEnd. "
      + "The revision includes each nonempty heading spacing override, including zero, the tag bar overrides and both destination maps. "
      + "Footer prose, links and imagery and the other publishing scalars are "
      + "outside the revision, so concurrent edits to those values are preserved. Footer content saves retain the "
      + "stored context and cannot adopt an unrelated newer presentation baseline.",
    dryRun: CLI_BINARY_NAME + " theme push --dry-run reads the site, lists the JSON paths at which each settings file "
      + "differs from it, and says whether the recorded baseline is still current or a pending save of the same "
      + "change set would be replayed; it writes nothing.",
    retry: "The save is recorded as pending in the manifest before it is sent. A save whose response was lost is "
      + "replayed by running theme push again with the same settings files: it goes under the baseline it was "
      + "first sent with, even after the site's revision moved, and the site answers applied=false when it already "
      + "holds the change set, so nothing is applied twice and no partial write is ever reported. Editing the "
      + "files before retrying makes the pending record moot and a moved revision refuses toward pull.",
    recovery: "On theme.concurrent_modification keep copies of the edited settings files, run " + CLI_BINARY_NAME
      + " pull to refresh the baseline, re-apply the edits, and push again. A Taproot without the atomic save "
      + "refuses with theme.server_unsupported; theme push never falls back to sequential writes.",
    footerBoundary:
      "theme push owns header and footer contexts and logo variants. Use footer push for prose, links, layout, logos, images, fade and padding.",
    surfaceContexts:
      "Set site-header.context, footerSettings.context and site-publishing-preferences.listingCardContext to a name declared by both themes, or empty to follow the page. Deleting the header or footer key clears it on theme push; omitting listingCardContext keeps the current choice. Invalid names fail settings.context_unknown; dropping a context a surface still uses fails theme.context_in_use. Repoint the surface and drop the old context in one atomic push.",
    footerColorMigration:
      "Before upgrading a site with custom footer colors, pull and record its five values per scheme. In each theme declare a context: the background is layer2, text is ink.color, headings are ink.heading, links are accent.text and hover is accent.hover. Add named color anchors for literal values and bind those roles to the anchors. For a semantic background such as --esp-color-layer-1, copy that token's source/lightness mapping into the context's semanticMappings.layer2. Set footerSettings.context to the shared name, remove backgroundColor/textColor/headingColor/linkColor/linkHoverColor from both footer schemes, then theme push. Retired keys fail appearance.retired_footer_color; images, fade and padding remain footer content.",
    footerContentGuard: "theme push --dry-run includes unpushed local footer content in its checks and reports the "
      + "footerContent differences separately. A live theme push refuses while settings.footerSettings carries unpushed content edits: "
      + "theme.unpushed_footer_content names " + CLI_BINARY_NAME + " footer push to save them "
      + "(" + CLI_BINARY_NAME + " pull discards them). A workspace pulled before this baseline "
      + "fails theme.pull_required; footer push records it non-destructively, while pull "
      + "discards local edits and re-records it.",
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
    requiredWhen: "links is nonempty",
    maximumLength: FOOTER_LIMITS.groupHeadingLength,
  },
  "FooterLinkGroup.links": { type: "FooterLink[]", default: [], maximumItems: FOOTER_LIMITS.linksPerGroup },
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
      `pull records the ${FOOTER_DRAFT_VERSION} expectedDraftHash, including asideCtaStyle, brandHoverGrow, effective logoScale, logoBox, all sparse profiles `
      + "and both logo ids, but no context, logoVariant, retired colors, response URLs or effective inherited choices. Earlier draft hash versions are refused. Upgrade and pull again. A conflict returns "
      + "footer.concurrent_modification; pull, reconcile, and retry.",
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
  if (field.minimum !== undefined) details.push(`minimum ${field.minimum}`);
  if (field.exclusiveMinimum !== undefined) details.push(`greater than ${field.exclusiveMinimum}`);
  if (field.maximum !== undefined) details.push(`maximum ${field.maximum}`);
  if (field.warningMaximum !== undefined) details.push(`warning above ${field.warningMaximum}`);
  if (field.maximumItems !== undefined) details.push(`maximum ${field.maximumItems} items`);
  if (field.maximumEntries !== undefined) details.push(`maximum ${field.maximumEntries} entries`);
  if (field.maximumLength !== undefined) details.push(`maximum ${field.maximumLength} characters`);
  if (field.maximumCharacters !== undefined) details.push(`maximum ${field.maximumCharacters} characters total`);
  if (field.maximumParagraphs !== undefined) details.push(`maximum ${field.maximumParagraphs} paragraphs`);
  if (field.maximumNameScalars !== undefined) details.push(`maximum ${field.maximumNameScalars} name characters`);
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

function formatComponentProperties(entries) {
  const guidance = [
    "Set componentProperties at a scheme root or within one of its contexts. Context values override root values for that context.",
    'For colors, use a semantic token name such as "--esp-color-border" or a mapping such as {"source":"analogous-left","lightness":"border"}.',
    'For lengths, use the listed unit and inclusive range, or the string "0". Set the same lengths and keywords in both schemes to keep layout and decoration consistent.',
    "Theme push compares each context value with the other scheme. An omitted value uses the scheme root and then the listed default. Some footer link roles have their own native CSS fallback.",
    "CSS defaults describe what Espalier renders when a property is omitted. Use the listed authored forms when setting it.",
  ];
  const rows = entries.map((entry) => {
    const constraints = [`Authored syntax ${entry.syntax}.`];
    if (entry.unit !== undefined) constraints.push(`Range ${entry.min}${entry.unit} to ${entry.max}${entry.unit}.`);
    if (entry.allowedValues !== undefined) constraints.push(`Allowed values ${entry.allowedValues.join(", ")}.`);
    if (entry.pairsWith !== undefined) constraints.push(`Pairs with ${entry.pairsWith} at APCA Lc ${entry.targetLc}.`);
    return `  ${entry.name} (${entry.component ?? "shared hook"})\n    ${entry.description}\n`
      + `    CSS default ${entry.default}. ${constraints.join(" ")}`;
  });
  return ["Component properties", ...guidance, "", ...rows].join("\n");
}

export function formatPresentationReference(reference) {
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
      + "\n\nTheme groups:\n" + groups + "\n\n" + formatComponentProperties(reference.componentProperties)
      + "\n\nElevation\n" + reference.elevationRule.map((line) => "  " + line).join("\n")
      + "\n\nHeading and quote colors\n" + reference.headingAndQuoteColors.map((line) => "  " + line).join("\n")
      + "\n\nValid complete pair (both schemes resolved and contrast-checked):\n"
      + JSON.stringify(reference.example, null, 2) + "\n";
  }
  if (reference.referenceKind === "appearance") {
    return reference.title + "\nUsage: " + reference.usage + "\n\nWritable fields:\n"
      + reference.fields.map((field) =>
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
      + "\nRetired footer color recipe: " + reference.footerColorMigration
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
      + "\nLayout: " + reference.layoutRule + "\nAlignment: " + reference.alignmentRule
      + "\nLogo space: " + reference.logoSpaceRule + "\nFit check: " + reference.fitCheck
      + "\n\nFooter styling: " + reference.footerStyleRule + "\n"
      + formatComponentProperties(reference.componentProperties)
      + "\nDefault link appearance by role:\n"
      + Object.entries(reference.linkDefaults).map(([role, values]) => `  ${role}: ${JSON.stringify(values)}`).join("\n")
      + "\nConcurrency: " + reference.concurrency
      + "\nTheme interaction: " + reference.themeInteraction + "\nRead-only projections: "
      + reference.readOnlyProjections.join(", ") + "\n\nWorkflow:\n"
      + reference.workflow.map((step, index) => "  " + (index + 1) + ". " + step).join("\n")
      + "\n\nValid marketing-site example:\n"
      + JSON.stringify(reference.example, null, 2) + formatFixedValues(reference.fixedValues);
  }
  throw new TypeError("Unknown presentation reference kind '" + reference.referenceKind + "'.");
}
