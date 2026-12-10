import {
  AA_LARGE_RATIO,
  AA_TEXT_RATIO,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  LIGHTNESS_KEYS,
  mergeTheme,
  parseTheme,
  resolveContextTheme,
  SEMANTIC_COLOR_NAMES,
  TOKEN_PAIRINGS,
  wcagRatio,
} from "@taprootio/espalier/shared/theme";

import { CHROME_NAVIGATION_UNAVAILABLE_MESSAGE, describeSkippedLinks } from "./chrome-input.js";
import { CHROME_UNAVAILABLE_MESSAGE, decodeChromeGround, decodeChromePair, floorTo } from "./chrome-output.js";
import { SiteAuthoringError } from "./errors.js";
import { loadEspalierShared } from "./espalier-shared.js";
import { notCountedLine, statusPaintLines, TEXT_USED_IN, withTextUsedIn } from "./status-warning-paints.js";
import { pinnedTheme } from "./theme-proposals.js";
import { validateAndEncodeThemePair } from "./theme-validation.js";
import { formatTokenPaints, getTokenDerivation } from "./token-reach.js";

/**
 * `theme resolve` (TR01228): the colors Espalier compiles from a stored theme,
 * with the contrast of every ink-on-surface pairing it defines.
 *
 * The fit report suite uses the same compiler as the page. The raw trace from
 * that compiler gives the pre-fit APCA measurements and verifies passing stops.
 */

export const THEME_STYLES_FILE = "settings/taproot-styles.json";

// WCAG 2.x AA. Espalier sizes its pairings by APCA target: Lc 90 and 75 are
// body and 16px+ text, Lc 60 is the 24px+ and UI tier, which is what AA calls
// large text and non-text contrast.
const LARGE_TEXT_LC = 60;

export const CONTRAST_TEXT_BELOW_AA = "theme.contrast_text_below_aa";

const THEME_SCHEMES = Object.freeze(["light", "dark"]);
const THEME_DEFAULTS = Object.freeze({ light: DEFAULT_LIGHT_THEME, dark: DEFAULT_DARK_THEME });

let engines;
let traceCompiler;

export function loadThemeEngines() {
  engines ??= Promise.all([
    loadEspalierShared("theme-fit-report.js"),
    loadEspalierShared("color-engine.js"),
  ]).then(([fit, color]) => ({ fit, color }));
  return engines;
}

/** Only adjusted colors need the exact Espalier pin's raw compiler trace. */
export function loadThemeTraceCompiler() {
  traceCompiler ??= loadEspalierShared("../root/helpers/compute-theme-properties.js")
    .then(({ computeThemeProperties }) => computeThemeProperties);
  return traceCompiler;
}

