import assert from "node:assert/strict";
import test from "node:test";

import { ctaArtworkWarnings } from "../src/cta-artwork-warnings.js";
import { loadThemeEngines } from "../src/theme-resolve.js";

const image = { imageId: "11111111-1111-4111-8111-111111111111", src: "", urls: [] };

function page(decoration, data = {}, context) {
  const cta = {
    type: "componentBlock",
    attrs: {
      componentType: "cta",
      componentData: JSON.stringify({ heading: "Launch", decoration: { image, ...decoration }, ...data }),
    },
  };
  return {
    file: "pages/launch.md",
    document: {
      type: "doc",
      content: [context ? { type: "section", attrs: { context }, content: [cta] } : cta],
    },
  };
}

test("contrast evidence follows the surrounding panel context and ignores the art in a filled button pair", async () => {
  const { color } = await loadThemeEngines();
  const surface = (name, background, ink) => ({
    surface: name,
    tokens: Object.entries({
      background, headings: ink, link: ink, actionText: "#ffffff", actionBackground: "#161616",
    }).map(([token, resolved]) => ({ token, resolved })),
    componentProperties: [],
  });
  const fixture = async () => ({
    color,
    fit: {
      ROOT_SURFACE: ":root",
      themeFitReportSuite: () => ({
        light: [surface(":root", "#ffffff", "#000000"), surface("inverted", "#111111", "#888888")],
        dark: [surface(":root", "#111111", "#ffffff"), surface("inverted", "#ffffff", "#000000")],
      }),
    },
  });
  const styles = { lightTheme: {}, darkTheme: {} };
  const action = { buttonText: "Go", buttonUrl: "/go" };
  const solid = page({ opacity: 0.5, artScrim: 0.5 }, action, "inverted");
  const outline = page({ opacity: 0.5, artScrim: 0.5 }, { ...action, buttonStyle: "outline" }, "inverted");
  const solidResult = await ctaArtworkWarnings([solid], styles, undefined, fixture);
  const outlineResult = await ctaArtworkWarnings([outline], styles, undefined, fixture);

  assert.deepEqual(solidResult.ctaArtworkWarnings.items.map((item) => [item.scheme, item.context]), [["light", "inverted"]]);
  assert.match(solidResult.ctaArtworkWarnings.items[0].message, /heading could fall below WCAG AA/u);
  assert.ok(outlineResult.ctaArtworkWarnings.items.some((item) => /outline button label/u.test(item.message)));
  assert.ok(!outlineResult.ctaArtworkWarnings.items.some((item) => item.scheme === "dark"));
  assert.deepEqual(await ctaArtworkWarnings([page({ opacity: 0.5, artScrim: 1 }, action)], styles, undefined, fixture), {});
});

test("contrast includes equal-luminance paint and reports missing theme or context evidence", async () => {
  const { color } = await loadThemeEngines();
  const room = {
    surface: ":root",
    tokens: [{ token: "background", resolved: "#ffffff" }, { token: "headings", resolved: "#757575" }],
    componentProperties: [],
  };
  const fit = { ROOT_SURFACE: ":root", themeFitReportSuite: () => ({ light: [room], dark: [room] }) };
  const styles = { lightTheme: {}, darkTheme: {} };
  const fixture = async () => ({ color, fit });
  for (const choices of [{ artScrim: 0 }, { artScrim: 1, scrimEnabled: false }]) {
    const exposed = await ctaArtworkWarnings([page({ opacity: 1, ...choices })], styles, undefined, fixture);
    assert.equal(exposed.ctaArtworkWarnings.total, 2);
    assert.ok(exposed.ctaArtworkWarnings.items.every((item) => item.code === "cta.artwork_contrast_below_aa"));
  }
  assert.deepEqual(
    await ctaArtworkWarnings([page({ opacity: 1, artScrim: 1, scrimEnabled: true })], styles, undefined, fixture),
    {},
  );

  const missing = await ctaArtworkWarnings([page({}, {}, "missing")], styles, undefined, fixture);
  const noTheme = await ctaArtworkWarnings([page({})]);
  for (const result of [missing, noTheme]) {
    assert.deepEqual(result.ctaArtworkWarnings.items.map((item) => item.scheme), ["light", "dark"]);
    assert.ok(result.ctaArtworkWarnings.items.every((item) => item.code === "cta.artwork_contrast_unavailable"));
  }
});

test("danger button evidence does not use the generic danger pair or replace the heading check", async () => {
  const { color } = await loadThemeEngines();
  const surface = {
    surface: ":root",
    tokens: Object.entries({
      background: "#ffffff", headings: "#757575", danger: "#000000", dangerText: "#ffffff",
    }).map(([token, resolved]) => ({ token, resolved })),
    componentProperties: [],
  };
  const fit = { ROOT_SURFACE: ":root", themeFitReportSuite: () => ({ light: [surface], dark: [surface] }) };
  const decorated = page({ opacity: 1, artScrim: 0 }, { buttonText: "Delete", buttonUrl: "/delete", variant: "danger" });
  const { ctaArtworkWarnings: warnings } = await ctaArtworkWarnings(
    [decorated], { lightTheme: {}, darkTheme: {} }, undefined, async () => ({ color, fit }),
  );
  for (const scheme of ["light", "dark"]) {
    const rows = warnings.items.filter((item) => item.scheme === scheme);
    assert.deepEqual(rows.map((item) => item.code), ["cta.artwork_contrast_below_aa", "cta.artwork_contrast_unavailable"]);
    assert.match(rows[0].message, /heading could fall below WCAG AA/u);
    assert.match(rows[1].message, /filled danger button label colors are unavailable/u);
  }
});
