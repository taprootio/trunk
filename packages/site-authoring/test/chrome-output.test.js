import assert from "node:assert/strict";
import test from "node:test";

import { describePaintDerivation } from "@taprootio/espalier/shared/theme";

import { resolveBrandColors, resolveBrandColorToken, resolveFooterBrandColors } from "../src/brand-color.js";
import { chromeFeatures, standaloneFooterActionEntries } from "../src/chrome-features.js";
import { decodeChromeGround, decodeChromePair, displayChromeContext, indexChromePaint } from "../src/chrome-output.js";
import taprootCatalog from "../src/chrome-paint-catalog-taproot.json" with { type: "json" };
import { loadEspalierShared } from "../src/espalier-shared.js";
import { CHROME_BYTE_BUDGET } from "../src/verbs/theme-resolve.js";

const SCHEMES = ["light", "dark"];
// Taproot's footer action styles never render an outline button, so no chrome selection reaches these rows.
const UNREACHABLE_FLAGS = ["footerActionOutline"];
// The themed paint flags come from the theme's own properties, so the budget runs once with them and once without.
const THEMED = { componentProperties: { "--esp-button-focus-color": "--esp-color-text", "--esp-footer-heading-background": "--esp-color-layer-3" } };
// ESP0289: a theme that draws both header controls as bare icons. The paint compiler turns these properties into the
// themeTogglePlain and burgerPlain flags itself, so the witness runs once framed and once plain.
const TOGGLE_PLAIN = { componentProperties: { "--esp-header-theme-toggle-style": "plain" } };
const MENU_PLAIN = { componentProperties: { "--esp-header-menu-button-style": "plain" } };
const PLAIN_CONTROLS = { componentProperties: { ...TOGGLE_PLAIN.componentProperties, ...MENU_PLAIN.componentProperties } };
const CONTROL_STYLES = [undefined, PLAIN_CONTROLS, TOGGLE_PLAIN, MENU_PLAIN];
// TR01485 F8: each scheme's controls are plain or framed on their own, so the witness also swaps which control is plain
// between the two schemes. Each row is [light, dark].
const CONTROL_SCHEMES = [[undefined, undefined], [PLAIN_CONTROLS, PLAIN_CONTROLS], [TOGGLE_PLAIN, MENU_PLAIN], [MENU_PLAIN, TOGGLE_PLAIN]];
// The longest measured ground Espalier can format: three unrounded components in their exponent form and a long alpha.
// Every row gets its own, since a color is written once and only distinct ones cost bytes; `serial` makes them distinct.
const worstGround = (serial) => {
  const component = `1.23456789012${String(serial).padStart(5, "0")}e-17`;
  return `color(srgb ${component} ${component} ${component} / 0.9999999999999999)`;
};

test("indexes only selected paint identities and retains order, requirements and the raw AA outcome", () => {
  const text = { element: "brand-text", foreground: "headings", background: "layer2", state: "rest", kind: "text" };
  const ring = { element: "brand-link", foreground: "link", background: "layer2", state: "focus", kind: "ring" };
  const entries = { dark: [{ role: "footer", context: null, pairs: [
    { ...text, ratio: 4.5 - 1e-12, required: 4.5 },
    { ...ring, ratio: 3 - 1e-12, required: 3 },
    { ...text, ratio: 4.5, required: 4.5 },
    { ...ring, ratio: 3.019, required: 3 },
  ] }] };

  const { chrome, chromeCatalog } = JSON.parse(JSON.stringify(indexChromePaint(entries)));
  assert.deepEqual(chromeCatalog, {
    elements: ["brand-link", "brand-text"],
    colors: ["headings", "layer2", "link"],
    states: ["focus", "rest"],
    kinds: ["ring", "text"],
    pairs: [[0, 2, 1, 0, 0], [1, 0, 1, 1, 1]],
  });
  assert.deepEqual(chrome, { dark: [{ role: "footer", context: null, pairs: [
    [1, 4.49, 4.5], [0, 2.99, 3], [1, 4.5, 4.5], [0, 3.01, 3],
  ] }] });
  assert.deepEqual(chrome.dark[0].pairs.map((row) => decodeChromePair(chromeCatalog, row)), [
    { ...text, ratio: 4.49, required: 4.5 },
    { ...ring, ratio: 2.99, required: 3 },
    { ...text, ratio: 4.5, required: 4.5 },
    { ...ring, ratio: 3.01, required: 3 },
  ]);
  assert.deepEqual(indexChromePaint({ light: [] }), {
    chrome: { light: [] },
    chromeCatalog: { elements: [], colors: [], states: [], kinds: [], pairs: [] },
  });
});