/** The sRGB the engine gamut-maps a compiled color to, as channels in 0..1 and as #rrggbb. */
function toSrgb(color, value) {
  const parsed = color.parseCssColor(value);
  if (parsed === null) return undefined;
  const mapped = color.oklchToSRGB(color.gamutMapToSRGB(parsed));
  const srgb = { r: color.clampChannel(mapped.r), g: color.clampChannel(mapped.g), b: color.clampChannel(mapped.b) };
  const hex = `#${[srgb.r, srgb.g, srgb.b].map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
  return { parsed, srgb, hex };
}

export { floorTo } from "./chrome-output.js";

function origin(token) {
  if (token.explicit === "declared") return "pinned";
  if (token.explicit === "inherited") return "inherited_pin";
  return "compiled";
}

function surfaceField(scheme, context) {
  return context === null ? `${scheme}Theme` : `${scheme}Theme.contexts.${context}`;
}

/**
 * The finding for one pair under AA: a stable code, and the theme field whose zone the author edits.
 *
 * There is one code. Espalier's enforcer walks an ink to the extreme that contrasts with its surface, so a
 * large-text or UI pair never lands under 3:1 in a real theme and a second code could not be reached. `required`
 * still says which minimum the pair missed.
 */
export function contrastFlag(pair, scheme, context) {
  const lowered = pair.targetFrom === undefined ? "" : ` ${describeLoweredTarget(pair.targetFrom, pair.apcaTarget, pair.required)}`;
  return {
    code: CONTRAST_TEXT_BELOW_AA,
    area: "presentation",
    file: THEME_STYLES_FILE,
    field: surfaceField(scheme, context),
    token: pair.token,
    background: pair.background,
    scheme,
    context,
    ratio: pair.ratio,
    required: pair.required,
    message: `${pair.token} on ${pair.background} is ${pair.ratio}:1; needs ${pair.required}:1.${lowered}`,
  };
}

/**
 * Why a pair can sit under AA beside a lowered APCA target: lowering the target never lowers the WCAG ratio of the
 * ink's default tier. `targetFrom` is who lowered it, `theme` or `context` (TR01485 F6).
 */
export function describeLoweredTarget(targetFrom, targetLc, required) {
  const source = targetFrom === "context" ? "the context" : "the theme";
  return `Its target was lowered by ${source} (Lc ${targetLc}) but never below WCAG AA ${required}:1.`;
}

/** The derived grounds of one chrome card: each explained once, with the color every row was measured on (TR01485 F8). */
function chromeGroundLines(catalog, card) {
  const byDerivation = new Map();
  card.pairs.forEach((row, index) => {
    const ground = decodeChromeGround(catalog, card, index);
    if (ground === undefined) return;
    const { element, state } = decodeChromePair(catalog, row);
    if (!byDerivation.has(ground.derivation)) byDerivation.set(ground.derivation, { explanation: ground.explanation, rows: [] });
    byDerivation.get(ground.derivation).rows.push(`    ${element}/${state} measured on ${ground.color}`);
  });
  if (byDerivation.size === 0) return [];
  return ["  Grounds measured", ...[...byDerivation].flatMap(([derivation, { explanation, rows }]) => [
    `  ${derivation}: ${explanation}`,
    ...rows,
  ])];
}

/**
 * The chrome flags that carry a lowered target, kept off the JSON so the terminal table still explains a row when
 * the flag cap cut its flag (TR01485 F6).
 */
export const TEXT_CHROME_LOWERED = Symbol("theme-resolve.textChromeLowered");

/** The lowered-target explanation of each below-AA text row on one chrome card; its flag carries the lowering (TR01485 F6). */
function chromeLoweredLines(flags, scheme, card) {
  return flags
    .filter((flag) => flag.targetFrom !== undefined && flag.scheme === scheme && flag.role === card.role && flag.context === card.context)
    .map((flag) => `  ${flag.element}/${flag.state}: ${describeLoweredTarget(flag.targetFrom, flag.targetLc, flag.required.toFixed(2))}`);
}

function measureLc(color, foreground, background) {
  return Math.abs(color.apcaContrast(foreground, background));
}

function emittedLc(color, foreground, background) {
  return measureLc(color, color.parseOklch(foreground), color.parseOklch(background));
}

function describeTokenContrast(color, token, raw) {
  const { requested, resolved, apca: { against, againstColor, targetLc, targetFrom }, anchor } = token;
  return {
    requested,
    resolved,
    against,
    againstColor,
    targetLc,
    // Espalier emits it only for a lowered target, so absent means the table default (TR01476).
    ...(targetFrom === undefined ? {} : { targetFrom }),
    requestedLc: measureLc(color, raw.requested, raw.contrast.background),
    resolvedLc: emittedLc(color, resolved, againstColor),
    ...(anchor === undefined ? {} : { reference: anchor.reference, deltaE: anchor.deltaE }),
  };
}

function traceSurface(computeThemeProperties, theme, scheme, footerTrace) {
  const trace = [];
  computeThemeProperties(theme, scheme, trace, undefined, undefined, footerTrace);
  return new Map(trace.map((entry) => [entry.token, entry]));
}

function effectiveSurface(theme, context) {
  return context === null ? theme : resolveContextTheme(theme, context);
}

function candidateStops(effective) {
  return LIGHTNESS_KEYS.map((stop) => ({ stop, lightness: effective.lightness[stop] }));
}

function passingStopFieldBytes(stop) {
  // Adding a field takes one comma and all of its object body bytes.
  return Buffer.byteLength(JSON.stringify({ passingStop: stop }), "utf8") - 1;
}

function nearestPassingStop({ fit, color }, theme, effective, stops, scheme, context, token, trace, footer = false) {
  const { base, requested: { l: requestedL }, contrast: { background, targetLc } } = trace;
  const { min, max } = effective.chroma[token.token];
  const emittedBackground = color.serializeOklch(background);
  // Equal distances keep ramp order.
  const ordered = [...stops].sort((left, right) => Math.abs(left.lightness - requestedL) - Math.abs(right.lightness - requestedL));
  for (const candidate of ordered) {
    const requested = color.deriveSemantic(base, candidate.lightness, min, max);
    if (measureLc(color, requested, background) < targetLc) continue;
    if (emittedLc(color, color.serializeOklch(requested), emittedBackground) < targetLc) continue;
    const mapping = { source: token.source, lightness: candidate.stop };
    const patched = mergeTheme(THEME_DEFAULTS[scheme], pinnedTheme(theme, context, token.token, mapping));
    const report = fit.themeFitReport(patched, scheme, { context: context ?? undefined });
    const fitted = (footer ? report.footerTokens : report.tokens).find((entry) => entry.token === token.token);
    if (fitted.explicit !== "declared" || fitted.adjusted) continue;
    if (emittedLc(color, fitted.resolved, fitted.apca.againstColor) >= fitted.apca.targetLc) return candidate;
  }
  return null;
}

function describeSurface(color, report, scheme, context, trace) {
  const resolved = new Map();
  const tokens = report.tokens.map((token) => {
    const measured = toSrgb(color, token.resolved);
    resolved.set(token.token, measured);
    const derivation = getTokenDerivation(token.token);
    return {
      token: token.token,
      value: token.resolved,
      hex: measured?.hex ?? null,
      origin: origin(token),
      source: token.source,
      lightness: token.lightness,
      derivesFrom: derivation === null ? null : { role: derivation.role, slot: derivation.slot },
      ...(token.adjusted ? {
        adjusted: true,
        contrast: describeTokenContrast(color, token, trace.get(token.token)),
      } : {}),
    };
  });
  const pairs = [];
  const fitted = new Map(report.tokens.map((token) => [token.token, token.apca]));
  for (const [ink, pairing] of Object.entries(TOKEN_PAIRINGS)) {
    const foreground = resolved.get(ink);
    const background = resolved.get(pairing.bg);
    if (foreground === undefined || background === undefined) continue;
    // The target the page was fitted to: the table default unless the theme or this context lowered it.
    const { targetLc, targetFrom } = fitted.get(ink) ?? pairing;
    // A lowered ink still holds the AA ratio of its default tier.
    const required = pairing.targetLc <= LARGE_TEXT_LC ? AA_LARGE_RATIO : AA_TEXT_RATIO;
    const ratio = wcagRatio(foreground.srgb, background.srgb);
    const lc = measureLc(color, foreground.parsed, background.parsed);
    pairs.push({
      token: ink,
      background: pairing.bg,
      ratio: floorTo(ratio, 2),
      required,
      aa: ratio >= required,
      apcaLc: floorTo(lc, 1),
      apcaTarget: targetLc,
      ...(targetFrom === undefined ? {} : { targetFrom }),
      apcaMet: lc >= targetLc,
    });
  }
  const flags = pairs.filter((pair) => !pair.aa).map((pair) => contrastFlag(pair, scheme, context));
  return {
    surface: {
      context,
      tokens,
      pairs,
      pinned: tokens.filter((token) => token.origin !== "compiled").map((token) => token.token),
      componentProperties: report.componentProperties,
    },
    flags,
  };
}

/**
 * The compiled colors of a stored light/dark pair. `scheme` and `context`
 * narrow what is described, never what is validated or compiled: the pair is
 * checked as a whole, as `theme push` checks it.
 *
 * Throws what `theme push` would throw for an incomplete or invalid theme, and
 * a `theme.context_unknown` refusal for a context the theme does not declare.
 */
export async function resolveThemePair(lightTheme, darkTheme, {
  scheme, context, footerContext, deferPassingStops = false,
} = {}) {
  const encoded = validateAndEncodeThemePair(lightTheme, darkTheme);
  const { light, dark } = encoded;
  const themeEngines = await loadThemeEngines();
  const { fit, color } = themeEngines;
  // The stored pair is encoded and parsed back, as theme push's fit lints do, so this is what the page resolves.
  const themes = { light: parseTheme(light) ?? {}, dark: parseTheme(dark) ?? {} };
  const suite = fit.themeFitReportSuite(themes.light, themes.dark);
  const contexts = suite.surfaces.filter((surface) => surface !== fit.ROOT_SURFACE);
  if (context !== undefined && !contexts.includes(context)) {
    throw new SiteAuthoringError(
      "theme.context_unknown",
      contexts.length === 0
        ? `The theme declares no context named '${context}'; it declares none.`
        : `The theme declares no context named '${context}'. Declared: ${contexts.join(", ")}.`,
      { field: "context", alternatives: contexts },
    );
  }

  const details = new WeakMap();
  // The verb checks the preliminary surface against its budget before fitting candidates.
  function enrichSurface(name, surface) {
    const detail = details.get(surface);
    if (detail === undefined) return surface;
    detail.complete ??= {
      ...surface,
      tokens: surface.tokens.map((token) => token.adjusted ? {
        ...token,
        contrast: {
          ...token.contrast,
          passingStop: nearestPassingStop(
            themeEngines, themes[name], detail.effective, detail.stops, name, surface.context, token,
            detail.trace.get(token.token),
          ),
        },
      } : token),
      ...(surface.footerInks ? {
        footerInks: surface.footerInks.map(ink => ink.adjusted ? {
          ...ink,
          passingStop: nearestPassingStop(
            themeEngines, themes[name], detail.effective, detail.stops, name, surface.context, ink,
            detail.footerTrace.get(ink.token), true,
          ),
        } : ink),
      } : {}),
    };
    return detail.complete;
  }

  const schemes = [];
  const flags = [];
  let computeThemeProperties;
  for (const name of THEME_SCHEMES) {
    if (scheme !== undefined && scheme !== name) continue;
    const root = mergeTheme(THEME_DEFAULTS[name], themes[name]);
    const surfaces = [];
    for (const report of suite[name]) {
      if (context !== undefined && report.surface !== context) continue;
      const contextName = report.surface === fit.ROOT_SURFACE ? null : report.surface;
      const footerTokens = footerContext === contextName ? report.footerTokens : undefined;
      const requiresTrace = report.adjustedTokens.length > 0 || footerTokens !== undefined;
      const effective = requiresTrace ? effectiveSurface(root, contextName) : undefined;
      const footerTrace = footerTokens === undefined ? undefined : [];
      if (requiresTrace) computeThemeProperties ??= await loadThemeTraceCompiler();
      const trace = requiresTrace ? traceSurface(computeThemeProperties, effective, name, footerTrace) : new Map();
      const footers = new Map(footerTrace?.map(entry => [entry.token, entry]));
      const described = describeSurface(color, report, name, contextName, trace);
      if (footerTokens !== undefined) {
        described.surface.footerInks = footerTokens.map(token => ({
          token: token.token,
          source: token.source,
          lightness: token.lightness,
          adjusted: token.adjusted,
          ...describeTokenContrast(color, token, footers.get(token.token)),
        }));
      }
      if (requiresTrace) {
        const stops = candidateStops(effective);
        const largestStop = Math.max(passingStopFieldBytes(null), ...stops.map(passingStopFieldBytes));
        details.set(described.surface, {
          effective, trace, stops, footerTrace: footers,
          passingStopBytes: (report.adjustedTokens.length + (footerTokens?.filter(token => token.adjusted).length ?? 0))
            * largestStop,
        });
      }
      surfaces.push(deferPassingStops ? described.surface : enrichSurface(name, described.surface));
      flags.push(...described.flags);
    }
    schemes.push({ scheme: name, surfaces });
  }
  const pairs = schemes.flatMap((entry) => entry.surfaces).flatMap((surface) => surface.pairs);
  return Object.defineProperties({
    contexts,
    schemes,
    flags,
    contrast: {
      pairs: pairs.length,
      belowAa: pairs.filter((pair) => !pair.aa).length,
      belowApca: pairs.filter((pair) => !pair.apcaMet).length,
    },
  }, {
    encoded: { value: encoded },
    enrichSurface: { value: enrichSurface },
    passingStopByteBound: { value: (surface) => details.get(surface)?.passingStopBytes ?? 0 },
  });
}

const TOKEN_ORDER = new Map(SEMANTIC_COLOR_NAMES.map((name, index) => [name, index]));

function pad(value, width) {
  return String(value).padEnd(width);
}

function table(rows) {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => String(row[column]).length)));
  return rows.map((row) => `  ${row.map((cell, column) => pad(cell, widths[column])).join("  ").trimEnd()}`).join("\n");
}

function formatComponentContrast({ apca, adjusted, targetLc }) {
  if (apca === undefined) return "";
  return `Lc ${floorTo(apca.fromLc, 1)} → ${floorTo(apca.toLc, 1)} (target ${targetLc}) on ${apca.against} `
    + `(${apca.againstColor}), ${adjusted ? "adjusted" : "unchanged"}`;
}

/** One ink Espalier fits to a fill property, as the fit report traces it (TR01437). */
function describeInk(ink) {
  return `Lc ${floorTo(ink.fromLc, 1)} → ${floorTo(ink.toLc, 1)} (target ${ink.targetLc}) on this fill `
    + `(${ink.againstColor}), WCAG ${floorTo(ink.wcagRatio, 2)}:1, ${ink.requested === ink.resolved ? "unchanged" : "fitted"} `
    + `to ${ink.resolved}`;
}

/** The label ink, then any further inks fitted to the same fill, such as the current-page breadcrumb ink (TR01476). */
function formatComponentInks({ ink, inks }) {
  const lines = [];
  if (ink !== undefined && ink !== null) lines.push(`Label ink ${describeInk(ink)}`);
  for (const further of inks ?? []) lines.push(`Ink ${further.property.replace(/^--_esp-/u, "")} ${describeInk(further)}`);
  return lines;
}

/** The last column of the pair table: AA first, then whether the APCA target was met and who lowered it. */
function formatPairStatus(pair) {
  if (!pair.aa) {
    return pair.targetFrom === undefined ? "BELOW AA" : `BELOW AA. ${describeLoweredTarget(pair.targetFrom, pair.apcaTarget, pair.required)}`;
  }
  const source = pair.targetFrom === undefined ? "" : ` (target lowered by ${pair.targetFrom})`;
  return pair.apcaMet ? `ok${source}` : `APCA below target${source}`;
}

function displayLc(value, target) {
  const shown = floorTo(value, 1);
  return value < target && shown >= target ? target - 0.1 : shown;
}

function colorLightness(oklch) {
  return oklch.slice("oklch(".length, oklch.indexOf(" "));
}

function formatTokenContrast({ token, contrast }, context) {
  const { requested, resolved, against, targetLc, targetFrom, requestedLc, resolvedLc, passingStop } = contrast;
  const ground = context === null ? against : `${context} ${against}`;
  const renderedLightness = colorLightness(resolved);
  const sentences = [
    `${token} requested L ${colorLightness(requested)} reaches Lc ${displayLc(requestedLc, targetLc)} against ${ground}.`,
    `Target Lc ${targetLc}${targetFrom === undefined ? "" : ` (lowered by ${targetFrom})`}.`,
    `Renders at L ${renderedLightness}.`,
  ];
  if (resolvedLc < targetLc) sentences.push(`Rendered contrast still falls short at Lc ${displayLc(resolvedLc, targetLc)}.`);
  if (passingStop === null) {
    if (resolvedLc >= targetLc) {
      sentences.push(`Try a custom tone at L ${renderedLightness} and rerun theme resolve to verify the pin.`);
    } else {
      sentences.push("No named stop passes.");
    }
  } else if (passingStop !== undefined) sentences.push(`Pin lightness \`${passingStop.stop}\` to pass without a lift.`);
  return sentences.join(" ");
}

