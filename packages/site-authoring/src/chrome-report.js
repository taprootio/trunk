import { parseTheme, semanticToCSS, wcagRatio } from "@taprootio/espalier/shared/theme";

import { APPEARANCE_FILES } from "./appearance-contract.js";
import { RECIPE_TAGS_BAR_PAINT_DEFAULTS, resolveRecipeTagsBarColor } from "./brand-color.js";
import { standaloneFooterActionEntries } from "./chrome-features.js";
import { buildChromeInput } from "./chrome-input.js";
import { CHROME_UNAVAILABLE_MESSAGE, displayChromeContext, displayChromeRatio } from "./chrome-output.js";
import taprootCatalog from "./chrome-paint-catalog-taproot.json" with { type: "json" };
import { CLI_BINARY_NAME } from "./constants.js";
import { BADGE_FOCUS_RING, loadEspalierShared, supportsBadgeFocusRing } from "./espalier-shared.js";
import { normalizePageTagBadges } from "./page-tag-badge-modes.js";
import { normalizeRecipeTagsContent, normalizeRecipeTagsIcon } from "./recipe-page-options.js";
import { SETTINGS_TYPE_SITE_HEADER, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES } from "./settings-catalog.js";
import { CONTRAST_TEXT_BELOW_AA, THEME_STYLES_FILE } from "./theme-resolve.js";
import { loadFitReport } from "./theme-validation.js";
import { describeChromeToken } from "./token-reach.js";

export { CHROME_UNAVAILABLE_MESSAGE } from "./chrome-output.js";

const SCHEMES = ["light", "dark"];
const THEME_RESOLVE_GUIDANCE = `See ${CLI_BINARY_NAME} theme resolve.`;

const RECIPE_BAR_ICON = "recipe-tag-icon";
export const RECIPE_TAG_ICON_CONTRAST = "theme.recipe_tag_icon_contrast";

async function measureBadgePaint(suite, settings, rootSurface) {
  if (settings === undefined) return { light: [], dark: [] };
  const { parsePaintColor, compositePaint, paintRequiredRatio } = await loadEspalierShared("paint-color.js");
  const hasFocusRing = supportsBadgeFocusRing();
  const mode = normalizePageTagBadges(settings.pageTagBadges);
  const barContents = normalizeRecipeTagsContent(settings.recipeTagsContent);
  const hasTagLinks = Object.keys(settings.tagDestinations ?? {}).length > 0;
  const hasMetadataLinks = Object.keys(settings.recipeMetadataDestinations ?? {}).length > 0;
  const barLinks = hasTagLinks || (barContents !== "tags" && hasMetadataLinks);
  const barIcon = normalizeRecipeTagsIcon(settings.recipeTagsIcon) !== "none";
  const resolveBarColor = (value, fallback, colors) => {
    // Theme resolve accepts partially edited preferences as optional evidence.
    if (value != null && typeof value !== "string") return null;
    const paint = resolveRecipeTagsBarColor(value, fallback);
    const absolute = paint.startsWith("var(") ? colors.get(paint.slice(4, -1)) : paint;
    return absolute === undefined ? null : parsePaintColor(absolute);
  };

  return Object.fromEntries(SCHEMES.map(scheme => [scheme, (suite[scheme] ?? []).flatMap(surface => {
    const context = surface.surface === rootSurface ? null : surface.surface;
    const colors = new Map(surface.tokens.map(({ token, resolved }) => [semanticToCSS(token), resolved]));
    const parsed = (token) => {
      const color = colors.get(token);
      return color === undefined ? null : parsePaintColor(color);
    };
    const page = parsed("--esp-color-background");
    const card = parsed("--esp-color-layer-1");
    const barPaint = resolveBarColor(settings.recipeTagsBarBackground, RECIPE_TAGS_BAR_PAINT_DEFAULTS.background, colors);
    // The tag bar paints over the recipe card's layer 1, including when its authored fill is translucent.
    const bar = barPaint && card ? compositePaint(barPaint, card) : null;
    const authoredRing = surface.componentProperties.find(({ name }) => name === BADGE_FOCUS_RING);
    const ring = !hasFocusRing ? null
      : authoredRing === undefined ? parsed("--esp-color-link") : parsePaintColor(authoredRing.resolved);
    const icon = resolveBarColor(settings.recipeTagsBarColor, RECIPE_TAGS_BAR_PAINT_DEFAULTS.ink, colors);
    const pairs = [];
    const add = (element, foreground, ink, background, ground, state, kind) => {
      if (!ink || !ground) return;
      pairs.push({ element, foreground, background, state, kind,
        required: paintRequiredRatio(kind), ratio: wcagRatio(compositePaint(ink, ground), ground) });
    };
    if (hasTagLinks && mode !== "none") add("linked-badge", BADGE_FOCUS_RING, ring, "page", page, "focus", "ring");
    if (hasTagLinks && mode === "page-and-cards") {
      add("linked-badge", BADGE_FOCUS_RING, ring, "card", card, "focus", "ring");
      add("linked-badge", BADGE_FOCUS_RING, ring, "card-hover", parsed("--esp-color-layer-2"), "hover-focus", "ring");
    }
    if (barLinks) add("linked-badge", BADGE_FOCUS_RING, ring, "recipe-tag-bar", bar, "focus", "ring");
    if (barIcon) add(RECIPE_BAR_ICON, "recipeTagsBarColor", icon, "recipe-tag-bar", bar, "rest", "graphic");
    return pairs.length ? [{ role: "tag-badges", context, pairs }] : [];
  })]));
}

