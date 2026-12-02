import { AA_NON_TEXT_RATIO, AA_TEXT_RATIO, wcagRatio } from "@taprootio/espalier/shared/theme";
import { CTA_BUTTON_STYLE_DEFAULT, resolveButtonStyle } from "./content/button-styles.js";
import { effectiveCtaArtScrim, normalizeCtaDecoration } from "./content/cta-decoration-paint.js";
import { namedContext } from "./content/free-form-sections.js";
import { boundedByBytes } from "./session.js";
import { SITE_FINDINGS_MAX_BYTES } from "./site-check-findings.js";
import { loadThemeEngines } from "./theme-resolve.js";
import { contentDocuments } from "./typed-pages.js";

const BLACK = { r: 0, g: 0, b: 0 };
const OUTLINE_FILL = "--esp-button-outline-background";
const OUTLINE_BORDER = "--esp-button-outline-border-color";

function luminance(color) {
  return (wcagRatio(color, BLACK) - 1) * 0.05;
}

function possibleContrast(ink, background, exposed) {
  const blend = (end) => Object.fromEntries(
    Object.entries(background).map(([key, channel]) => [key, channel * (1 - exposed) + end * exposed]),
  );
  const inkLuminance = luminance(ink);
  const dark = blend(0);
  const light = blend(1);
  return inkLuminance >= luminance(dark) && inkLuminance <= luminance(light)
    ? 1
    : Math.min(wcagRatio(ink, dark), wcagRatio(ink, light));
}

function readArtwork(page) {
  const art = [];
  for (const { doc, path } of contentDocuments(page.document)) {
    const pending = [{ node: doc, path, context: undefined }];
    while (pending.length > 0) {
      const current = pending.pop();
      const { node } = current;
      const context = namedContext(node)?.context || current.context;
      if (node?.type === "componentBlock" && node.attrs?.componentType === "cta") {
        try {
          const data = JSON.parse(node.attrs.componentData);
          const { decoration } = normalizeCtaDecoration(data?.decoration);
          const key = page.reusableCtaKeys?.get(current.path);
          if (decoration || key !== undefined) {
            art.push({
              page,
              path: current.path + (key === undefined ? "/attrs/componentData/decoration" : "/attrs/componentData/reusableKey"),
              context,
              data,
              decoration,
              key,
            });
          }
        } catch {
          // Document validation reports malformed component data.
        }
      }
      for (let index = (node?.content?.length ?? 0) - 1; index >= 0; index -= 1) {
        pending.push({ node: node.content[index], path: `${current.path}/content/${index}`, context });
      }
    }
  }
  return art;
}

function componentChecks(data, surface) {
  const token = (name) => surface.tokens.find((entry) => entry.token === name)?.resolved;
  const prop = (name) => surface.componentProperties.find((entry) => entry.name === name);
  const panel = token("background");
  const checks = [];
  const add = (content, ink, ground = panel, minimum = AA_TEXT_RATIO, exposed = true) => {
    checks.push({ content, ink, ground, minimum, exposed });
  };
  if (data.heading?.trim()) add("heading", token("headings"));
  if (data.description?.trim()) add("description", token("text"));
  if (data.buttonText?.trim() && data.buttonUrl?.trim()) {
    const style = resolveButtonStyle(data.buttonStyle, CTA_BUTTON_STYLE_DEFAULT);
    if (style === "outline") {
      const fill = prop(OUTLINE_FILL);
      const ink = fill?.ink?.resolved ?? token("link");
      add("outline button label", ink, fill?.resolved ?? panel, AA_TEXT_RATIO, !fill);
      add("outline button border", prop(OUTLINE_BORDER)?.resolved ?? ink, panel, AA_NON_TEXT_RATIO);
    } else if (style === "text") {
      add("button label", token("text"));
    } else if (data.variant === "danger") {
      // Espalier recomputes the scoped action colors for the intent on the button.
      // The public theme fit report does not expose that pair.
      checks.push({ content: "filled danger button label" });
    } else {
      // A filled action carries its own contrast pair above the artwork.
      add("filled button label", token("actionText"), token("actionBackground"), AA_TEXT_RATIO, false);
    }
  }
  return checks;
}

function srgb(color, css) {
  if (css === undefined) return undefined;
  const parsed = color.parseCssColor(css);
  if (parsed === null) return undefined;
  const mapped = color.oklchToSRGB(color.gamutMapToSRGB(parsed));
  return { r: color.clampChannel(mapped.r), g: color.clampChannel(mapped.g), b: color.clampChannel(mapped.b) };
}

export async function ctaContrastFindings(ctas, styles, loadEngines = loadThemeEngines) {
  if (ctas.length === 0) return [];
  let suite;
  let engines;
  if (styles?.lightTheme && styles?.darkTheme) {
    try {
      engines = await loadEngines();
      suite = engines.fit.themeFitReportSuite(styles.lightTheme, styles.darkTheme);
    } catch {
      // Report unavailable paint evidence below, the same as missing theme files.
    }
  }

  const items = [];
  function warn({ file, path, context, key }, scheme, code, message) {
    items.push({ file, path, scheme, ...(context ? { context } : {}), ...(key === undefined ? {} : { key }), code, message });
  }
  for (const cta of ctas) {
    const exposure = cta.decoration === undefined ? 0 : cta.decoration.opacity * (1 - effectiveCtaArtScrim(cta.decoration));
    for (const scheme of ["light", "dark"]) {
      const surface = suite?.[scheme].find((entry) => entry.surface === (cta.context || engines.fit.ROOT_SURFACE));
      if (!surface) {
        warn(cta, scheme, "unavailable", "The effective panel colors are unavailable; check the CTA's copy and button in this scheme.");
        continue;
      }
      for (const check of componentChecks(cta.data, surface)) {
        const ink = srgb(engines.color, check.ink);
        const ground = srgb(engines.color, check.ground);
        if (!ink || !ground) {
          warn(cta, scheme, "unavailable", `The ${check.content} colors are unavailable in this scheme.`);
          continue;
        }
        const ratio = possibleContrast(ink, ground, check.exposed ? exposure : 0);
        if (ratio < check.minimum) {
          const detail = check.exposed && exposure > 0
            ? "could fall below WCAG AA over the artwork. Strengthen the scrim, lower the opacity, or change the theme colors."
            : "falls below WCAG AA. Adjust the theme colors.";
          warn(cta, scheme, "below_aa", `The CTA ${check.content} ${detail}`);
        }
      }
    }
  }
  return items;
}

/** Reports possible low contrast without reading an image or requiring credentials. */
export async function ctaArtworkWarnings(planned, styles, onProgress = () => {}, loadEngines = loadThemeEngines) {
  const artwork = (planned ?? []).flatMap((page) => page.document ? readArtwork(page) : []);
  if (artwork.length === 0) return {};
  const items = (await ctaContrastFindings(artwork.map(({ page, ...cta }) => ({ ...cta, file: page.file })), styles, loadEngines))
    .map(({ code, ...finding }) => ({ ...finding, code: `cta.${finding.key === undefined ? "artwork" : "workspace"}_contrast_${code}` }));
  for (const item of items.slice(0, 20)) onProgress(`Warning: ${item.file} ${item.path} (${item.scheme}). ${item.message}`);
  const reported = boundedByBytes(items, SITE_FINDINGS_MAX_BYTES);
  return items.length === 0 ? {} : {
    ctaArtworkWarnings: {
      total: items.length,
      items: reported.items,
      ...(reported.truncated ? { truncated: true } : {}),
    },
  };
}