function surfaceName(context) {
  return context === null ? "page (root)" : `context ${context}`;
}

export const TEXT_CONTEXT_USAGE = Symbol("theme-resolve.textContextUsage");
export const CONTEXT_USAGE_OMITTED_LINE = "Context usage was omitted from the JSON output.";

function formatContextUsageRow(context, usedBy) {
  const setting = (value) => value === null ? "unknown" : value ? "yes" : "no";
  const { header, footer, listingCards, placeCard, placeVerdict, saveButton, folders, sections, ctas } = usedBy;
  return `  ${context}: header ${setting(header)}, footer ${setting(footer)}, listing cards ${setting(listingCards)}, `
    + `place card ${setting(placeCard)}, place verdict ${setting(placeVerdict)}, save button ${setting(saveButton)}, `
    + `folders ${folders ?? "unknown"}, sections ${sections ?? "unknown"}, calls to action ${ctas ?? "unknown"}`;
}

function contextUsageLines(result) {
  const report = result[TEXT_CONTEXT_USAGE] ?? result.contextUsage;
  if (report === undefined) return result.contextUsageOmitted ? [CONTEXT_USAGE_OMITTED_LINE] : [];
  const { scope, status, contexts, reason, omitted, narrowWith } = report;
  const lines = [`Context usage (${scope}, page evidence ${status}${reason === undefined ? "" : `: ${reason}`})`];
  if (scope === "site") lines.push("Page sources were not read in site mode.");
  if (status === "partial") lines.push("Counts cover the page sources that were read and validated.");
  for (const { context, usedBy } of contexts) {
    lines.push(formatContextUsageRow(context, usedBy));
  }
  if (omitted > 0) {
    lines.push(result.contextUsage === undefined
      ? CONTEXT_USAGE_OMITTED_LINE
      : `${omitted} context usage row(s) omitted from the JSON output.`);
    if (narrowWith !== undefined) lines.push(`Use '${narrowWith}' to request one context.`);
  }
  return lines;
}