test("a derived ground keeps its measured color on its row and its explanation once in the catalog (TR01485 F8)", () => {
  const token = { element: "brand-text", foreground: "headings", background: "layer2", state: "rest", kind: "text" };
  const ring = { element: "theme-toggle", foreground: "header-button-ink", background: "header-button-ring-ground", state: "focus", kind: "ring" };
  const light = "color(srgb 0.1 0.2 0.3 / 1)";
  const dark = "color(srgb 0.9 0.8 0.7 / 1)";
  const entries = {
    light: [{ role: "header", context: null, pairs: [
      { ...token, ratio: 7, required: 4.5, groundColor: "color(srgb 1 1 1 / 1)" },
      { ...ring, ratio: 2.5, required: 3, groundColor: light },
      { ...ring, element: "search-button", ratio: 2.5, required: 3, groundColor: light },
    ] }],
    dark: [{ role: "header", context: null, pairs: [
      { ...ring, ratio: 3.5, required: 3, groundColor: dark },
      { ...ring, element: "burger", ratio: 3.5, required: 3 },
    ] }],
  };

  const { chrome, chromeCatalog } = JSON.parse(JSON.stringify(indexChromePaint(entries)));
  // Only a ground Espalier describes is explained; a token ground carries no color even when one was measured.
  assert.deepEqual(chromeCatalog.derivations, { "header-button-ring-ground": describePaintDerivation("header-button-ring-ground") });
  // Each distinct color is written once, sorted, and a row names it by index, so two rows on one color share it.
  assert.deepEqual(chromeCatalog.groundColors, [light, dark]);
  assert.deepEqual(chrome.light[0].grounds, { 1: 0, 2: 0 });
  assert.deepEqual(chrome.dark[0].grounds, { 0: 1 });
  // The row stays a three-value tuple, and one identity shares its row index across schemes with a different color each.
  assert.ok(Object.values(chrome).flat().every((card) => card.pairs.every((row) => row.length === 3)));
  assert.equal(chrome.light[0].pairs[1][0], chrome.dark[0].pairs[0][0]);
  assert.deepEqual(decodeChromeGround(chromeCatalog, chrome.light[0], 1), {
    derivation: "header-button-ring-ground",
    explanation: describePaintDerivation("header-button-ring-ground"),
    color: light,
  });
  assert.equal(decodeChromeGround(chromeCatalog, chrome.light[0], 2).color, light);
  assert.equal(decodeChromeGround(chromeCatalog, chrome.dark[0], 0).color, dark);
  assert.equal(decodeChromeGround(chromeCatalog, chrome.light[0], 0), undefined);
  assert.equal(decodeChromeGround(chromeCatalog, chrome.dark[0], 1), undefined);
  // With no derived ground measured, neither the list nor the explanations appear.
  assert.equal(indexChromePaint({ light: [{ role: "header", context: null, pairs: [{ ...token, ratio: 7, required: 4.5, groundColor: light }] }] })
    .chromeCatalog.groundColors, undefined);
});

test("labels a truncated context without changing root or names that fit", () => {
  const name = "x".repeat(128);
  assert.deepEqual(displayChromeContext(null), { context: null });
  assert.deepEqual(displayChromeContext(name), { context: name });
  assert.deepEqual(displayChromeContext(`${name}-a`), { context: name, contextTruncated: true, contextLength: 130 });
});

function maximalNavigation() {
  let nextId = 0;
  const id = () => `a885f264-5717-4562-b3fc-${String(++nextId).padStart(12, "0")}`;
  const group = (children) => ({ id: id(), kind: "NAV_ITEM_KIND_GROUP_HEADER", children });
  const page = (path, appearance) => ({ id: id(), resourceId: id(), kind: "NAV_ITEM_KIND_PAGE", url: path, appearance });
  const external = (path, appearance) => ({
    id: id(), kind: "NAV_ITEM_KIND_EXTERNAL_URL", url: `https://example.test/${path}`, externalUrl: `https://example.test/${path}`, appearance,
  });
  const button = "NAV_ITEM_APPEARANCE_BUTTON";
  const leaves = (depth) => [page(`/published-${depth}`), page(""), external(`external-${depth}`),
    page(`/page-button-${depth}`, button), external(`external-button-${depth}`, button)];
  return [...leaves("top"), group([...leaves("nested"), group([page("/deep")])])];
}

const MAXIMAL_FOOTER = {
  enabled: true,
  asideBodyContent: { paragraphs: [{ runs: [{ text: "Footer copy" }] }] },
  linkColumns: [{ groups: [{ heading: "Read more", links: [{ label: "Guide", externalUrl: "https://example.test/guide" }] }] }],
  socialLinks: [{ platform: "instagram", url: "https://www.instagram.com/taprootwitness" }],
};

