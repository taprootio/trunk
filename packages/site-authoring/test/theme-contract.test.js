import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { encodeTheme, parseTheme } from "@taprootio/espalier/shared/theme";


import { LIMITS } from "../src/constants.js";
import { projectFooterSettingsForWorkspace } from "../src/footer-contract.js";
import { computeFooterContentHash, computeFooterDraftHash } from "../src/footer-draft-hash.js";
import { FOOTER_DRAFT_VERSION } from "../src/_shared/footer-content.js";
import { projectSettingsGroup, SETTINGS_GROUPS, SETTINGS_TYPE_TAPROOT_STYLES } from "../src/settings-catalog.js";

import footerDraftVectors from "./fixtures/_shared/footer-draft-vectors.json" with { type: "json" };
import {
  isSupportedAppearanceColor,
  MAXIMUM_THEME_OPEN_MAP_ENTRIES,
  MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
  MAXIMUM_THEME_WARNINGS,
  MAXIMUM_THEME_WARNING_SCALARS,
  REQUIRED_THEME_PROPERTIES,
  REQUIRED_THEME_PATHS,
  fitLintWarnings,
  inertMappingWarnings,
  validateAndEncodeThemePair,
  validateAndLintThemePair,
  withChromeWarnings,
} from "../src/theme-validation.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

// The package's copy of the seeded default theme, pinned byte-for-byte to the
// canonical shared artifact by renderer-parity.test.js.
const DEFAULT_THEME_URL = new URL("./fixtures/default-site-theme.json", import.meta.url);
const DEFAULT_THEME_SOURCE_PATH = monorepoPath("api", "src", "Taproot.Domain", "Styling", "DefaultSiteTheme.cs");