function fieldFor(role, context, scheme, pair, brandColorSourceFields) {
  const brandColorField = pair.foreground === "brand-color" ? brandColorSourceFields[scheme] : undefined;
  if (brandColorField !== undefined) {
    return { field: `site-header.${brandColorField}`, file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_HEADER] };
  }
  if (pair.element === RECIPE_BAR_ICON) {
    return { field: "site-publishing-preferences.recipeTagsBarColor", file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES] };
  }
  if (role === "tag-badges") {
    const theme = context === null ? `${scheme}Theme` : `${scheme}Theme.contexts.${context}`;
    return { field: `${theme}.componentProperties.${BADGE_FOCUS_RING}`, file: THEME_STYLES_FILE };
  }
  if (context === null) return { field: `${scheme}Theme`, file: THEME_STYLES_FILE };
  return role === "header"
    ? { field: "site-header.context", file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_HEADER] }
    : { field: "site-publishing-preferences.footerSettings.context", file: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES] };
}

async function extraPaintEntries(nameReportEnabled) {
  const { PAINT_CATALOG } = await loadEspalierShared("paint-catalog.js");
  const hasFittedFooter = PAINT_CATALOG.footer.some(entry => entry.foreground === "footer-link-ink");
  const footer = hasFittedFooter ? taprootCatalog.footer : taprootCatalog.footer.map(entry =>
    entry.foreground === "footer-link-ink" ? { ...entry, foreground: "link" } : entry);
  return {
    ...taprootCatalog,
    footer: nameReportEnabled === true ? [...footer, ...standaloneFooterActionEntries(PAINT_CATALOG.footer)] : footer,
  };
}

/** Measure optional chrome without changing the command that accepted the appearance. */
export async function completeChromeReport(inputs, { loadFit = loadFitReport } = {}) {
  let navigationUnavailable = true;
  let skippedNavigationLinks;
  try {
    const { themes, appearance, resources, nameReportEnabled } = inputs;
    const input = buildChromeInput({ appearance, resources, nameReportEnabled });
    ({ navigationUnavailable, skippedNavigationLinks } = input);
    const light = parseTheme(themes.light);
    const dark = parseTheme(themes.dark);
    if (!light || !dark) throw new Error("Missing accepted theme pair.");
    const fit = await loadFit();
    const extraEntries = await extraPaintEntries(nameReportEnabled);
    const suite = fit.themeFitReportSuite(light, dark, { paintSurfaces: input.paintSurfaces, extraEntries });
    const { paint: entries } = suite;
    const badges = await measureBadgePaint(suite, input.badgeSettings, fit.ROOT_SURFACE);
    const flags = [];
    const warnings = [];
    let pairs = 0;
    for (const scheme of SCHEMES) {
      for (const { role, context, pairs: measured } of [...entries[scheme], ...badges[scheme]]) {
        pairs += measured.filter(({ element }) => element !== RECIPE_BAR_ICON).length;
        for (const pair of measured) {
          if (pair.ratio >= pair.required) continue;
          const { element, foreground, background, state, kind, required } = pair;
          const { field, file } = fieldFor(role, context, scheme, pair, input.brandColorSourceFields);
          const ratio = displayChromeRatio(pair.ratio, required);
          const shownRatio = ratio.toFixed(2);
          const shownRequirement = required.toFixed(2);
          const location = role === "tag-badges" && context !== null ? ` in context '${displayChromeContext(context).context}'` : "";
          const decorative = element === RECIPE_BAR_ICON;
          const code = decorative ? RECIPE_TAG_ICON_CONTRAST : CONTRAST_TEXT_BELOW_AA;
          const paint = `${describeChromeToken(foreground, role)} over ${describeChromeToken(background, role)}`;
          flags.push({
            code,
            area: "presentation",
            file,
            field,
            token: foreground,
            background,
            scheme,
            context,
            ratio,
            required,
            message: `${role} ${element}/${state}${location} paints ${paint} at ${shownRatio}:1. ${decorative ? "Aim for" : "It needs"} ${shownRequirement}:1. ${THEME_RESOLVE_GUIDANCE}`,
            role,
            element,
            state,
            kind,
          });
          warnings.push(
            `chrome: ${code}; ${field}; ${scheme} ${role} ${element}/${state}${location}; ${shownRatio}:1 < ${shownRequirement}:1. ${paint}. ${THEME_RESOLVE_GUIDANCE}`,
          );
        }
      }
    }
    return { entries, badges, flags, warnings, contrast: { pairs, belowAa: flags.filter(({ code }) => code === CONTRAST_TEXT_BELOW_AA).length }, navigationUnavailable, skippedNavigationLinks, unavailable: false };
  } catch {
    return {
      entries: { light: [], dark: [] },
      badges: { light: [], dark: [] },
      flags: [],
      warnings: [CHROME_UNAVAILABLE_MESSAGE],
      contrast: { pairs: 0, belowAa: 0 },
      navigationUnavailable,
      skippedNavigationLinks,
      unavailable: true,
    };
  }
}