function optionalBrandSettings() {
  // The three slots may be authored independently. Values change the measured ratio, while
  // their presence chooses between the catalog's brand-color identifier and headings fallback.
  return [false, true].flatMap((useLight) => [false, true].flatMap((useDark) => [false, true].map((useGeneric) => ({
    lightBrandColor: useLight ? "#123456" : "",
    darkBrandColor: useDark ? "--esp-color-text" : "",
    brandColor: useGeneric ? "--esp-color-primary" : "",
  }))));
}

test("bounds every reachable selection of the released and Taproot paint catalogs", async () => {
  const [
    { PAINT_CATALOG, PAINT_FLAG_DERIVERS, enabledPaintEntries }, { resolveConfiguredBrandColor }, { firstPaintByIdentity }, { paintRequiredRatio },
  ] = await Promise.all(["paint-catalog.js", "configured-brand-color.js", "paint-identity.js", "paint-color.js"].map(loadEspalierShared));
  const extras = { footer: [...taprootCatalog.footer, ...standaloneFooterActionEntries(PAINT_CATALOG.footer)] };
  // The compiler appends the flags its derivers read from the surface's compiled theme values, then selects entries.
  const withCompilerFlags = (facts, scheme, theme) => ({
    ...facts,
    flags: [...facts.flags, ...PAINT_FLAG_DERIVERS.flatMap((derive) => derive({
      scheme,
      context: null,
      readProperty: (name) => theme?.componentProperties?.[name],
      readColor: () => undefined,
    }))],
  });
  assert.deepEqual(withCompilerFlags({ flags: [] }, "light", PLAIN_CONTROLS).flags.toSorted(), ["burgerPlain", "themeTogglePlain"]);
  assert.deepEqual(withCompilerFlags({ flags: [] }, "light", TOGGLE_PLAIN).flags, ["themeTogglePlain"]);
  assert.deepEqual(withCompilerFlags({ flags: [] }, "light", MENU_PLAIN).flags, ["burgerPlain"]);
  assert.deepEqual(withCompilerFlags({ flags: [] }, "light", THEMED).flags, []);
  const maximalFacts = { header: [], footer: [] };
  const contextName = "budget-".repeat(30);
  const navItems = maximalNavigation();
  let maxBytes = 0;
  let sawGround = false;
  for (const navDrawerStyle of ["full-screen", "panel"]) {
    for (const footer of ["embedded", "standalone", "off"]) {
      for (const headerColors of optionalBrandSettings()) {
        const headerBrand = resolveBrandColors(headerColors, resolveBrandColorToken);
        const footerBrand = resolveFooterBrandColors(headerBrand);
        const colors = { header: headerBrand, footer: footerBrand };
        const hasConfiguredBrand = Object.values(headerColors).some(Boolean);
        for (const [brand, themed, controls] of ["text", "light-only", "dark-only"].flatMap(name =>
          [[name, false], [name, true]]).flatMap(row => CONTROL_SCHEMES.map((schemes) => [...row, schemes]))) {
          const features = chromeFeatures({
            themes: themed ? { light: THEMED, dark: THEMED } : undefined,
            headerSettings: {
              navDrawerStyle, navMenuDisplay: "auto", headerLayout: "standard", headerPosition: "fixed",
              headerHeightMultiplier: "3.0", headerMinHeightMultiplier: "1.0", brandText: "Budget witness", showThemeToggle: true,
            },
            footerSettings: footer === "embedded" ? { ...MAXIMAL_FOOTER, showBrandText: brand === "text" } : { enabled: false },
            navItems,
            logoPairs: { footer: {
              light: { url: brand === "light-only" ? "https://example.test/light.png" : "" },
              dark: { url: brand === "dark-only" ? "https://example.test/dark.png" : "" },
            } },
            searchEnabled: true, hasIconSprite: true, nameReportEnabled: footer !== "off",
          });
          if (!hasConfiguredBrand && brand === "text" && controls === CONTROL_SCHEMES[0]) {
            for (const [role, facts] of Object.entries(features)) {
              maximalFacts[role].push(...CONTROL_STYLES.map((style) => withCompilerFlags(facts.light, "light", style)));
            }
          }
          let serial = 0;
          const entries = Object.fromEntries(SCHEMES.map((scheme, schemeIndex) => [scheme, Object.entries(features).map(([role, facts]) => {
            const brandColor = resolveConfiguredBrandColor(colors[role][scheme], colors[role].generic);
            assert.equal(Boolean(brandColor), hasConfiguredBrand, "header and footer use the same configured-brand fallback");
            const selected = withCompilerFlags(facts[scheme], scheme, controls[schemeIndex]);
            const builtIn = enabledPaintEntries(role, selected, PAINT_CATALOG, { brandColor });
            const extension = enabledPaintEntries(role, selected, extras, { brandColor });
            // Ratios are within 1..21 and floored to two decimal places. 20.99 fills all five bytes. Every pair carries its
            // own longest ground, and the index keeps it only on the rows whose ground Espalier explains.
            const pairs = [...firstPaintByIdentity([...builtIn, ...extension]).values()]
              .map((pair) => ({ ...pair, ratio: 20.99, required: paintRequiredRatio(pair.kind), groundColor: worstGround(serial += 1) }));
            if (role === "footer" && footer === "embedded") {
              assert.equal(pairs.some(({ element }) => element === "brand-link"), brand === "text" || brand === `${scheme}-only`);
            }
            return { role, context: role === "footer" && footer === "standalone" ? null : contextName, pairs };
          })]));
          const payload = indexChromePaint(entries);
          for (const cards of Object.values(payload.chrome)) {
            for (const card of cards) {
              // Accepted names have ASCII prefixes. Use the largest safe-integer width for their original length.
              if (card.contextTruncated) card.contextLength = Number.MAX_SAFE_INTEGER;
            }
          }
          sawGround ||= Object.values(payload.chrome).flat().some((card) => card.grounds !== undefined);
          maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(payload)));
        }
      }
    }
  }

  assert.ok(sawGround, "the witness reaches a derived ground, so its measured colors are inside the byte count");

  // Gates only add pairs. Check every catalog row against the maximal settings, with the three
  // explicit render exclusions. Drawer-only, missing navigation or roles, disabled controls,
  // other brand visibility and filtered schemes/contexts all remove rows from these cases.
  for (const catalog of [PAINT_CATALOG, extras]) {
    for (const [role, entries] of Object.entries(catalog)) {
      for (const entry of entries) {
        const unreachable = entry.navigation?.icon === true
          || (entry.navigation?.kind === "group" && entry.navigation.canBeCurrent === true)
          || entry.flags.includes("footerActionIcon")
          || entry.flags.some((flag) => UNREACHABLE_FLAGS.includes(flag));
        const covered = maximalFacts[role].some((facts) => enabledPaintEntries(role, facts, { [role]: [entry] }).length > 0);
        assert.equal(covered, !unreachable, `${entry.element}/${entry.state} gates: ${entry.flags.join(", ")}`);
      }
    }
  }
  // Deleting rows can only remove dictionary strings and identities. Since each dictionary is
  // sorted, surviving indexes can only decrease in value and digit count, even after reordering.
  // This covers both the card indexes and the individual field indexes in catalog pair tuples.
  const reserve = Math.ceil((maxBytes + 1) * 1.25 / 1024) * 1024;
  assert.equal(reserve, CHROME_BYTE_BUDGET, `${maxBytes} chrome bytes before margin and the outer JSON separator`);
});