function csharpStringArray(source, name) {
  const block = new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`, "u").exec(source)?.[1];
  assert.ok(block, `DefaultSiteTheme.${name} must remain discoverable`);
  return [...block.matchAll(/"([A-Za-z][A-Za-z0-9.]*)"/gu)].map((match) => match[1]);
}

test("the CLI and server require the same complete stored-theme structure", { skip: MONOREPO_ONLY }, async () => {
  const source = await readFile(DEFAULT_THEME_SOURCE_PATH, "utf8");
  assert.deepEqual(REQUIRED_THEME_PROPERTIES, csharpStringArray(source, "RequiredProperties"));
  assert.deepEqual(REQUIRED_THEME_PATHS, csharpStringArray(source, "RequiredPaths"));
});

test("the canonical default theme remains a valid complete pair", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const result = validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme);
  assert.equal(typeof result.light, "string");
  assert.equal(typeof result.dark, "string");
  assert.deepEqual(result.warnings, []);
});

test("Espalier validation failures name the rejected theme field", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  defaults.light.theme.roles = { action: "anchor:missing" };
  defaults.dark.theme.roles = { action: "anchor:missing" };

  assert.throws(
    () => validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme),
    (error) => error?.code === "theme.validation_failed" && error?.field === "roles.action",
  );
});

test("pair-level context mismatches name the contexts field before component errors", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  light.contexts = { feature: { canvas: "primary" } };
  dark.contexts = {};

  for (const componentProperties of [{}, { "--esp-header-brand-logo-max-width": "40rem" }]) {
    light.componentProperties = componentProperties;
    assert.throws(
      () => validateAndEncodeThemePair(light, dark),
      (error) => error?.code === "theme.validation_failed" && error?.field === "contexts",
    );
  }
});

test("footer border properties validate and a bad one names its theme field (TR01481)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const borders = {
    "--esp-footer-border-width": "0.125rem",
    "--esp-footer-border-style": "dashed",
    "--esp-footer-border-color": "--esp-color-link",
    "--esp-footer-bottom-border-width": "0.0625rem",
    "--esp-footer-bottom-border-style": "dotted",
    "--esp-footer-bottom-border-color": "--esp-color-border",
  };
  const pair = (properties) => {
    const light = structuredClone(defaults.light.theme);
    light.componentProperties = properties;
    return validateAndEncodeThemePair(light, defaults.dark.theme);
  };
  assert.equal(typeof pair(borders).light, "string");
  for (const [name, value] of [["--esp-footer-border-width", "0.5rem"], ["--esp-footer-bottom-border-style", "groove"]]) {
    assert.throws(
      () => pair({ ...borders, [name]: value }),
      (error) => error?.code === "theme.validation_failed" && String(error.field).includes(name),
      name,
    );
  }
});

test("comments band accepts transparent and semantic surfaces with separate divider choices", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = {
    ...defaults.light.theme,
    componentProperties: { "--esp-section-band-background": "transparent" },
    contexts: {
      comments: {
        componentProperties: {
          "--esp-section-band-border-width": "0rem",
          "--esp-section-band-border-style": "none",
          "--esp-section-band-border-color": "--esp-color-border",
        },
      },
    },
  };
  const dark = {
    ...defaults.dark.theme,
    contexts: { comments: { componentProperties: { "--esp-section-band-background": "--esp-color-layer-2" } } },
  };
  const saved = validateAndEncodeThemePair(light, dark);
  assert.deepEqual(parseTheme(saved.light)?.contexts.comments.componentProperties, light.contexts.comments.componentProperties);
  assert.deepEqual(parseTheme(saved.dark)?.contexts.comments.componentProperties, dark.contexts.comments.componentProperties);
  assert.throws(
    () => validateAndEncodeThemePair({ ...light, componentProperties: { "--esp-section-band-background": "#fff" } }, dark),
    error => error?.code === "theme.validation_failed" && String(error.field).includes("--esp-section-band-background"),
  );
});

test("completeness rejects missing defaulted scalars and fixed nested leaves", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  for (const [field, remove] of [
    ["lightTheme.borderRadius", (theme) => delete theme.borderRadius],
    ["lightTheme.angles.triadic", (theme) => delete theme.angles.triadic],
  ]) {
    const light = structuredClone(defaults.light.theme);
    remove(light);
    light.cssCustomProperties = {};
    assert.throws(
      () => validateAndEncodeThemePair(light, defaults.dark.theme),
      (error) => error?.code === "theme.incomplete" && error?.field === field,
    );
  }
});

test("the page texture's size and blend are accepted, refused when invalid with the field named, and kept when pulled", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const textured = (light, dark) => [
    { ...defaults.light.theme, ...light },
    { ...defaults.dark.theme, ...dark },
  ];
  const [light, dark] = textured(
    { pageBackgroundImageSize: "12rem", pageBackgroundImageBlendMode: "multiply" },
    { pageBackgroundImageSize: "6rem 12rem", pageBackgroundImageBlendMode: "soft-light" },
  );
  const encoded = validateAndEncodeThemePair(light, dark);
  assert.equal(parseTheme(encoded.light).pageBackgroundImageSize, "12rem");
  assert.equal(parseTheme(encoded.dark).pageBackgroundImageBlendMode, "soft-light");
  for (const size of ["auto", "cover", "contain", "10rem auto", "50% 50%"]) {
    assert.doesNotThrow(() => validateAndEncodeThemePair(...textured({ pageBackgroundImageSize: size }, {})), size);
  }

  for (const [bad, field] of [
    [{ pageBackgroundImageSize: "big" }, "pageBackgroundImageSize"],
    [{ pageBackgroundImageSize: "-2rem" }, "pageBackgroundImageSize"],
    [{ pageBackgroundImageSize: "" }, "pageBackgroundImageSize"],
    [{ pageBackgroundImageBlendMode: "darken" }, "pageBackgroundImageBlendMode"],
    [{ pageBackgroundImageBlendMode: "" }, "pageBackgroundImageBlendMode"],
  ]) {
    assert.throws(
      () => validateAndEncodeThemePair(...textured(bad, {})),
      (error) => error.code === "theme.validation_failed" && error.field === field,
      JSON.stringify(bad),
    );
  }

  // A pulled theme carries both fields through the workspace projection, and a theme without them stays without.
  const styles = SETTINGS_GROUPS.find((group) => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const pulled = projectSettingsGroup(styles, { styleSettings: { lightTheme: encoded.light, darkTheme: encoded.dark } });
  assert.equal(pulled.lightTheme.pageBackgroundImageSize, "12rem");
  assert.equal(pulled.darkTheme.pageBackgroundImageBlendMode, "soft-light");
  const plain = projectSettingsGroup(styles, {
    styleSettings: {
      lightTheme: validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme).light,
      darkTheme: validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme).dark,
    },
  });
  assert.equal(Object.hasOwn(plain.lightTheme, "pageBackgroundImageSize"), false);
  assert.equal(Object.hasOwn(plain.lightTheme, "pageBackgroundImageBlendMode"), false);
});

test("unknown theme fields report the first key in light-then-dark order with a suggestion", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = { ...defaults.light.theme, componentPropeties: {}, seedColour: "#ffffff", tonse: {} };
  const dark = { ...defaults.dark.theme, rootFontSze: "1rem" };

  for (const [field, nearest, remove] of [
    ["lightTheme.componentPropeties", "componentProperties", () => delete light.componentPropeties],
    ["lightTheme.seedColour", "seedColor", () => delete light.seedColour],
    ["lightTheme.tonse", "tones", () => delete light.tonse],
    ["darkTheme.rootFontSze", "rootFontSize", () => delete dark.rootFontSze],
  ]) {
    assert.throws(() => validateAndEncodeThemePair(light, dark), (error) => {
      assert.equal(error.code, "theme.field_unknown");
      assert.equal(error.field, field);
      assert.deepEqual(error.alternatives, [nearest]);
      assert.ok(error.message.includes(field));
      assert.ok(error.message.includes(nearest));
      return true;
    });
    remove();
  }
  light.bogus = {};
  assert.throws(() => validateAndEncodeThemePair(light, dark), (error) => {
    assert.equal(error.code, "theme.field_unknown");
    assert.equal(error.field, "lightTheme.bogus");
    assert.equal(error.alternatives, undefined);
    assert.match(error.message, /help theme/u);
    return true;
  });
});

test("malformed component maps name the map on the scheme or context", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  light.contexts = { header: {} };
  dark.contexts = { header: {} };

  for (const [surface, value, field] of [
    [light, [], "lightTheme.componentProperties"],
    [dark.contexts.header, null, "darkTheme.contexts.header.componentProperties"],
  ]) {
    surface.componentProperties = value;
    assert.throws(() => validateAndEncodeThemePair(light, dark), (error) => {
      assert.equal(error.code, "theme.validation_failed");
      assert.equal(error.field, field);
      assert.equal(error.alternatives, undefined);
      assert.match(error.message, /JSON object/u);
      return true;
    });
    delete surface.componentProperties;
  }
});

test("component properties report the rejected declaration and accepted forms", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  light.contexts = { header: {} };
  dark.contexts = { header: {} };

  for (const [property, value, diagnostic, nearest] of [
    ["--esp-breadcrumb-seperator-color", "--esp-color-border", /unknown component property/iu,
      "--esp-breadcrumb-separator-color"],
    ["--esp-button-radius", "--esp-color-border", /help theme/u],
    ["--esp-footer-link-color", "--esp-color-border", /public token/u],
    ["--_esp-footer-link-color", "--esp-color-border", /private component property/u],
    ["--esp-breadcrumb-separator-color", "#7a8b6c", /semantic color token.*source, lightness/u],
    ["--esp-header-brand-logo-max-width", "20px", /length.*rem/u],
    ["--esp-header-brand-logo-max-width", "40rem", /4rem.*32rem/u],
  ]) {
    dark.contexts.header.componentProperties = { [property]: value };
    assert.throws(() => validateAndEncodeThemePair(light, dark), (error) => {
      assert.equal(error.code, "theme.validation_failed");
      assert.equal(error.field, `darkTheme.contexts.header.componentProperties.${property}`);
      assert.deepEqual(error.alternatives, nearest === undefined ? undefined : [nearest]);
      assert.match(error.message, diagnostic);
      return true;
    });
  }
});

test("ordinary context errors keep their field and precede stylesheet and component refusals", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  light.contexts = { header: {} };
  dark.contexts = { header: { mysteryRole: "primary" } };
  light.stylesheets = ["https://styles.example/agent-theme.css"];
  light.componentProperties = { "--esp-header-brand-logo-max-width": "40rem" };

  assert.throws(
    () => validateAndEncodeThemePair(light, dark),
    (error) => error?.code === "theme.validation_failed" && error?.field === "contexts.header.mysteryRole",
  );
});

test("complete themes reject array-shaped open maps in both schemes", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  for (const [scheme, property] of [
    ["light", "semanticMappings"],
    ["dark", "variantChroma"],
    ["light", "tones"],
  ]) {
    const light = structuredClone(defaults.light.theme);
    const dark = structuredClone(defaults.dark.theme);
    const theme = scheme === "light" ? light : dark;
    theme[property] = [];
    assert.throws(
      () => validateAndEncodeThemePair(light, dark),
      (error) =>
        error?.code === "theme.document_invalid"
        && error?.field === `${scheme}Theme.${property}`,
    );
  }
});

test("collection-entry validation failures name the collection field", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  defaults.light.theme.stylesheets = [42];

  assert.throws(
    () => validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme),
    (error) => error?.code === "theme.validation_failed" && error?.field === "stylesheets",
  );
});

test("agent-authored themes refuse external stylesheets before persistence", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  for (const scheme of ["light", "dark"]) {
    const light = structuredClone(defaults.light.theme);
    const dark = structuredClone(defaults.dark.theme);
    const theme = scheme === "light" ? light : dark;
    theme.stylesheets = ["https://styles.example/agent-theme.css"];

    assert.throws(
      () => validateAndEncodeThemePair(light, dark),
      (error) =>
        error?.code === "theme.stylesheets_unsupported"
        && error?.field === `${scheme}Theme.stylesheets`,
    );
  }
});

test("external stylesheets are refused before component-only validation errors", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  light.componentProperties = { "--esp-header-brand-logo-max-width": "40rem" };
  dark.stylesheets = ["https://styles.example/agent-theme.css"];

  assert.throws(
    () => validateAndEncodeThemePair(light, dark),
    (error) => error?.code === "theme.stylesheets_unsupported" && error?.field === "darkTheme.stylesheets",
  );
});

test("invalid stylesheet shapes take precedence over the agent stylesheet restriction", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  for (const [validScheme, invalidScheme] of [
    ["light", "dark"],
    ["dark", "light"],
  ]) {
    const light = structuredClone(defaults.light.theme);
    const dark = structuredClone(defaults.dark.theme);
    const themes = { light, dark };
    themes[validScheme].stylesheets = ["https://styles.example/agent-theme.css"];
    themes[invalidScheme].stylesheets = [42];

    assert.throws(
      () => validateAndEncodeThemePair(light, dark),
      (error) => error?.code === "theme.validation_failed" && error?.field === "stylesheets",
    );
  }
});

test("open theme maps are bounded before Espalier can amplify diagnostics", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  defaults.light.theme.anchors = Object.fromEntries(
    Array.from(
      { length: MAXIMUM_THEME_OPEN_MAP_ENTRIES + 1 },
      (_, index) => [`brand-${index}`, "#b83280"],
    ),
  );

  assert.throws(
    () => validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme),
    (error) =>
      error?.code === "theme.collection_too_large"
      && error?.field === "lightTheme.anchors",
  );
});

test("anchor slot maps are bounded before Espalier can amplify diagnostics", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  defaults.light.theme.anchors = {
    brand: {
      color: "#b83280",
      ...Object.fromEntries(
        Array.from(
          { length: MAXIMUM_THEME_OPEN_MAP_ENTRIES + 1 },
          (_, index) => [`slot-${index}`, "#b83280"],
        ),
      ),
    },
  };

  assert.throws(
    () => validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme),
    (error) =>
      error?.code === "theme.collection_too_large"
      && error?.field === "lightTheme.anchors",
  );
});

test("anchor and slot names are bounded before Espalier can amplify diagnostics", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const overlongName = "😀".repeat(MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS + 1);
  for (const mutate of [
    (theme) => {
      theme.anchors = { [overlongName]: "#b83280" };
    },
    (theme) => {
      theme.anchors = { brand: { color: "#b83280", [overlongName]: "#b83280" } };
    },
  ]) {
    const light = structuredClone(defaults.light.theme);
    mutate(light);
    assert.throws(
      () => validateAndEncodeThemePair(light, defaults.dark.theme),
      (error) =>
        error?.code === "theme.collection_key_too_long"
        && error?.field === "lightTheme.anchors",
    );
  }
});

test("root and context tone maps are bounded before Espalier can amplify diagnostics", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const oversizedTones = () =>
    Object.fromEntries(
      Array.from(
        { length: MAXIMUM_THEME_OPEN_MAP_ENTRIES + 1 },
        (_, index) => [`tone-${index}`, 0.5],
      ),
    );
  const overlongName = "😀".repeat(MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS + 1);
  for (const { code, field, mutate } of [
    {
      code: "theme.collection_too_large",
      field: "lightTheme.tones",
      mutate: (theme) => {
        theme.tones = oversizedTones();
      },
    },
    {
      code: "theme.collection_too_large",
      field: "lightTheme.contexts.feature.tones",
      mutate: (theme) => {
        theme.contexts = { feature: { tones: oversizedTones() } };
      },
    },
    {
      code: "theme.collection_key_too_long",
      field: "lightTheme.tones",
      mutate: (theme) => {
        theme.tones = { [overlongName]: 0.5 };
      },
    },
    {
      code: "theme.collection_key_too_long",
      field: "lightTheme.contexts.feature.tones",
      mutate: (theme) => {
        theme.contexts = { feature: { tones: { [overlongName]: 0.5 } } };
      },
    },
  ]) {
    const light = structuredClone(defaults.light.theme);
    mutate(light);
    assert.throws(
      () => validateAndEncodeThemePair(light, defaults.dark.theme),
      (error) => error?.code === code && error?.field === field,
    );
  }
});

test("theme encoding round-trips text outside Espalier's raw btoa range", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  defaults.light.theme.fontBrand = "\"日本語 😀\", serif";
  defaults.dark.theme.fontBrand = "\"日本語 😀\", serif";

  const result = validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme);

  assert.equal(parseTheme(result.light)?.fontBrand, "\"日本語 😀\", serif");
  assert.equal(parseTheme(result.dark)?.fontBrand, "\"日本語 😀\", serif");
});

test("Espalier warnings are terminal-safe and bounded before callers receive them", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const hostileWeight = `\u001b[31m${"x".repeat(MAXIMUM_THEME_WARNING_SCALARS * 4)}`;
  defaults.light.theme.fontWeightBody = hostileWeight;
  defaults.dark.theme.fontWeightBody = hostileWeight;

  const result = validateAndEncodeThemePair(defaults.light.theme, defaults.dark.theme);

  assert.equal(result.warningCount, 2);
  assert.equal(result.warningsTruncated, false);
  assert.equal(result.warnings.length, 2);
  for (const warning of result.warnings) {
    assert.equal(warning.includes("\u001b"), false);
    assert.ok([...warning].length <= MAXIMUM_THEME_WARNING_SCALARS);
  }
});

test("theme warning publication bounds serialized bytes while counting every warning", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const pair = await validateAndLintThemePair(defaults.light.theme, defaults.dark.theme);
  const warnings = Array.from({ length: MAXIMUM_THEME_WARNINGS }, (_, index) => `Color ${index} ${"🟠".repeat(1_600)}`);
  const result = withChromeWarnings(pair, warnings);

  assert.equal(result.warningCount, pair.warningCount + warnings.length);
  assert.equal(result.warningsTruncated, true);
  assert.ok(result.warnings.length > 0 && result.warnings.length < MAXIMUM_THEME_WARNINGS);
  assert.ok(Buffer.byteLength(JSON.stringify(result.warnings), "utf8") <= LIMITS.githubOutputBytes / 2);
});

test("footer draft hashes agree with the shared cross-port vectors", async context => {
  assert.equal(footerDraftVectors.version, FOOTER_DRAFT_VERSION);
  assert.deepEqual(footerDraftVectors.vectors.map(vector => vector.name), [
    "default",
    "social",
    "spanLegacy",
    "customLogo",
    "allAxes",
    "stackedOnly",
    "emptyCtaStyle",
    "explicitLinkCtaStyle",
    "buttonCtaStyle",
    "buttonWithCta",
    "explicitHoverGrowOff",
    "hoverGrowOn",
    "inlineGroup",
    "emptyLayoutGroup",
    "stackLayoutGroup",
  ]);
  for (const vector of footerDraftVectors.vectors) {
    await context.test(vector.name, () => {
      assert.match(vector.expected, /^[0-9a-f]{64}$/u);
      assert.equal(computeFooterDraftHash(vector.settings), vector.expected);
      assert.equal(computeFooterDraftHash(projectFooterSettingsForWorkspace(vector.settings)), vector.expected);
    });
  }
});

test("footer v8 normalizes omitted defaults and retains span intent", () => {
  assert.equal(
    computeFooterDraftHash({}),
    computeFooterDraftHash({ brandSpan: 1, asideSpan: 1, brandSize: "standard" }),
  );
  assert.equal(computeFooterDraftHash({ brandSize: "" }), computeFooterDraftHash({}));
  assert.equal(computeFooterDraftHash({ asideCtaStyle: "old-style" }), computeFooterDraftHash({ asideCtaStyle: "link" }));
  assert.notEqual(computeFooterDraftHash({ asideCtaStyle: "button" }), computeFooterDraftHash({ asideCtaStyle: "link" }));
  const column = { id: "33333333-3333-4333-8333-333333333333", groups: [] };
  assert.equal(
    computeFooterDraftHash({ linkColumns: [column] }),
    computeFooterDraftHash({ linkColumns: [{ ...column, span: 1 }] }),
  );
  assert.notEqual(
    computeFooterDraftHash({ linkColumns: [column] }),
    computeFooterDraftHash({ linkColumns: [{ ...column, span: 2 }] }),
  );
  assert.equal(computeFooterDraftHash({ logoBox: null, alignment: { wide: {} } }), computeFooterDraftHash({}));
  assert.notEqual(computeFooterDraftHash({ logoBox: "natural" }), computeFooterDraftHash({}));
  assert.equal(computeFooterDraftHash({ brandHoverGrow: false }), computeFooterDraftHash({}));
  assert.notEqual(computeFooterDraftHash({ brandHoverGrow: true }), computeFooterDraftHash({}));
  assert.notEqual(computeFooterDraftHash({ alignment: { wide: { horizontal: "start" } } }), computeFooterDraftHash({}));
  assert.notEqual(
    computeFooterDraftHash({ bottomAlignment: { stacked: { textAlign: "auto" } } }),
    computeFooterDraftHash({}),
  );
});

test("footer v8 hashes migrated scale and independent per-scheme logo ids, excluding delivery URLs", () => {
  assert.equal(computeFooterDraftHash({}), computeFooterDraftHash({ logoScale: "1.0" }));
  assert.equal(
    computeFooterDraftHash({ brandSize: "large" }),
    computeFooterDraftHash({ brandSize: "large", logoScale: "1.5" }),
  );
  assert.equal(
    computeFooterDraftHash({ brandSize: "large", logoScale: null }),
    computeFooterDraftHash({ brandSize: "large", logoScale: "1.5" }),
  );
  assert.notEqual(
    computeFooterDraftHash({ brandSize: "large" }),
    computeFooterDraftHash({ brandSize: "large", logoScale: "1.0" }),
  );
  const custom = {
    brandSize: "large",
    logoScale: "2.4",
    light: { logoId: "44444444-4444-4444-8444-444444444444" },
    dark: { logoId: "55555555-5555-4555-8555-555555555555" },
  };
  const hash = computeFooterDraftHash(custom);
  assert.notEqual(hash, computeFooterDraftHash({ ...custom, logoScale: "2.3" }));
  assert.notEqual(hash, computeFooterDraftHash({ ...custom, dark: {} }));
  assert.notEqual(hash, computeFooterDraftHash({ ...custom, light: custom.dark, dark: custom.light }));
  assert.equal(
    hash,
    computeFooterDraftHash({
      ...custom,
      light: { ...custom.light, logoUrl: "https://cdn.example/light.webp" },
      dark: { ...custom.dark, logoUrl: "https://cdn.example/dark.webp" },
    }),
  );
});

test("the footer content baseline ignores theme-owned presentation fields", () => {
  assert.equal(
    computeFooterContentHash({}),
    "1461186d335aaaaf9f212a00a85874d3c0ad7d6b93820717c442d248c80a1b71",
  );

  const content = {
    enabled: true,
    bottomLinks: [{ id: "aaaa1111-bbbb-4111-8111-cccc11111111", label: "Privacy", externalUrl: "https://e.test/p" }],
    light: { backgroundImageOpacity: 0.4 },
    dark: { additionalTopPaddingRem: 2 },
  };
  for (const context of ["", "charcoal", "another-context"]) {
    assert.equal(computeFooterContentHash({ ...content, context }), computeFooterContentHash(content));
    assert.equal(computeFooterDraftHash({ ...content, context }), computeFooterDraftHash(content));
  }
  // Retired colors are no longer an overlay; raw edits remain visible to the dirty guard.
  assert.notEqual(
    computeFooterContentHash({ ...content, light: { ...content.light, backgroundColor: "#111111" } }),
    computeFooterContentHash(content),
  );

  const layoutEdit = structuredClone(content);
  layoutEdit.light.backgroundImageOpacity = 0.7;
  assert.notEqual(computeFooterContentHash(layoutEdit), computeFooterContentHash(content));

  const contentEdit = structuredClone(content);
  contentEdit.bottomLinks[0].label = "Imprint";
  assert.notEqual(computeFooterContentHash(contentEdit), computeFooterContentHash(content));

  for (
    const edit of [
      { ...content, logoScale: "1.0" },
      { ...content, logoScale: 1 },
      { ...content, logoBox: "natural" },
      { ...content, alignment: { stacked: { horizontal: "start" } } },
      { ...content, brandAlignment: { wide: { vertical: "start" } } },
      { ...content, asideAlignment: { wrapped: { textAlign: "justify" } } },
      { ...content, bottomAlignment: { stacked: { textAlign: "auto" } } },
      { ...content, alignment: { stacked: { horizontal: 1 } } },
      { ...content, light: { ...content.light, logoId: "11111111-1111-4111-8111-111111111111" } },
      { ...content, dark: { ...content.dark, logoId: "22222222-2222-4222-8222-222222222222" } },
    ]
  ) assert.notEqual(computeFooterContentHash(edit), computeFooterContentHash(content));

  // The baseline hashes the raw workspace document, so hand-edited null link
  // entries must hash (as empty links), not throw.
  const nullLinks = {
    bottomLinks: [null],
    linkColumns: [{
      id: "aaaa1111-bbbb-4111-8111-cccc11111111",
      groups: [{ id: "aaaa1111-bbbb-4111-8111-cccc11111112", links: [null] }],
    }],
    light: null,
  };
  assert.match(computeFooterContentHash(nullLinks), /^[0-9a-f]{64}$/u);
  assert.match(computeFooterDraftHash(nullLinks), /^[0-9a-f]{64}$/u);
});

test("the footer content baseline preserves types and shapes the canonical form normalizes away", () => {
  const pulled = projectFooterSettingsForWorkspace({});
  for (
    const edit of [
      { enabled: "true" },
      { showBrand: 1 },
      { bottomLinks: {} },
      { bottomContent: "keep me" },
    ]
  ) {
    const edited = { ...structuredClone(pulled), ...edit };
    assert.notEqual(
      computeFooterContentHash(edited),
      computeFooterContentHash(pulled),
      `a hand-edit of ${JSON.stringify(edit)} must change the content baseline`,
    );
    // The canonical draft form deliberately normalizes these shapes away —
    // which is exactly why it cannot be the unpushed-edit baseline.
    assert.equal(computeFooterDraftHash(edited), computeFooterDraftHash(pulled));
  }

  // Formatting-only differences never refuse: key order is irrelevant.
  assert.equal(
    computeFooterContentHash({ enabled: true, showBrand: false }),
    computeFooterContentHash({ showBrand: false, enabled: true }),
  );
});

test("the footer content baseline refuses pathological nesting with a stable code, not a stack error", () => {
  let nested = { label: "bottom" };
  for (let index = 0; index < 6000; index += 1) nested = { child: nested };
  assert.throws(
    () => computeFooterContentHash({ bottomLinks: [nested] }),
    (error) =>
      error?.code === "footer.document_too_deep"
      && error?.field === "settings/site-publishing-preferences.json",
  );

  // A workspace at any realistic depth still hashes.
  let deep = { label: "leaf" };
  for (let index = 0; index < 40; index += 1) deep = { child: deep };
  assert.match(computeFooterContentHash({ bottomLinks: [deep] }), /^[0-9a-f]{64}$/u);
});

test("appearance colors admit only bounded colors and field-approved tokens", () => {
  const tokens = new Set(["--esp-color-link"]);
  assert.equal(isSupportedAppearanceColor("", tokens), true);
  assert.equal(isSupportedAppearanceColor("#b83280", tokens), true);
  assert.equal(isSupportedAppearanceColor("oklch(0.8 0.1 330)", tokens), true);
  assert.equal(isSupportedAppearanceColor("--esp-color-link", tokens), true);
  assert.equal(isSupportedAppearanceColor("--esp-color-text", tokens), false);
  assert.equal(isSupportedAppearanceColor("oklch(1.1 0.1 330)", tokens), false);
  assert.equal(isSupportedAppearanceColor("oklch(0.8 0.5 330)", tokens), false);
});

test("a mapping the marker does not name is reported as inert, whatever put it there", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const withRoles = (theme) => ({
    ...theme,
    anchors: { ...theme.anchors, teal: { color: "#0f766e" } },
    roles: { accent: "anchor:teal", action: "anchor:teal" },
  });
  // The seeded shape: every default mapping cached, none of them claimed.
  // Only the tokens these roles move away from their cached value are
  // discarded, so only those are reported.
  const cached = withRoles(defaults.light.theme);
  const warnings = inertMappingWarnings(cached, "light");
  const tokens = warnings.map((warning) => /semanticMappings\.([a-zA-Z0-9]+)/u.exec(warning)[1]);
  assert.ok(tokens.includes("link") && tokens.includes("actionBackground"), tokens.join(","));
  assert.ok(!tokens.includes("border") && !tokens.includes("shadow"), tokens.join(","));
  assert.ok(tokens.length < Object.keys(cached.semanticMappings).length);
  assert.match(warnings[0], /is not named in explicitMappingTokens/u);
  // The warning names what the token actually renders as, so an author can
  // tell an accepted role from a silently dropped value.
  assert.match(warnings.find((warning) => /\.link /u.test(warning)), /renders as anchor:teal\/accent/u);
  // A pin the marker names is deliberate and never reported.
  const deliberate = { ...cached, explicitMappingTokens: ["link"] };
  assert.ok(!inertMappingWarnings(deliberate, "light").some((warning) => /\.link /u.test(warning)));
  // Pins only: an authored pin that differs from the default is intentional.
  const pinsOnly = withRoles({
    ...defaults.light.theme,
    semanticMappings: { headings: { source: "anchor:teal", lightness: "ink" } },
    explicitMappingTokens: ["headings"],
  });
  assert.deepEqual(inertMappingWarnings(pinsOnly, "light"), []);
  // Cached values the resolver reproduces exactly stay invisible: the seeded
  // theme on its own must not produce a wall of warnings.
  assert.deepEqual(inertMappingWarnings(defaults.light.theme, "light"), []);
  // A mapping edited by hand without adding its token to the marker is the
  // case a default-comparison missed: the value is neither the default nor
  // applied, and it used to disappear with nothing said.
  const handEdited = {
    ...defaults.light.theme,
    semanticMappings: { ...defaults.light.theme.semanticMappings, typeLabel: { source: "danger", lightness: "ink" } },
  };
  assert.match(
    inertMappingWarnings(handEdited, "light").find((warning) => /\.typeLabel /u.test(warning)),
    /is not named in explicitMappingTokens/u,
  );
  // A document with no marker at all predates the contract: every mapping in
  // it is still a pin, so there is nothing inert to report.
  const { explicitMappingTokens: _marker, ...unmarked } = handEdited;
  assert.deepEqual(inertMappingWarnings(unmarked, "light"), []);
  // A marker Espalier would reject reads the same way it does there — the
  // whole marker is ignored and every mapping stays a pin — so reporting any
  // of them as inert would be describing a rendering that never happens.
  // (A name with no mapping entry is the third way a marker is rejected; this
  // seeded document carries all twenty-three, so that case lives in the
  // projection tests, where the document is sparse.)
  for (const marker of [["link", "link"], ["link", "notAToken"]]) {
    assert.deepEqual(inertMappingWarnings({ ...cached, explicitMappingTokens: marker }, "light"), []);
  }
  // The warning reaches the push/validate result beside Espalier's own, for both schemes.
  const result = validateAndEncodeThemePair(cached, withRoles(defaults.dark.theme));
  assert.ok(result.warnings.some((warning) => /^light: semanticMappings\.link is not named/u.test(warning)));
  assert.ok(result.warnings.some((warning) => /^dark: semanticMappings\.link is not named/u.test(warning)));
  assert.equal(result.warningCount >= result.warnings.length, true);
});

test("validate and theme push report Espalier's fit lints on every surface, in both schemes", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  // A dark band whose filled action names a paper swatch. The theme is valid;
  // what is wrong is the compiled result — the engine seats the action at a
  // mid-band stop, so the paper renders grey carrying a pale label, the wrong
  // way round. Only the fit report sees that, and only on the context.
  const withBand = (theme, band = {}) => ({
    ...theme,
    anchors: { ...theme.anchors, paper: "#fffaf4", midnight: "#21172b" },
    contexts: {
      band: {
        canvas: "anchor:midnight",
        ink: { color: "anchor:paper", heading: "anchor:paper" },
        action: { color: "anchor:paper", ink: "anchor:midnight" },
        lightness: { surface: 0.16, raised1: 0.2, raised2: 0.25, raised3: 0.3, raised4: 0.36, text: 0.96, ink: 0.99 },
        ...band,
      },
    },
  });
  const inverted = await validateAndLintThemePair(withBand(defaults.light.theme), withBand(defaults.dark.theme));
  assert.deepEqual(
    inverted.warnings.map((warning) => /^(?:light|dark): contexts\.band fit lint [a-z-]+/u.exec(warning)?.[0]),
    ["light: contexts.band fit lint action-anchor-inversion", "dark: contexts.band fit lint action-anchor-inversion"],
  );
  assert.equal(inverted.warningCount, 2);
  // The remedy is the last sentence of a long message, so the whole lint has
  // to survive the per-warning bound or the warning names a problem and not
  // its fix.
  for (const warning of inverted.warnings) {
    assert.match(warning, /Retune by pinning semanticMappings\.actionBackground/u);
    assert.match(warning, /cannot hold a label at its own lightness\.$/u);
  }
  // The remedy the lint names clears it: pin the band's action past the band.
  const pin = {
    tones: { "paper-band": 0.88 },
    semanticMappings: { actionBackground: { source: "anchor:paper", lightness: "tone:paper-band" } },
  };
  const pinned = await validateAndLintThemePair(withBand(defaults.light.theme, pin), withBand(defaults.dark.theme, pin));
  assert.deepEqual(pinned.warnings, []);

  // A root-surface lint carries no context path. It shares one count and cap
  // with the other warnings and sits between Espalier's validation warnings
  // and the inert mappings: the seeded shape alone yields an inert warning
  // per cached token and scheme, enough to fill the cap, and the lint is the
  // finding that must not be the one cut off.
  const gold = (theme) => ({
    ...theme,
    anchors: { ...theme.anchors, gold: "oklch(0.81 0.15 85)", umber: "#1d1a14" },
    roles: { ...theme.roles, action: { color: "anchor:gold", ink: "anchor:umber" } },
  });
  const root = await validateAndLintThemePair(gold(defaults.light.theme), gold(defaults.dark.theme));
  const kind = (warning) =>
    / fit lint /u.test(warning) ? "lint" : /is not named in explicitMappingTokens/u.test(warning) ? "inert" : "validation";
  const lints = root.warnings.filter((warning) => kind(warning) === "lint");
  assert.deepEqual(
    lints.map((warning) => /^(?:light|dark): fit lint [a-z-]+/u.exec(warning)?.[0]),
    ["light: fit lint action-anchor-inversion", "dark: fit lint action-anchor-inversion"],
  );
  const kinds = root.warnings.map(kind);
  assert.ok(kinds.includes("validation") && kinds.includes("inert"), kinds.join(","));
  assert.deepEqual(kinds, [...kinds].sort((left, right) =>
    ["validation", "lint", "inert"].indexOf(left) - ["validation", "lint", "inert"].indexOf(right)
  ));
  assert.equal(root.warningCount, root.warnings.length);

  // Data-palette collisions are Espalier validation's warning already; the
  // suite's copy of the same finding is not repeated.
  const collided = (theme) => ({ ...theme, dataPalette: { ...theme.dataPalette, series2: theme.dataPalette.series1 } });
  const palette = await validateAndLintThemePair(collided(defaults.light.theme), collided(defaults.dark.theme));
  assert.ok(palette.warnings.length > 0);
  assert.ok(palette.warnings.every((warning) => !/ fit lint /u.test(warning)), palette.warnings.join("\n"));

  // Lints are not a validation phase an unparseable pair could skip quietly:
  // a report Espalier cannot build says the lints were not checked.
  const unchecked = await fitLintWarnings(encodeTheme({ seedColor: "not-a-colour" }), encodeTheme({}));
  assert.equal(unchecked.length, 1);
  assert.match(unchecked[0], /^Espalier could not build the fit report, so no fit lints were checked: /u);

  // None of that loaded Espalier's component modules: they register custom
  // elements on import, which a process holding another Espalier copy cannot
  // survive (generator/src/site-authoring-content-isolation.test.ts).
  assert.equal(globalThis.customElements, undefined);
});

test("a syntax color the page has to change is reported, and one that already reads is not", async () => {
  const { light, dark } = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const withComment = (theme, value) => ({ ...theme, componentProperties: { ...theme.componentProperties, "--esp-syntax-comment": value } });
  const syntaxWarnings = async (value) =>
    (await validateAndLintThemePair(withComment(light.theme, value), dark.theme)).warnings.filter((text) => text.includes("--esp-syntax-"));

  const [warning, ...others] = await syntaxWarnings("--esp-color-layer-2");
  assert.match(warning, /^light: componentProperties\.--esp-syntax-comment is too faint on --esp-pre-background .+ The page shows oklch\(.+\) instead of oklch\(.+\)\. Choose a color with more contrast, or remove the property to use the theme's color\.$/u);
  assert.deepEqual(others, []);
  assert.deepEqual(await syntaxWarnings("--esp-color-text"), []);

  // A long context name must not push the colors out of the warning.
  const longContext = (theme) => ({
    ...theme,
    contexts: { ...theme.contexts, ["c".repeat(2100)]: { componentProperties: { "--esp-syntax-comment": "--esp-color-layer-2" } } },
  });
  const named = (await validateAndLintThemePair(longContext(light.theme), longContext(dark.theme))).warnings
    .filter((text) => text.includes("--esp-syntax-comment"));
  assert.ok(named.length > 0);
  assert.ok(named.every((text) => / instead of oklch\(/u.test(text)), named.join("\n"));
});

test("chrome warning completion preserves the private legacy groups and runs their single cap", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const inert = (theme) => ({
    ...theme,
    explicitMappingTokens: [],
    semanticMappings: Object.fromEntries(
      Object.keys(theme.semanticMappings).map((token) => [token, { source: "danger", lightness: "ink" }]),
    ),
  });
  const legacy = await validateAndLintThemePair(inert(defaults.light.theme), inert(defaults.dark.theme));
  assert.equal(legacy.warningCount > MAXIMUM_THEME_WARNINGS, true);
  const legacyJson = JSON.stringify(legacy);
  assert.equal(Object.hasOwn(JSON.parse(legacyJson), "warningGroups"), false);
  assert.equal(JSON.stringify(withChromeWarnings(legacy, [])), legacyJson);
  const chrome = "chrome: theme.contrast_text_below_aa; site-header.context; light header brand-text/rest; 1.00:1 < 4.50:1. "
    + "brand-color over layer2 (group header hover background, group icon background, host hover background, host active background). "
    + "See taproot-site theme resolve.";
  const completed = withChromeWarnings(legacy, [chrome]);
  const firstInert = legacy.warnings.findIndex((warning) => warning.includes("is not named in explicitMappingTokens"));
  const expected = legacy.warnings.toSpliced(firstInert, 0, chrome).slice(0, MAXIMUM_THEME_WARNINGS);
  assert.deepEqual(completed.warnings, expected);
  assert.equal(completed.warningCount, legacy.warningCount + 1);
  assert.equal(completed.warningsTruncated, true);
  assert.equal(JSON.stringify(withChromeWarnings(completed, [])), legacyJson);
});

/** The value a warning proposes, applied the way the warning says to. */
function applyProposedPin(theme, warning, surface) {
  const match = /Nearest passing value: ([A-Za-z]+) at lightness ([0-9.]+) — .*tones\["([a-z-]+)"\] .*"source":"([^"]+)"/u.exec(warning);
  assert.ok(match, warning);
  const [, token, lightness, tone, source] = match;
  const mapping = { source, lightness: `tone:${tone}` };
  if (surface === undefined) {
    const listed = warning.includes(`list ${token} in explicitMappingTokens`);
    return {
      ...theme,
      tones: { ...theme.tones, [tone]: Number(lightness) },
      semanticMappings: { ...theme.semanticMappings, [token]: mapping },
      ...(listed ? { explicitMappingTokens: [...new Set([...(theme.explicitMappingTokens ?? []), token])] } : {}),
    };
  }
  const context = theme.contexts[surface];
  return {
    ...theme,
    contexts: {
      ...theme.contexts,
      [surface]: {
        ...context,
        tones: { ...context.tones, [tone]: Number(lightness) },
        semanticMappings: { ...context.semanticMappings, [token]: mapping },
      },
    },
  };
}

test("contrast and status-color warnings name a passing value that clears them (TR01189)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;

  // Two status families given one color: the warning names an intents color
  // for one of them, and that color clears the collision.
  const collided = { ...light, intents: { ...light.intents, danger: "#b0005a", warning: "#b0005a" } };
  const status = (await validateAndLintThemePair(collided, dark)).warnings
    .find((warning) => /Status colors "danger" and "warning"/u.test(warning));
  const intent = /Nearest passing value: lightTheme\.intents\.([a-z]+) = "([^"]+)"\./u.exec(status);
  assert.ok(intent, status);
  const retuned = { ...collided, intents: { ...collided.intents, [intent[1]]: intent[2] } };
  assert.ok((await validateAndLintThemePair(retuned, dark)).warnings
    .every((warning) => !/Status colors "danger" and "warning"/u.test(warning)));

  // A filled action pinned to the canvas's own stop: the lint names the
  // lightness to pin it at instead, with the root marker it needs.
  const background = parseTheme(encodeTheme(light)).semanticMappings?.background ?? { source: "primary", lightness: "surface" };
  const vanished = {
    ...light,
    semanticMappings: { ...light.semanticMappings, actionBackground: background },
    explicitMappingTokens: [...new Set([...(light.explicitMappingTokens ?? []), "actionBackground"])],
  };
  const canvas = (await validateAndLintThemePair(vanished, dark)).warnings
    .find((warning) => warning.startsWith("light: fit lint action-canvas-separation"));
  assert.match(canvas, /list actionBackground in explicitMappingTokens\.$/u);
  const separated = await validateAndLintThemePair(applyProposedPin(vanished, canvas), dark);
  assert.ok(separated.warnings.every((warning) => !/^light: fit lint action-canvas-separation/u.test(warning)));

  // The same lint inside one section's color scheme is fixed by a pin in that
  // context, which needs no marker.
  const band = (theme) => ({
    ...theme,
    contexts: { band: { semanticMappings: { actionBackground: background } } },
  });
  const inBand = (await validateAndLintThemePair(band(light), band(dark))).warnings
    .find((warning) => warning.startsWith("light: contexts.band fit lint action-canvas-separation"));
  assert.match(inBand, /in lightTheme\.contexts\.band set tones/u);
  assert.match(inBand, /a context's pin needs no explicitMappingTokens/u);
  const bandFixed = await validateAndLintThemePair(applyProposedPin(band(light), inBand, "band"), band(dark));
  assert.ok(bandFixed.warnings.every((warning) => !/^light: contexts\.band fit lint action-canvas-separation/u.test(warning)));
});

test("a font weight the family has no face for is refused with the nearest one it has (TR01189)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const blackletter = { ...defaults.light.theme, fontBody: "UnifrakturCook, serif", fontWeightBody: "normal" };

  await assert.rejects(validateAndLintThemePair(blackletter, defaults.dark.theme), (error) => {
    assert.equal(error.code, "theme.font_weight_unavailable");
    assert.equal(error.field, "lightTheme.fontWeightBody");
    assert.match(error.message, /Nearest passing value: fontWeightBody = 700 \(it offers 700;/u);
    return true;
  });
  await validateAndLintThemePair({ ...blackletter, fontWeightBody: "700" }, defaults.dark.theme);
});

test("each kind of contrast warning names the token its own remedy retunes, and the value clears it (TR01189)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const light = defaults.light.theme;
  const dark = defaults.dark.theme;
  const pinned = (theme, tones, mappings) => ({
    ...theme,
    tones: { ...theme.tones, ...tones },
    semanticMappings: { ...theme.semanticMappings, ...mappings },
    explicitMappingTokens: [...new Set([...(theme.explicitMappingTokens ?? []), ...Object.keys(mappings)])],
  });
  const lintsOf = async (theme, id) => (await validateAndLintThemePair(theme, dark)).warnings
    .filter((warning) => warning.startsWith(`light: fit lint ${id}`));

  // A hover wash that the hover cannot read on: the lint names the wash first,
  // and the proposal retunes the wash.
  const wash = pinned(light, { wash: 0.6, hover: 0.5 }, {
    linkHoverBg: { source: "primary", lightness: "tone:wash" },
    linkHover: { source: "primary", lightness: "tone:hover" },
  });
  const [hover] = await lintsOf(wash, "link-hover-ordering");
  assert.match(hover, /Nearest passing value: linkHoverBg at lightness /u);
  assert.deepEqual(await lintsOf(applyProposedPin(wash, hover), "link-hover-ordering"), []);

  // A ground no ink can reach the floor on: the ground is what moves.
  const grey = pinned(light, { mid: 0.62 }, { background: { source: "primary", lightness: "tone:mid" } });
  const [unmet] = await lintsOf(grey, "apca-target-unmet");
  assert.match(unmet, /Nearest passing value: background at lightness /u);
  assert.deepEqual(await lintsOf(applyProposedPin(grey, unmet), "apca-target-unmet"), []);

  // A root with no marker treats every mapping as a pin, so the proposal adds
  // none, and the other pins stay pins.
  const background = parseTheme(encodeTheme(light)).semanticMappings?.background ?? { source: "primary", lightness: "surface" };
  const { explicitMappingTokens: _marker, ...unmarked } = light;
  const vanished = { ...unmarked, semanticMappings: { ...unmarked.semanticMappings, actionBackground: background } };
  const [canvas] = await lintsOf(vanished, "action-canvas-separation");
  assert.match(canvas, /this theme has no explicitMappingTokens, so every mapping in it is a pin; do not add one\)\.$/u);
  const fixed = applyProposedPin(vanished, canvas);
  assert.equal(fixed.explicitMappingTokens, undefined);
  assert.deepEqual(await lintsOf(fixed, "action-canvas-separation"), []);
});

test("status-color proposals made together never give two families the same color (TR01189)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const same = "#b0005a";
  const intents = { danger: same, warning: same, success: same };
  const light = { ...defaults.light.theme, intents };
  // Both schemes collide the same way, as an author who copies intents across does.
  const dark = { ...defaults.dark.theme, intents };
  const proposed = (await validateAndLintThemePair(light, dark)).warnings
    .map((warning) => /Nearest passing value: lightTheme\.intents\.([a-z]+) = "([^"]+)"/u.exec(warning))
    .filter((match) => match !== null);
  assert.ok(proposed.length > 0);
  // One value per family, and no two families given the same one.
  const values = proposed.map((match) => match[2]);
  assert.equal(new Set(values).size, values.length, values.join(", "));
  assert.equal(new Set(proposed.map((match) => match[1])).size, proposed.length);
  // Taken together they leave no collision among the families they retune
  // that was not already there.
  assert.equal(proposed.length, 2, values.join(", "));
  // Danger moves last, so it is the family left alone.
  assert.ok(proposed.every((match) => match[1] !== "danger"));
  const retuned = { ...light, intents: { ...light.intents, ...Object.fromEntries(proposed.map((match) => [match[1], match[2]])) } };
  const after = (await validateAndLintThemePair(retuned, dark)).warnings
    .filter((warning) => /^light: Status colors/u.test(warning));
  assert.deepEqual(after, []);
});

test("a font stack a page cannot carry, and weights missing in both schemes, are refused by field (TR01189)", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  await assert.rejects(
    validateAndLintThemePair({ ...defaults.light.theme, fontBody: "Foo; color: red" }, defaults.dark.theme),
    (error) => {
      assert.equal(error.code, "theme.font_stack_invalid");
      assert.equal(error.field, "lightTheme.fontBody");
      return true;
    },
  );
  const blackletter = (theme) => ({ ...theme, fontBody: "UnifrakturCook, serif", fontWeightBody: "normal" });
  await assert.rejects(validateAndLintThemePair(blackletter(defaults.light.theme), blackletter(defaults.dark.theme)), (error) => {
    assert.equal(error.code, "theme.font_weight_unavailable");
    assert.match(error.message, /lightTheme\.fontWeightBody: .*darkTheme\.fontWeightBody: /u);
    return true;
  });
  // Different fields fail in each scheme: only those two are named.
  const lightBody = { ...defaults.light.theme, fontBody: "UnifrakturCook, serif", fontWeightBody: "normal" };
  const darkMenu = { ...defaults.dark.theme, fontMenu: "UnifrakturCook, serif", fontWeightMenu: "normal" };
  await assert.rejects(validateAndLintThemePair(lightBody, darkMenu), (error) => {
    assert.match(error.message, /lightTheme\.fontWeightBody: /u);
    assert.match(error.message, /darkTheme\.fontWeightMenu: /u);
    assert.doesNotMatch(error.message, /lightTheme\.fontWeightMenu|darkTheme\.fontWeightBody/u);
    return true;
  });
});

test("every canvas lint on the launch fixture either has a proposal or is cleared by the root's (TR01189)", { skip: MONOREPO_ONLY }, async () => {
  const styles = JSON.parse(await readFile(monorepoPath("business", "playbooks", "www-launch", "fixtures", "taproot-www", "settings", "taproot-styles.json"), "utf8")).settings;
  const light = styles.lightTheme;
  const background = parseTheme(encodeTheme(light)).semanticMappings?.background ?? { source: "primary", lightness: "surface" };
  const vanished = {
    ...light,
    semanticMappings: { ...light.semanticMappings, actionBackground: background },
    ...(Array.isArray(light.explicitMappingTokens)
      ? { explicitMappingTokens: [...new Set([...light.explicitMappingTokens, "actionBackground"])] }
      : {}),
  };
  const canvas = (await validateAndLintThemePair(vanished, styles.darkTheme)).warnings
    .filter((warning) => /^light: (?:contexts\.[a-z0-9-]+ )?fit lint action-canvas-separation/u.test(warning));
  assert.ok(canvas.length > 1, canvas.join("\n"));
  const rootLint = canvas.find((warning) => warning.startsWith("light: fit lint"));
  const afterRoot = (await validateAndLintThemePair(applyProposedPin(vanished, rootLint), styles.darkTheme)).warnings;
  for (const warning of canvas.filter((entry) => entry !== rootLint)) {
    const surface = /contexts\.([a-z0-9-]+) /u.exec(warning)[1];
    const stillThere = afterRoot.some((entry) => entry.startsWith(`light: contexts.${surface} fit lint action-canvas-separation`));
    assert.ok(!stillThere || /Nearest passing value/u.test(warning), warning);
  }
});


test("footer variants stay outside both v8 concurrency and v3 content ownership", () => {
  for (const vector of footerDraftVectors.vectors) {
    for (const logoVariant of ["", "light", "dark"]) {
      assert.equal(computeFooterDraftHash({ ...vector.settings, logoVariant }), vector.expected);
      assert.equal(computeFooterContentHash({ ...vector.settings, logoVariant }), computeFooterContentHash(vector.settings));
    }
  }
});

// TR01476 (ESP0285): contrastTargets at the root and in a context, and chroma in a context.
async function defaultPair() {
  const defaults = JSON.parse(await readFile(DEFAULT_THEME_URL, "utf8"));
  const [light, dark] = [defaults.light.theme, defaults.dark.theme].map((theme) => ({
    ...theme, contexts: { zone: { canvas: "primary" } },
  }));
  return { light, dark };
}

function refusalMessage(light, dark) {
  try {
    validateAndEncodeThemePair(light, dark);
  } catch (error) {
    return `${error.code} ${error.message} ${JSON.stringify(error.problems ?? [])}`;
  }
  return undefined;
}

test("a theme may declare contrast targets and a context chroma in both schemes", async () => {
  const { light, dark } = await defaultPair();
  for (const theme of [light, dark]) {
    theme.contrastTargets = { typeCaption: 60, link: 70 };
    theme.contexts.zone.contrastTargets = { typeOverline: 75 };
    theme.contexts.zone.chroma = { background: { min: 0.01, max: 0.05 } };
  }
  const result = await validateAndLintThemePair(light, dark);
  assert.equal(typeof result.light, "string");
  assert.deepEqual(parseTheme(result.light).contrastTargets, { typeCaption: 60, link: 70 });
  assert.deepEqual(parseTheme(result.light).contexts.zone.chroma, { background: { min: 0.01, max: 0.05 } });
});

test("a malformed contrast target or context chroma is refused with its path", async () => {
  for (const [label, edit, path] of [
    ["below Lc 60", (theme) => { theme.contrastTargets = { link: 55 }; }, "contrastTargets.link"],
    ["above the token's default", (theme) => { theme.contrastTargets = { typeLabel: 80 }; }, "contrastTargets.typeLabel"],
    ["a token Espalier excludes", (theme) => { theme.contrastTargets = { actionText: 60 }; }, "contrastTargets.actionText"],
    ["a token already at the floor", (theme) => { theme.contrastTargets = { headings: 60 }; }, "contrastTargets.headings"],
    ["an unknown token", (theme) => { theme.contrastTargets = { captions: 60 }; }, "contrastTargets.captions"],
    ["a context target below Lc 60", (theme) => { theme.contexts.zone.contrastTargets = { text: 40 }; }, "contexts.zone.contrastTargets.text"],
    ["a malformed context chroma", (theme) => { theme.contexts.zone.chroma = { background: {} }; }, "contexts.zone.chroma"],
  ]) {
    const { light, dark } = await defaultPair();
    edit(light);
    const message = refusalMessage(light, dark);
    assert.ok(message !== undefined, `${label} is refused`);
    assert.ok(message.includes(path), `${label} names ${path}: ${message}`);
  }
});
