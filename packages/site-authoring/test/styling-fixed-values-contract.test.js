import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { runCli } from "../src/cli.js";
import { getAppearanceReference, getFooterReference, getThemeReference } from "../src/presentation-reference.js";
import { decodeTokenPaint } from "../src/token-reach.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

const installedShared = import.meta.resolve("@taprootio/espalier/shared/theme");
const installedCss = (path) => readFileSync(new URL(`../${path}`, installedShared), "utf8");
const source = (path) => readFileSync(monorepoPath(path), "utf8");
const fixed = (reference, name) => {
  const fact = reference.fixedValues.find((entry) => entry.name === name);
  assert.ok(fact, name);
  return fact;
};

function headingDefault(reference, field) {
  const entry = reference.fields.find(({ path }) => path === `settings.${field}`);
  assert.ok(entry, field);
  assert.equal(entry.default, "");
  assert.ok(entry.defaultRendering, field);
  // help appearance names a shared default (sharedValues.<name>); help settings carries it inline.
  return typeof entry.defaultRendering === "string"
    ? reference.sharedValues[entry.defaultRendering.slice("sharedValues.".length)]
    : entry.defaultRendering;
}

async function help(topic, json = false) {
  let output = "";
  let errors = "";
  assert.equal(await runCli({
    arguments_: ["help", topic, ...(json ? ["--json"] : [])],
    environment: {},
    stdout: { write: (chunk) => { output += chunk; } },
    stderr: { write: (chunk) => { errors += chunk; } },
  }), 0, errors);
  if (!json) return output;
  const parsed = JSON.parse(output);
  return parsed.reference ?? parsed;
}

test("published help prints render metadata, an explicit null, and response-only defaults correctly", async () => {
  const settings = (await help("settings", true)).groups.flatMap((group) => group.fields);
  const appearance = (await help("appearance", true)).readOnlyProjections;
  const footer = (await help("footer", true)).messages;
  const logoPath = "settings.lightLogoUrl";
  const urlFields = [
    settings.find((field) => field.path === logoPath),
    appearance.find((field) => field.path === logoPath),
    footer.find((message) => message.name === "FooterSchemeSettings").fields.find((field) => field.name === "logoUrl"),
  ];
  for (const [index, topic] of ["settings", "appearance", "footer"].entries()) {
    const field = urlFields[index];
    const output = await help(topic);
    assert.equal(field.noDefault, true, topic);
    assert.equal(Object.hasOwn(field, "default"), false, topic);
    assert.match(field.renders, /read-only/u, topic);
    assert.match(output, topic === "footer" ? /^  logoUrl +url; read-only; no default$/mu : /settings\.lightLogoUrl[^\n]*no default/u);
    assert.ok(output.includes(`renders: ${field.renders}`), topic);
  }
  const cta = footer.find((message) => message.name === "FooterSettings").fields.find((field) => field.name === "asideCta");
  assert.equal(cta.default, null);
  assert.equal(Object.hasOwn(cta, "noDefault"), false);
  assert.match(await help("footer"), /^  asideCta +FooterLink\|null; default null\n    renders:/mu);
});

test("appearance and footer help publish exactly the fixed styling inventory in text and JSON", async () => {
  const topics = {
    appearance: ["header.logoHeight", "blockFlow.outsideFlowContainers"],
    footer: ["footer.layoutBreakpoints", "footer.linkWeights"],
  };
  for (const [topic, names] of Object.entries(topics)) {
    const reference = await help(topic, true);
    assert.deepEqual(reference.fixedValues.map((fact) => fact.name).sort(), names.sort(), topic);
    const output = await help(topic);
    assert.match(output, /^Fixed values$/mu);
    for (const { name, where, source } of reference.fixedValues) {
      assert.match(where, /\S/u, name);
      assert.match(source, /\S/u, name);
      assert.ok(output.includes(name), `${topic} text includes ${name}`);
    }
  }
  for (const topic of ["settings", "theme"]) {
    assert.equal(Object.hasOwn(await help(topic, true), "fixedValues"), false);
    assert.doesNotMatch(await help(topic), /^Fixed values$/mu);
  }
  const appearance = await help("appearance");
  assert.match(appearance, /Set --esp-header-brand-logo-max-width in theme componentProperties/u);
  assert.match(appearance, /With the default 12rem cap, a 5:1 logo renders at most 2\.4rem \(about 38px\) tall/u);
  for (const output of [await help("footer"), JSON.stringify(await help("footer", true))]) {
    assert.match(output, /64rem \(1024px\)/u);
    assert.match(output, /48rem \(768px\)/u);
    assert.match(output, /content-box width selects the layout\. A 768px viewport stacks/u);
  }
});

