import {
  DATA_SERIES_KEYS,
  DEFAULT_DATA_RAMP_STEPS,
  MAX_DATA_RAMP_STEPS,
  MIN_DATA_RAMP_STEPS,
} from "@taprootio/espalier/shared/data-colors";
import {
  COLOR_SOURCES,
  DEFAULT_LIGHT_THEME,
  LIGHTNESS_KEYS,
  ROLE_NAMES,
  SEMANTIC_COLOR_NAMES,
  STATUS_COLOR_SOURCES,
  TOKEN_PAIRINGS,
  VARIANT_COLOR_SOURCES,
} from "@taprootio/espalier/shared/theme";

import {
  PAGE_BACKGROUND_IMAGE_RENDERING,
  PAGE_TEXTURE_BLEND_HELP,
  PAGE_TEXTURE_SIZE_HELP,
} from "../../setting-reference.js";
import { MAXIMUM_THEME_OPEN_MAP_ENTRIES, MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS } from "../../theme-validation.js";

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

export const THEME_GROUPS = Object.freeze([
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
        "CSS background-image (the app's Settings > Brand > Background image). " + PAGE_BACKGROUND_IMAGE_RENDERING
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