function appendComponentProperties(lines, componentProperties) {
  if (componentProperties.length > 0) {
    lines.push("", "Component properties");
    for (const property of componentProperties) {
      const override = property.overridesRoot ? "yes" : "no";
      const contrast = formatComponentContrast(property);
      lines.push(
        `  ${property.name}`,
        `    Authored ${JSON.stringify(property.authored)} → resolved ${property.resolved}. Root override ${override}.`,
      );
      if (contrast !== "") lines.push(`    ${contrast}`);
      for (const ink of formatComponentInks(property)) lines.push(`    ${ink}`);
    }
  }
}

/**
 * The human table for a result. Tokens keep Espalier's own order, so a
 * background and its layers read together; a pinned or inherited value is
 * marked, and a pair under AA says so on its line.
 */
export function formatThemeResolve(result) {
  const lines = [`Compiled colors from the ${result.source === "site" ? "site's" : "workspace"} theme.`];
  if (result.outFile !== undefined) {
    lines.push(`Wrote the complete report (${result.outFile.bytes} bytes) to ${result.outFile.path}.`);
  }
  for (const { scheme, surfaces } of result.schemes) {
    for (const surface of surfaces) {
      lines.push("", `${scheme} · ${surfaceName(surface.context)}`);
      const tokens = [...surface.tokens].sort((left, right) => TOKEN_ORDER.get(left.token) - TOKEN_ORDER.get(right.token));
      lines.push(table([
        ["token", "value", "hex", "from", "static role plan"],
        ...tokens.map((token) => [
          token.token,
          token.value,
          token.hex ?? "-",
          `${token.origin === "compiled" ? "" : `${token.origin.replace("_", " ")}: `}${token.source} @ ${token.lightness}${token.adjusted ? " (adjusted for contrast)" : ""}`,
          token.derivesFrom ? `${token.derivesFrom.role}.${token.derivesFrom.slot}` : "-",
        ]),
      ]));
      const adjusted = tokens.filter((token) => token.contrast !== undefined);
      for (const token of adjusted) lines.push(`  ${formatTokenContrast(token, surface.context)}`);
      for (const ink of surface.footerInks ?? []) {
        lines.push(`  ${formatTokenContrast({ token: "footer " + ink.token, contrast: ink }, surface.context)}`);
        lines.push(`    Requested ${ink.requested}. Rendered ${ink.resolved} at Lc ${displayLc(ink.resolvedLc, ink.targetLc)}.`);
      }
      if (surface.footerLinkOnLayer2) {
        lines.push("  The site-chrome table shows resting footer links on layer2.");
      }
      lines.push("", table([
        ["ink", "on", "ratio", "needs", "apca", ""],
        ...surface.pairs.map((pair) => [
          pair.token,
          pair.background,
          `${pair.ratio}:1`,
          `${pair.required}:1`,
          `Lc ${pair.apcaLc}/${pair.apcaTarget}`,
          formatPairStatus(pair),
        ]),
      ]));
      if (surface.badgePaint?.length) {
        lines.push("", "Tag badges", table([
          ["element/state", "ink", "on", "ratio", "needs", ""],
          ...surface.badgePaint.map(pair => [
            `${pair.element}/${pair.state}`, pair.foreground, pair.background,
            `${pair.ratio.toFixed(2)}:1`, `${pair.required.toFixed(2)}:1`, pair.ratio < pair.required ? (pair.kind === "ring" ? "BELOW AA" : "LOW CONTRAST") : "ok",
          ]),
        ]));
      }
      appendComponentProperties(lines, surface.componentProperties);
    }
  }
  for (const [scheme, entries] of Object.entries(result.chrome ?? {})) {
    for (const entry of entries) {
      if (entry.pairs.length === 0) continue;
      const location = entry.context === null ? "page (root)" : `context ${entry.context}${entry.contextTruncated ? "…" : ""}`;
      lines.push("", `${scheme} · ${entry.role} · ${location}`);
      lines.push(table([
        ["element/state", "ink", "on", "ratio", "needs", ""],
        ...entry.pairs.map((row) => {
          const pair = decodeChromePair(result.chromeCatalog, row);
          return [
            `${pair.element}/${pair.state}`, pair.foreground, pair.background,
            `${pair.ratio.toFixed(2)}:1`, `${pair.required.toFixed(2)}:1`,
            pair.ratio < pair.required ? "BELOW AA" : "ok",
          ];
        }),
      ]));
      lines.push(...chromeLoweredLines(result[TEXT_CHROME_LOWERED] ?? result.flags.items, scheme, entry), ...chromeGroundLines(result.chromeCatalog, entry));
    }
  }
  if (result.statusWarningPaints !== undefined || result.statusWarningPaintsOmitted !== undefined) {
    lines.push("", "Status color warnings");
    const records = withTextUsedIn(result.statusWarningPaints, result[TEXT_USED_IN]);
    for (const warning of new Set((records ?? []).map((record) => record.warning))) {
      lines.push(`  ${warning}`, ...statusPaintLines(records, warning).map((line) => `  ${line}`));
    }
    if (result.statusWarningPaintsOmitted !== undefined) {
      lines.push(`  ${result.statusWarningPaintsOmitted} more status warning(s) have no paint information; run with --json for the count.`);
    }
  }
  if (result.contextUsageSkipped !== undefined) lines.push("", ...notCountedLine(result.contextUsageSkipped));
  const usage = contextUsageLines(result);
  if (usage.length > 0) lines.push("", ...usage);
  if (result.chromeUnavailable) lines.push("", CHROME_UNAVAILABLE_MESSAGE);
  if (result.chromeNavigationUnavailable) lines.push("", CHROME_NAVIGATION_UNAVAILABLE_MESSAGE);
  if (result.skippedNavigationLinks !== undefined) lines.push("", describeSkippedLinks(result.skippedNavigationLinks));
  const { belowAa, pairs } = result.contrast;
  const measured = result.chromeUnavailable ? " measured" : "";
  const codes = [...new Set(result.flags.items.map((flag) => flag.code))];
  const flags = codes.length > 0 ? ` (flags: ${codes.join(", ")})` : "";
  lines.push("", belowAa === 0
    ? `All ${pairs}${measured} pairs meet WCAG AA.`
    : `${belowAa} of ${pairs}${measured} pairs are below WCAG AA${flags}.`);
  if (result.paintCatalog !== undefined) {
    lines.push("", "What selected tokens paint", ...formatTokenPaints(result.tokens, result.paintCatalog));
  }
  if (result.omittedTokens?.length > 0) {
    lines.push("", `Paint details omitted for ${result.omittedTokens.join(", ")}. See '${result.omittedTokensHelp}'.`);
  }
  if (result.omittedSurfaces !== undefined) {
    const { items, count, oversizedCount = 0, retryRootSchemes = [], truncated } = result.omittedSurfaces;
    const oversizedLabel = "too large under the narrowest selectors";
    lines.push("", `Omitted surfaces (${count} total, ${oversizedCount} ${oversizedLabel})`);
    for (const { scheme, context, reason } of items) {
      const note = reason === "surface_too_large" ? ` [${oversizedLabel}]` : "";
      lines.push(`  ${scheme} · ${surfaceName(context)}${note}`);
    }
    if (truncated) lines.push("  Additional omitted surfaces exceed the name list budget.");
    for (const scheme of retryRootSchemes) {
      lines.push(`Use --scheme ${scheme} to view the omitted ${scheme} root page.`);
    }
    if (retryRootSchemes.length > 0) lines.push("A root retry keeps its scheme's named contexts and chrome.");
    if (count > oversizedCount + retryRootSchemes.length) {
      lines.push("Use --scheme and --context to view named contexts that fit when selected.");
      lines.push("Read full names under lightTheme.contexts or darkTheme.contexts in settings/taproot-styles.json.");
      if (result.source === "site") {
        lines.push("Run taproot-site pull in a separate workspace for the same site to preserve local edits.");
      }
    }
    if (oversizedCount > 0) lines.push("Shorten long component property values or context names to view oversized surfaces.");
  }
  return `${lines.join("\n")}\n`;
}