test("appearance and settings help show the same before and after defaults in text and JSON", async () => {
  const appearance = await help("appearance", true);
  const settings = await help("settings", true);
  const settingsFields = { fields: settings.groups.flatMap(group => group.fields) };
  const before = headingDefault(appearance, "headingH2SpaceBefore");
  const after = headingDefault(appearance, "headingH2SpaceAfter");
  assert.deepEqual(before, headingDefault(settingsFields, "headingH2SpaceBefore"));
  assert.deepEqual(after, headingDefault(settingsFields, "headingH2SpaceAfter"));
  assert.equal(before.headingStart, "--esp-size-small-to-normal");
  assert.deepEqual(before.blockSpacing, { compact: 0.75, standard: 1, roomy: 1.5 });
  assert.equal(after.headingEnd, "--esp-size-tiny-to-small");
  assert.equal(after.paragraphStart, "--esp-type-normal");
  assert.match(after.where, /collapsed gap is the larger of that margin and the heading’s end margin/u);
  for (const topic of ["appearance", "settings"]) {
    const text = await help(topic);
    for (const value of [before.headingStart, before.where, after.headingEnd, after.paragraphStart, after.where]) {
      assert.ok(text.includes(value), topic);
    }
  }
});

test("footer help describes the installed component properties and aside CTA styles", async () => {
  const reference = await help("footer", true);
  const output = await help("footer");
  const properties = reference.componentProperties.map(({ name }) => name);
  const manifest = JSON.parse(readFileSync(new URL(import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json")), "utf8"));
  // The list is the manifest's settable esp-footer entries, so a new footer property needs no CLI edit.
  assert.deepEqual(
    reference.componentProperties,
    manifest.tokens.filter(({ component, settable }) => component === "esp-footer" && settable === true),
  );
  for (
    const name of [
      "--esp-footer-heading-size",
      "--esp-footer-link-decoration",
      "--esp-footer-link-underline-offset",
      "--esp-footer-link-underline-thickness",
      "--esp-footer-link-hover-bg",
      "--esp-footer-brand-hover-background",
    ]
  ) {
    assert.ok(properties.includes(name), name);
  }
  for (const property of properties) assert.ok(output.includes(property), property);
  assert.deepEqual(reference.linkDefaults.brand.offset, { rest: "auto", hover: "0.18em" });
  assert.equal(reference.linkDefaults.asideCta.decoration.hover, "underline");
  assert.equal(reference.linkDefaults.social.decoration.hover, "none");
  const cta = reference.messages.find((message) => message.name === "FooterSettings").fields
    .find((field) => field.name === "asideCtaStyle");
  assert.deepEqual(cta.values, ["link", "bold-link", "button"]);
  assert.equal(cta.default, "link");
  assert.match(cta.renders, /aside region/u);
  assert.match(output, /normal footer heading size/u);
  const hoverGrow = reference.messages.find((message) => message.name === "FooterSettings").fields
    .find((field) => field.name === "brandHoverGrow");
  assert.equal(hoverGrow.type, "boolean");
  assert.equal(hoverGrow.default, false);
  assert.match(hoverGrow.renders, /hover/u);
  assert.match(reference.usage, /footer push/u);
  assert.ok(output.includes("brandHoverGrow"));
});

test("header logo caps and height factors agree with installed Espalier", () => {
  const css = installedCss("header/esp-header.js");
  const reference = getAppearanceReference();
  const { value: { barBase, brandLogoSize }, where } = fixed(reference, "header.logoHeight");
  const manifest = JSON.parse(readFileSync(new URL(import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json")), "utf8"));
  const width = manifest.tokens.find(({ name }) => name === "--esp-header-brand-logo-max-width");
  assert.equal(width?.settable, true);
  assert.ok(where.includes(width.name));
  const caps = [...css.matchAll(/var\(--esp-header-brand-logo-max-width, (\d+rem)\)/gu)];
  assert.ok(caps.length >= 2, "regular and constrained image rules both use the cap");
  for (const cap of caps) assert.equal(width.default, cap[1]);
  const wideLogoRem = parseFloat(width.default) / 5;
  assert.ok(where.includes(`default ${width.default} cap`));
  assert.ok(where.includes(`${wideLogoRem}rem (about ${Math.round(wideLogoRem * 16)}px)`));
  // Espalier 7.16.0 sizes the logo from the authored bar height, before any plain-control reserve (ESP0289).
  const base = css.match(/--_esp-header-authored-height:\s*var\(--esp-header-height, calc\(([\d.]+) \* var\((--esp-size-[\w-]+)\)\)\)/u);
  assert.deepEqual(barBase, { factor: Number(base?.[1]), token: base?.[2] });
  assert.equal(brandLogoSize.standard, Number(css.match(/calc\(([\d.]+) \* var\(--_esp-header-authored-height\)\)/u)?.[1]));
  assert.match(css, /--_esp-header-expanded-logo-size:\s*calc\(var\(--_esp-header-base-logo-size\) \* var\(--_esp-header-height-multiplier\)\)/u);
  assert.match(css, /--_esp-header-compact-logo-size:\s*calc\(var\(--_esp-header-base-logo-size\) \* var\(--_esp-header-min-height-multiplier\)\)/u);
});

test("published header's bar base and large and full logo factors agree with help", { skip: MONOREPO_ONLY }, () => {
  const generator = source("generator/src/pipeline/base-context/chrome.ts");
  const shell = source("generator/src/templates/page-shell.css");
  const { barBase, brandLogoSize } = fixed(getAppearanceReference(), "header.logoHeight").value;
  const base = shell.match(/--esp-header-height:\s*calc\(([\d.]+) \* var\((--esp-size-[\w-]+)\)\)/u);
  assert.deepEqual(barBase, { factor: Number(base?.[1]), token: base?.[2] });
  assert.equal(brandLogoSize.large, Number(generator.match(/large: "calc\(([\d.]+) \* var\(--esp-header-height\)\)"/u)?.[1]));
  assert.match(generator, /full: "var\(--esp-header-height\)"/u);
  assert.equal(brandLogoSize.full, 1);
});

test("flow and plain-heading help name the actual spacing tokens", () => {
  const reference = getAppearanceReference();
  const plain = fixed(reference, "blockFlow.outsideFlowContainers").value;
  const root = installedCss("root/esp-root.js");
  const margins = root.match(/margin:\s*var\((--esp-size-[\w-]+)\) 0 var\((--esp-size-[\w-]+)\)/u);
  assert.equal(plain.above, margins?.[1]);
  assert.equal(plain.below, margins?.[2]);
  assert.equal(headingDefault(reference, "headingH2SpaceAfter").headingEnd, plain.below);
});

test("the structured page titles use their own documented margins", { skip: MONOREPO_ONLY }, () => {
  const { structuredPageTitle } = fixed(getAppearanceReference(), "blockFlow.outsideFlowContainers").value;
  const css = source("shared/page-header.ts");
  const titleStyle = css.match(/PAGE_HEADER_CSS = `\$\{TITLE\} \{(?<rules>[^}]+)\}/u)?.groups.rules;
  const above = titleStyle?.match(/margin: ([^;]+);/u)?.[1];
  const belowWithoutMetadata = titleStyle?.match(/margin-block-end: ([^;]+);/u)?.[1];
  const gap = css.match(/METADATA_GAP = "calc\(([\d.]+) \* var\((--esp-size-[\w-]+)\) \* var\(--taproot-block-scale, 1\)\)"/u);
  assert.deepEqual(structuredPageTitle, {
    above,
    belowWithoutMetadata,
    metadataGap: { factor: Number(gap?.[1]), token: gap?.[2], scaledBy: "blockSpacing" },
  });
});

test("published flow starts headings and paragraphs from the documented tokens and scalars", { skip: MONOREPO_ONLY }, () => {
  const reference = getAppearanceReference();
  const above = headingDefault(reference, "headingH2SpaceBefore");
  const below = headingDefault(reference, "headingH2SpaceAfter");
  const flow = source("shared/block-flow.ts");
  assert.equal(above.headingStart, flow.match(/margin-block-start:\s*calc\(var\((--esp-size-[\w-]+),/u)?.[1]);
  assert.equal(below.paragraphStart, flow.match(/--taproot-block-gap:\s*calc\(var\((--esp-type-[\w-]+),/u)?.[1]);
  const factors = [...flow.matchAll(/^  (compact|standard|roomy): ([\d.]+),/gmu)];
  assert.equal(factors.length, 3);
  assert.deepEqual(above.blockSpacing, Object.fromEntries(factors.map(([, scale, amount]) => [scale, Number(amount)])));
});

test("footer help uses the installed content-box breakpoints", () => {
  const css = installedCss("footer/esp-footer.js");
  const widths = [...css.matchAll(/@container esp-footer \(max-width: (\d+)rem\)/gu)].map((match) => Number(match[1]));
  assert.equal(widths.length, 2);
  const [wide, stacked] = widths.map((rem) => `${rem}rem (${rem * 16}px)`);
  assert.deepEqual(fixed(getFooterReference(), "footer.layoutBreakpoints").value, {
    wide: `above ${wide}`,
    brandRow: `above ${stacked} through ${wide}`,
    stacked: `${stacked} or less`,
  });
});

test("the footer fit mirror uses the same content-box thresholds", { skip: MONOREPO_ONLY }, () => {
  const css = installedCss("footer/esp-footer.js");
  const [wide, stacked] = [...css.matchAll(/@container esp-footer \(max-width: (\d+)rem\)/gu)].map(
    (match) => Number(match[1]) * 16,
  );
  const fit = source("shared/footer-fit.ts");
  assert.equal(Number(fit.match(/const stacked = a\.width <= (\d+);/u)?.[1]), stacked);
  assert.equal(Number(fit.match(/const middle = !stacked && a\.width <= (\d+);/u)?.[1]), wide);
});

test("help tokens notes the installed header and footer border hairline defaults", async () => {
  const header = installedCss("header/esp-header.js");
  const footer = installedCss("footer/esp-footer.js");
  assert.match(header, /--esp-header-border, solid var\(--esp-color-border\)/u);
  assert.match(header, /--esp-header-border-width, 0 0 var\(--esp-header-border-bottom-width, 1px\) 0\)/u);
  assert.match(footer, /border-block-start: var\(--esp-footer-border, var\(--esp-footer-border-width, 1px\) var\(--esp-footer-border-style, solid\) var\(--esp-footer-border-color, var\(--esp-color-border\)\)\)/u);
  const { tokens: { border }, paintCatalog } = await help("tokens", true);
  const text = await help("tokens");
  const hairlines = border.paintNotes.filter(({ text: note }) => note.includes("hairline"));
  assert.deepEqual(hairlines.map(({ paintIndex, text: note }) => {
    const paint = decodeTokenPaint(paintCatalog, "border", border.paints[paintIndex]);
    assert.ok(text.includes(`    border — ${paint.label} (${paint.part}, ${paint.state})\n      ${note}`));
    return [paint, note];
  }), [
    [{
      token: "--esp-color-border", component: "esp-header", part: "header", state: "default",
      label: "header border value", folder: "header",
    }, "The header bottom hairline uses 1px of the context's border token, or the theme's --esp-header-border-bottom-width."],
    [{
      token: "--esp-color-border", component: "esp-footer", part: "footer", state: "default",
      label: "footer border block start", folder: "footer",
    }, "The footer top hairline uses 1px of the context's border token."],
  ]);

  const contexts = (reference) => reference.groups.flatMap((group) => group.fields).find(({ name }) => name === "contexts");
  const description = contexts(getThemeReference()).description;
  const theme = await help("theme", true);
  const themeText = await help("theme");
  assert.match(description, /help tokens for the header and footer hairlines under border/u);
  assert.equal(contexts(theme).description, description);
  assert.ok(themeText.includes(description));
  const inheritance = "A root pin applies inside every context unless that context pins the token itself.";
  assert.ok(theme.roleResolution.precedence.some((line) => line.includes(inheritance) && line.includes("inherited_pin")));
  assert.ok(themeText.includes(inheritance));
});

test("appearance help reports the named publish defaults for breadcrumb marks", async () => {
  const reference = await help("appearance", true);
  for (const [path, value] of [
    ["settings.breadcrumbSeparator", "arrow-filled"],
    ["settings.breadcrumbTrailEnd", "arrow-down-filled"],
  ]) {
    assert.equal(reference.fields.find((field) => field.path === path)?.default, value);
  }
});
