import { mergeTheme, parseTheme } from "@taprootio/espalier/shared/theme";

import { LIMITS } from "./constants.js";
import { hasControlCharacter, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";
import { getEspalierTokenManifest, getSettableComponentProperties, loadEspalierShared } from "./espalier-shared.js";
import { unknownFieldHint } from "./field-suggestions.js";
import { withinByteBudget } from "./problems.js";
import {
  checkThemePair,
  SCHEME_DEFAULTS,
  serializedMarkerTokens,
  THEME_WORDING,
  wordThemeFinding,
} from "./_shared/theme-checks.js";
import { sharedDeclaredThemeContextNames, sharedEncodedThemeContextNames } from "./_shared/theme-contexts.js";
import { proposePassingValues, refuseUnavailableFontWeights } from "./theme-proposals.js";

export const MAXIMUM_THEME_WARNINGS = 32;
// Large enough for a whole fit lint: apca-target-unmet lists every pair that
// missed its floor before the remedy, and a surface that fails across the
// board runs past 900 scalars. Truncating it would cut the remedy off.
export const MAXIMUM_THEME_WARNING_SCALARS = 2048;
// Leave room for change paths and save evidence in the CLI result.
const MAXIMUM_THEME_WARNING_BYTES = LIMITS.githubOutputBytes / 2;
export {
  authoredMappingTokens,
  MAXIMUM_THEME_OPEN_MAP_ENTRIES,
  MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
  missingThemeFields,
  OPTIONAL_THEME_FIELDS,
  REQUIRED_THEME_PATHS,
  REQUIRED_THEME_PROPERTIES,
  SCHEME_DEFAULTS,
  serializedMarkerTokens,
  THEME_FIELD_NAMES,
} from "./_shared/theme-checks.js";

function surfaceContextEntries(contexts, current) {
  const publishing = current?.sitePublishingPreferences ?? {};
  return [
    ["header", "site-header.context", contexts.headerContext, current?.headerSettings?.context ?? ""],
    ["footer", "footerSettings.context", contexts.footerContext, publishing.footerSettings?.context ?? ""],
    ...PUBLISHING_CONTEXT_FIELDS.map(([surface, field]) => [
      surface, `site-publishing-preferences.${field}`, contexts[field], publishing[field] ?? "",
    ]),
  ];
}

const PUBLISHING_CONTEXT_FIELDS = [
  ["listing card", "listingCardContext"],
  ["place card", "placeCardContext"],
  ["place verdict", "placeVerdictContext"],
  ["save button", "saveButtonContext"],
];

/** Validate the complete post-save state, including an atomic repoint and context removal. */
export function requireSurfaceContexts(
  {
    lightTheme,
    darkTheme,
    headerContext = "",
    footerContext = "",
    listingCardContext = "",
    placeCardContext = "",
    placeVerdictContext = "",
    saveButtonContext = "",
  },
  current,
) {
  const declared = new Set(sharedDeclaredThemeContextNames(lightTheme, darkTheme));
  const previous = current === undefined ? new Set() : new Set(sharedEncodedThemeContextNames(
    current.styleSettings?.lightTheme,
    current.styleSettings?.darkTheme,
  ));
  for (const [surface, field, context, stored] of surfaceContextEntries(
    { headerContext, footerContext, listingCardContext, placeCardContext, placeVerdictContext, saveButtonContext },
    current,
  )) {
    if (context === "" || declared.has(context)) continue;
    const removingUsedContext = context === stored && previous.has(context);
    fail(
      removingUsedContext ? "theme.context_in_use" : "settings.context_unknown",
      removingUsedContext
        ? `The ${surface} still uses context '${context}'. Keep it in both themes, or repoint the ${surface} in this same theme push.`
        : `${field} must be empty or name a context declared by both lightTheme and darkTheme.`,
      field,
    );
  }
}

/**
 * Refuses a theme that drops a context a folder in this workspace still gives its pages as card colors (TR01474).
 * `folders` are `{ path, file, context }` rows. Only a context the site's themes declare now counts as dropped: one
 * they never declared fails when its page is pushed. The workspace is the only evidence here, so a folder saved on
 * the site but absent from it is left to the release check.
 */
export function requireFolderCardContexts({ lightTheme, darkTheme }, current, folders) {
  if (current === undefined || folders.length === 0) return;
  const declared = new Set(sharedDeclaredThemeContextNames(lightTheme, darkTheme));
  const previous = new Set(sharedEncodedThemeContextNames(
    current.styleSettings?.lightTheme,
    current.styleSettings?.darkTheme,
  ));
  const dropped = folders.find(({ context }) => !declared.has(context) && previous.has(context));
  if (dropped === undefined) return;
  fail(
    "theme.context_in_use",
    `The folder '${dropped.path}' ('${dropped.file}') still gives its pages the card colors '${dropped.context}'. `
      + `Keep that context in both themes, or clear the folder's card colors first: run 'pages meta set `
      + `${dropped.path} --card-context ""', push the page, then push the theme again.`,
    dropped.file,
  );
}

const CARD_CONTEXT_ECHO_LENGTH = 128;

/**
 * Refuses a folder's card colors that the staged light and dark themes do not both declare (TR01474, TR01485 F7).
 * `pages push` and `pages meta set` both call it, so the two checks cannot drift. `contexts` is every name both themes
 * declare, or undefined when the themes could not be read, which is reported as its own problem.
 * `subject` names the file or folder; `clearWith` says how the author clears the name.
 */
export function requireDeclaredCardContext(contexts, cardContext, { subject, clearWith, field }) {
  if (cardContext === "" || contexts === undefined) return;
  const declared = [...contexts].sort();
  if (declared.includes(cardContext)) return;
  // The recovery step comes first and the list is cut to what is left of the diagnostic cap, so no number of
  // declared names can cut the instruction off.
  const shownName = cardContext.length > CARD_CONTEXT_ECHO_LENGTH ? `${cardContext.slice(0, CARD_CONTEXT_ECHO_LENGTH)}…` : cardContext;
  const head = `${subject} names card colors '${shownName}', which the staged light and dark themes do not both declare. `
    + `Name a context both declare, or ${clearWith} to inherit.`;
  fail("settings.context_unknown", `${head} ${declaredContextList(declared, LIMITS.diagnosticScalars - head.length - 1)}`, field);
}

/** The declared names that fit in `room` characters, then how many were left out. A name too long to fit is skipped. */
function declaredContextList(names, room) {
  if (names.length === 0) return "The themes declare none in common.";
  const listed = [];
  const render = () => `Declared in both themes: ${listed.join(", ")}${listed.length < names.length ? `, and ${names.length - listed.length} more` : ""}.`;
  for (const name of names) {
    listed.push(name);
    if (render().length > room) listed.pop();
  }
  return listed.length === 0 ? `${names.length} contexts are declared in both themes.` : render();
}

export const APPEARANCE_COLOR_CONSTRAINT = Object.freeze({
  maximumLength: 128,
  customForms: Object.freeze([
    Object.freeze({ syntax: "#rgb | #rgba | #rrggbb | #rrggbbaa" }),
    Object.freeze({
      syntax: "oklch(lightness chroma hue)",
      lightness: Object.freeze({ minimum: 0, maximum: 1 }),
      chroma: Object.freeze({ minimum: 0, maximum: 0.25 }),
      hue: Object.freeze({ minimum: 0, maximum: 360 }),
    }),
  ]),
});

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;
const OKLCH_COLOR =
  /^oklch\( *(?<lightness>(?:0|[1-9]\d*)(?:\.\d+)?) +(?<chroma>(?:0|[1-9]\d*)(?:\.\d+)?) +(?<hue>(?:0|[1-9]\d*)(?:\.\d+)?) *\)$/iu;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(code, message, field) {
  throw new SiteAuthoringError(code, message, { field });
}

function sameMapping(left, right) {
  return isPlainObject(left) && isPlainObject(right)
    && left.source === right.source && left.lightness === right.lightness;
}

/**
 * A mapping the document carries but never claims is inert. Since Espalier
 * 4.18.0 the serialized marker decides which `semanticMappings` entries are
 * pins: the resolver recompiles every other token from the roles and the
 * stored value is not applied. A cached entry that already matches what the
 * resolver produces is invisible — that is the seeded shape every site has —
 * so only a value the resolver will actually discard is reported. That covers
 * both the pin that merely repeats Espalier's default on a token the roles
 * move (the accepted-but-gray link WTFM saw, TR00801) and a mapping edited by
 * hand without adding its token to the marker, which would otherwise vanish
 * with no sign it was ignored. A document with no marker at all predates the
 * contract and keeps every mapping as a pin, so it has nothing to report. It
 * is a warning rather than a refusal because the theme still renders a valid,
 * coherent result; Espalier validation owns the invalid cases.
 */
export function inertMappingWarnings(theme, scheme) {
  if (!isPlainObject(theme) || !isPlainObject(theme.semanticMappings)) return [];
  // No usable marker means Espalier keeps every mapping as a pin, so nothing
  // the document carries is inert and there is nothing to report.
  const deliberate = serializedMarkerTokens(theme);
  if (deliberate === undefined) return [];
  const defaults = SCHEME_DEFAULTS[scheme];
  let resolved;
  try {
    resolved = mergeTheme(defaults, theme).semanticMappings;
  } catch {
    // An invalid theme is Espalier validation's finding, not this one's.
    return [];
  }
  const warnings = [];
  for (const [token, mapping] of Object.entries(theme.semanticMappings)) {
    if (deliberate.has(token)) continue;
    if (sameMapping(mapping, resolved[token])) continue;
    const applied = isPlainObject(resolved[token])
      ? `${resolved[token].source}/${resolved[token].lightness}`
      : "the compiled value";
    warnings.push(
      `${scheme}: semanticMappings.${token} is not named in explicitMappingTokens, so the resolver recompiles the `
        + `token and this value is never applied — ${token} renders as ${applied}; list ${token} in `
        + `explicitMappingTokens to pin the value, or remove the mapping to author the intent through the roles.`,
    );
  }
  return warnings;
}

let fitReport;

/**
 * Espalier exports its fit report only from the package root, and the root
 * re-exports every component module, which registers custom elements as it
 * loads. This package must never do that: a process that already holds
 * another Espalier copy — the generator's browser harness loads this package
 * beside its own — throws on a second esp-root
 * (generator/src/site-authoring-content-isolation.test.ts). The report itself
 * is side-effect free and sits beside the exported theme module, so it is
 * loaded from there, sharing that module's instance, and only when a theme is
 * actually checked. The exact Espalier pin and this package's tests catch a
 * release that moves it.
 */
export function loadFitReport() {
  fitReport ??= loadEspalierShared("theme-fit-report.js");
  return fitReport;
}

/**
 * Validation says whether Espalier accepts a theme; the fit report says how
 * the accepted theme renders. Its lints are the findings no validator can
 * make, because each is about the compiled result: a filled action that came
 * out the opposite way round from its swatches (action-anchor-inversion), a
 * text pair enforcement could not rescue (apca-target-unmet), an action lost
 * in its canvas, or a hover weaker than its resting link. Every surface is
 * checked — the root and each context, in both schemes — because a context
 * declares its own action and fails on its own; a root-only check misses it.
 * The suite's data-palette lints are left out: validateThemePair already warns
 * about the same collisions, in the same words.
 *
 * The pair passed in is the encoded one that is stored, parsed back, so the
 * report describes exactly what the published page resolves. Lints are
 * warnings rather than refusals, matching how Espalier classifies them.
 */
// The lint texts alone; validation itself uses fitLints. Kept for the test of
// a report Espalier cannot build.
export async function fitLintWarnings(light, dark) {
  return (await fitLints(light, dark)).items.map((item) => item.text);
}

/** Espalier quietly moves a syntax color that is too faint for its code block, so say which one changed (TR01572). */
function syntaxColorWarnings(rows, prefix) {
  return rows
    .filter((row) => row.name.startsWith("--esp-syntax-") && row.adjusted && !row.inherited)
    .map((row) => ({
      text: `${prefix}componentProperties.${row.name} is too faint on ${row.apca.against} ${row.apca.againstColor}. `
        + `The page shows ${row.resolved} instead of ${row.requested}. `
        + "Choose a color with more contrast, or remove the property to use the theme's color.",
    }));
}

/** Long enough for any ordinary name, and leaves a warning room for its details. */
const FIT_LINT_CONTEXT_LENGTH = 200;

/** The fit lints with the report each came from, for proposing a passing value. */
async function fitLints(light, dark) {
  const fit = await loadFitReport();
  let suite;
  try {
    suite = fit.themeFitReportSuite(parseTheme(light) ?? {}, parseTheme(dark) ?? {});
  } catch (error) {
    // A pair that passed validation resolves, so this should not happen; if
    // it does, say the lints were not checked rather than implying none fired.
    return {
      fit,
      items: [{ text: `Espalier could not build the fit report, so no fit lints were checked: ${error?.message ?? error}` }],
    };
  }
  const items = [];
  for (const scheme of ["light", "dark"]) {
    for (const [position, report] of suite[scheme].entries()) {
      const surface = report.surface === fit.ROOT_SURFACE
        ? ""
        : `contexts.${abbreviateThemeContext(report.surface, FIT_LINT_CONTEXT_LENGTH, position)} `;
      for (const lint of report.lints) {
        items.push({ scheme, report, lint, text: `${scheme}: ${surface}fit lint ${lint.id} — ${lint.message}` });
      }
      items.push(...syntaxColorWarnings(report.componentProperties, `${scheme}: ${surface}`));
    }
  }
  return { fit, items };
}

function effectiveComponentProperty(theme, context, { name, default: fallback }) {
  return (context === null ? undefined : theme.contexts[context]?.componentProperties?.[name])
    ?? theme.componentProperties?.[name]
    ?? fallback;
}

function comparableComponentProperty(value, unit) {
  if (value === undefined || unit === undefined) return value;
  if (value === "0") return 0;
  return value.endsWith(unit) ? Number(value.slice(0, -unit.length)) : value;
}

function displayComponentProperty(authored, comparable, unit) {
  if (authored === undefined) return "the component default";
  if (typeof comparable !== "number") return authored;
  const compact = comparable === 0 ? "0" : `${comparable}${unit}`;
  return compact.length < authored.length ? compact : authored;
}

export function abbreviateThemeContext(context, maximumLength, position) {
  if (context.length <= maximumLength) return context;
  const ending = `…${context.slice(-40)} [context ${position}]`;
  return context.slice(0, maximumLength - ending.length) + ending;
}

// ESP0286: a crumb with any of these set is framed, which insets it, and a frame with only a color gets a
// default width. Comparing the properties one at a time would miss both effects (TR01476).
const BREADCRUMB_BACKGROUND = "--esp-breadcrumb-background";
const BREADCRUMB_BORDER_COLOR = "--esp-breadcrumb-border-color";
const BREADCRUMB_BORDER_WIDTH = "--esp-breadcrumb-border-width";
const BREADCRUMB_DEFAULT_BORDER_WIDTH = 0.0625;

function authoredComponentProperty(theme, context, name) {
  return (context === null ? undefined : theme.contexts[context]?.componentProperties?.[name])
    ?? theme.componentProperties?.[name];
}

/** What a crumb's box becomes in one scheme and surface: inset or not, and its border width in rem. */
function effectiveBreadcrumbFrame(theme, context) {
  const [fill, color, width] = [BREADCRUMB_BACKGROUND, BREADCRUMB_BORDER_COLOR, BREADCRUMB_BORDER_WIDTH]
    .map((name) => authoredComponentProperty(theme, context, name));
  const borderWidth = width !== undefined
    ? comparableComponentProperty(width, "rem")
    : color !== undefined ? BREADCRUMB_DEFAULT_BORDER_WIDTH : 0;
  return { framed: fill !== undefined || color !== undefined || width !== undefined, borderWidth };
}

// ESP0286: a header button frame with only a color also gets the default width, so its width is compared
// effectively, like the breadcrumb's, not as authored.
const HEADER_BUTTON_BORDER_COLOR = "--esp-header-button-border-color";
const HEADER_BUTTON_BORDER_WIDTH = "--esp-header-button-border-width";

function effectiveHeaderButtonBorderWidth(theme, context) {
  const width = authoredComponentProperty(theme, context, HEADER_BUTTON_BORDER_WIDTH);
  if (width !== undefined) return comparableComponentProperty(width, "rem");
  return authoredComponentProperty(theme, context, HEADER_BUTTON_BORDER_COLOR) !== undefined
    ? BREADCRUMB_DEFAULT_BORDER_WIDTH
    : 0;
}

function componentPropertyReflowWarnings(lightTheme, darkTheme) {
  // Espalier marks a property paintOnly when its value cannot move layout, so a scheme difference there is harmless.
  // The breadcrumb and header button border widths are compared effectively below, not alone.
  const properties = getSettableComponentProperties().filter(({ name, syntax, paintOnly }) =>
    syntax !== "color" && paintOnly !== true && name !== BREADCRUMB_BORDER_WIDTH && name !== HEADER_BUTTON_BORDER_WIDTH);
  const contexts = sharedDeclaredThemeContextNames(lightTheme, darkTheme);
  const prefix = "theme.component_property_scheme_differs: ";
  const warnings = [];
  const warn = (context, position, details) => {
    const nameBudget = Math.min(LIMITS.diagnosticScalars, MAXIMUM_THEME_WARNING_SCALARS)
      - prefix.length - "contexts.".length - details.length;
    const surface = context === null ? "root" : `contexts.${abbreviateThemeContext(context, nameBudget, position)}`;
    warnings.push(prefix + surface + details);
  };
  for (const [position, context] of [null, ...contexts].entries()) {
    for (const property of properties) {
      const light = effectiveComponentProperty(lightTheme, context, property);
      const dark = effectiveComponentProperty(darkTheme, context, property);
      const lightComparable = comparableComponentProperty(light, property.unit);
      const darkComparable = comparableComponentProperty(dark, property.unit);
      if (lightComparable === darkComparable) continue;
      const lightValue = displayComponentProperty(light, lightComparable, property.unit);
      const darkValue = displayComponentProperty(dark, darkComparable, property.unit);
      warn(context, position, ` ${property.name} can move layout and is ${lightValue} in light and ${darkValue} in dark.`);
    }
    const lightFrame = effectiveBreadcrumbFrame(lightTheme, context);
    const darkFrame = effectiveBreadcrumbFrame(darkTheme, context);
    if (lightFrame.framed !== darkFrame.framed) {
      const [framedIn, unframedIn] = lightFrame.framed ? ["light", "dark"] : ["dark", "light"];
      warn(context, position, ` a breadcrumb fill or border is set in ${framedIn} but not in ${unframedIn}, which adds inline padding to each crumb in ${framedIn} only.`);
    }
    if (lightFrame.borderWidth !== darkFrame.borderWidth) {
      const shown = (width) => (width === 0 ? "0" : `${width}rem`);
      warn(context, position, ` the effective ${BREADCRUMB_BORDER_WIDTH} can move layout and is ${shown(lightFrame.borderWidth)} in light and ${shown(darkFrame.borderWidth)} in dark.`);
    }
    const lightButtonWidth = effectiveHeaderButtonBorderWidth(lightTheme, context);
    const darkButtonWidth = effectiveHeaderButtonBorderWidth(darkTheme, context);
    if (lightButtonWidth !== darkButtonWidth) {
      const shown = (width) => (width === 0 ? "0" : typeof width === "number" ? `${width}rem` : String(width));
      warn(context, position, ` the effective ${HEADER_BUTTON_BORDER_WIDTH} can move layout and is ${shown(lightButtonWidth)} in light and ${shown(darkButtonWidth)} in dark.`);
    }
  }
  return warnings;
}

function boundedThemeWarnings(allWarnings) {
  const candidates = allWarnings
    .slice(0, MAXIMUM_THEME_WARNINGS)
    .map((warning) =>
      [...sanitizeDiagnostic(warning, "Theme validation warning.")]
        .slice(0, MAXIMUM_THEME_WARNING_SCALARS)
        .join("")
    );
  const warnings = withinByteBudget(candidates, MAXIMUM_THEME_WARNING_BYTES);
  return {
    warnings,
    warningCount: allWarnings.length,
    warningsTruncated: allWarnings.length > warnings.length,
  };
}

export function validateAndEncodeThemePair(lightTheme, darkTheme) {
  const { light, dark, warnings, inert } = checkedThemePair(lightTheme, darkTheme);
  const all = [...warnings, ...inert];
  // The complete list, for callers that must select before the publication cap.
  return Object.defineProperty({ light, dark, ...boundedThemeWarnings(all) }, "completeWarnings", { value: all });
}

/**
 * The validation `validate` and `theme push` run: everything
 * validateAndEncodeThemePair checks, plus the fit lints over the accepted
 * pair, bounded together so the cap and the count cover both. The lints come
 * before the inert-mapping warnings because the seeded shape alone produces
 * one of those per cached token and scheme — enough to fill the cap — and a
 * lint is the finding an author can least afford to have cut off.
 */
export async function validateAndLintThemePair(lightTheme, darkTheme) {
  const { light, dark, warnings, inert } = checkedThemePair(lightTheme, darkTheme);
  await refuseUnavailableFontWeights(light, dark);
  const { fit, items } = await fitLints(light, dark);
  const proposed = await proposePassingValues({
    lightTheme,
    darkTheme,
    warnings,
    lints: items.filter((item) => item.lint !== undefined),
    fit,
  });
  const unbuilt = items.filter((item) => item.lint === undefined).map((item) => item.text);
  const reflow = componentPropertyReflowWarnings(lightTheme, darkTheme);
  const warningGroups = { validation: proposed.warnings, reflow, unbuilt, lints: proposed.lints, inert };
  const themes = Object.defineProperty({ light, dark }, "warningGroups", { value: warningGroups });
  return withChromeWarnings(themes, []);
}

/** Finish warning publication from the complete groups, before the shared cap. */
export function withChromeWarnings(themes, chromeWarnings) {
  const { validation, reflow, unbuilt, lints, inert } = themes.warningGroups;
  const bounded = boundedThemeWarnings([...validation, ...reflow, ...unbuilt, ...lints, ...chromeWarnings, ...inert]);
  return Object.defineProperty({ ...themes, ...bounded }, "warningGroups", { value: themes.warningGroups });
}

const CLI_THEME_WORDING = Object.freeze({
  ...THEME_WORDING,
  missing: ({ scheme, path }) =>
    `${scheme}Theme is missing '${path}'. Start from the complete theme written by 'taproot-site pull'.`,
  unknown_field: ({ path, nearest }) => `Unknown theme field '${path}'.${unknownFieldHint(nearest)}`,
  stylesheets: ({ scheme }) =>
    `${scheme}Theme.stylesheets must remain empty. Set it to [] in settings/taproot-styles.json; this will remove it from the published site when the theme is deployed. Use Espalier roles, contexts, anchors, and font fields instead of external CSS.`,
  encoding_failed: () =>
    "The theme contains text Espalier cannot encode. Use the same theme vocabulary emitted by Taproot pull.",
  unknown_property: ({ property, nearest }) => `Unknown component property '${property}'.${unknownFieldHint(nearest)}`,
});

/**
 * One refusal naming every problem. The top-level field and message are the first
 * problem's; an Espalier rejection carries the rest in `error.problems` (TR01419).
 */
function refuseTheme(findings) {
  const problems = findings.map((finding) => ({
    code: finding.code,
    field: finding.field,
    message: wordThemeFinding(finding, CLI_THEME_WORDING),
  }));
  const [first] = findings;
  const error = new SiteAuthoringError(first.code, problems[0].message, {
    field: first.field,
    alternatives: first.alternatives,
    cause: first.cause,
  });
  throw first.code === "theme.validation_failed" ? error.withProblems(problems) : error;
}

function checkedThemePair(lightTheme, darkTheme) {
  const result = checkThemePair(lightTheme, darkTheme, { tokenManifest: getEspalierTokenManifest() });
  if (!result.ok) refuseTheme(result.findings);
  return {
    light: result.light,
    dark: result.dark,
    warnings: result.warnings,
    inert: [...inertMappingWarnings(lightTheme, "light"), ...inertMappingWarnings(darkTheme, "dark")],
  };
}

function supportedNumber(value, minimum, maximum) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum;
}

export function isSupportedAppearanceColor(value, allowedTokens) {
  if (
    typeof value !== "string"
    || value.length > APPEARANCE_COLOR_CONSTRAINT.maximumLength
    || hasControlCharacter(value)
  ) return false;
  if (value === "" || allowedTokens.has(value) || HEX_COLOR.test(value)) return true;
  const match = OKLCH_COLOR.exec(value);
  const oklch = APPEARANCE_COLOR_CONSTRAINT.customForms[1];
  return match !== null
    && supportedNumber(match.groups?.lightness, oklch.lightness.minimum, oklch.lightness.maximum)
    && supportedNumber(match.groups?.chroma, oklch.chroma.minimum, oklch.chroma.maximum)
    && supportedNumber(match.groups?.hue, oklch.hue.minimum, oklch.hue.maximum);
}

export function requireAppearanceColor(value, allowedTokens, field) {
  if (!isSupportedAppearanceColor(value, allowedTokens)) {
    fail(
      "theme.color_invalid",
      `${field} must be empty, an allowed Espalier semantic token, a hex color, or a bounded oklch color.`,
      field,
    );
  }
  return value;
}
