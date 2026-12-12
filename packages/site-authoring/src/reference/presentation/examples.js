import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME, mergeTheme } from "@taprootio/espalier/shared/theme";
import { computeThemeProperties } from "@taprootio/espalier/shared/theme-properties";

import { parseFooterArtwork } from "../../_shared/footer-artwork.js";
import { FOOTER_EXAMPLE, validateFooterDocument } from "../../footer-contract.js";
import { validateAndLintThemePair } from "../../theme-validation.js";
import { FOOTER_STYLES_EXAMPLE } from "./footer.js";
import { THEME_EXAMPLE } from "./theme.js";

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