test("theme paint flags follow the property in the surface's own context and scheme", () => {
  const flagsOf = (features, role, scheme) => features[role][scheme].flags;
  const features = chromeFeatures({
    headerSettings: { context: "raised" },
    footerSettings: { ...MAXIMAL_FOOTER, context: "inverted" },
    themes: {
      light: {
        contexts: {
          raised: { componentProperties: { "--esp-button-focus-color": "--esp-color-text" } },
          inverted: { componentProperties: { "--esp-footer-heading-background": "--esp-color-layer-3" } },
        },
      },
      dark: { componentProperties: { "--esp-button-focus-color": "--esp-color-text" } },
    },
  });
  assert.ok(flagsOf(features, "header", "light").includes("buttonFocusOutline"));
  assert.ok(!flagsOf(features, "footer", "light").includes("buttonFocusOutline"));
  const footer = flagsOf(features, "footer", "light");
  assert.ok(footer.includes("footerHeadingFill") && !footer.includes("footerHeadings"));
  assert.ok(flagsOf(features, "header", "dark").includes("buttonFocusOutline"));
  assert.ok(flagsOf(features, "footer", "dark").includes("footerHeadings"));
  assert.ok(!flagsOf(features, "footer", "dark").includes("footerHeadingFill"));
});

test("theme paint flags accept the { source, lightness } object form and refuse an empty source", () => {
  const object = { source: "--esp-color-text", lightness: 10 };
  const on = chromeFeatures({
    headerSettings: {},
    footerSettings: { ...MAXIMAL_FOOTER },
    themes: { light: { componentProperties: { "--esp-button-focus-color": object, "--esp-footer-heading-background": object } } },
  });
  assert.ok(on.header.light.flags.includes("buttonFocusOutline"));
  assert.ok(on.footer.light.flags.includes("footerHeadingFill"));
  const off = chromeFeatures({
    headerSettings: {},
    footerSettings: { ...MAXIMAL_FOOTER },
    themes: { light: { componentProperties: { "--esp-button-focus-color": { source: "" }, "--esp-footer-heading-background": 3 } } },
  });
  assert.ok(!off.header.light.flags.includes("buttonFocusOutline"));
  assert.ok(!off.footer.light.flags.includes("footerHeadingFill"));
});
