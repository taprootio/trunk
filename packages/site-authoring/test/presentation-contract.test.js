import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ROLE_DERIVED_INK,
  ROLE_DERIVED_SURFACE,
  ROLE_TOKEN_PLAN,
  SEMANTIC_COLOR_NAMES,
  semanticToCSS,
} from "@taprootio/espalier/shared/theme";

import {
  APPEARANCE_FILES,
  APPEARANCE_FOOTER_FIELDS,
  APPEARANCE_READ_ONLY_FIELDS,
  APPEARANCE_SCALAR_FIELDS,
  validateAppearanceScalarGroup,
} from "../src/appearance-contract.js";
import { HEADING_SPACING_FIELDS, isHeadingSpacing, normalizeHeadingSpacing } from "../src/_shared/block-flow.js";
import { runCli } from "../src/cli.js";
import { LIMITS } from "../src/constants.js";
import {
  FOOTER_EXAMPLE,
  footerDefaults,
  FOOTER_FIELD_INVENTORY,
  FOOTER_LIMITS,
  FOOTER_READ_ONLY_FIELDS,
  footerImageIds,
  projectFooterSettingsForWorkspace,
  validateFooterDocument,
} from "../src/footer-contract.js";
import { computeFooterDraftHash } from "../src/footer-draft-hash.js";
import { parseFooterArtwork } from "../src/_shared/footer-artwork.js";
import {
  assertPresentationExamples,
  getAppearanceReference,
  getFooterReference,
  withSharedValues,
  getThemeReference,
  listThemeComponentGroups,
  THEME_FIELD_NAMES,
  formatPresentationReference,
} from "../src/presentation-reference.js";
import { APPEARANCE_COLOR_CONSTRAINT } from "../src/theme-validation.js";
import {
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../src/settings-catalog.js";
import { decodeTokenPaint } from "../src/token-reach.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

// Server-side sources this package's help must stay aligned with. They exist
// only in the monorepo, so the tests that read them are monorepo-only.
const PROTO_PATH = monorepoPath("protos", "Settings.proto");
const HANDLER_PATH = monorepoPath(
  "api",
  "src",
  "Taproot.Data",
  "Settings",
  "SaveSiteFooterSettingsPipelineHandler.cs",
);
const SITE_SETTINGS_PATH = monorepoPath("api", "src", "Taproot.Domain", "Entities", "SiteSettings.cs");
const IMAGE_PROCESSING_PATH = monorepoPath("shared", "image-processing.json");
// The public theme declaration re-exports EspalierTheme from its core sibling.
// Resolve the entry through the export map so hoisted installs work too.
const THEME_DECLARATION_PATH = new URL("./theme-core.d.ts", import.meta.resolve("@taprootio/espalier/shared/theme"));
const ESPALIER_MANIFEST_PATH = new URL(import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json"));

function declarationFields(source, interfaceName) {
  const start = source.indexOf(`export interface ${interfaceName} {`);
  assert.notEqual(start, -1, `${interfaceName} declaration exists`);
  const end = source.indexOf("\n}", start);
  return [...source.slice(start, end).matchAll(/^ {4}([A-Za-z][A-Za-z0-9]*)\??:/gmu)]
    .map((match) => match[1]);
}

function messageBody(source, messageName) {
  const marker = `message ${messageName} {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${messageName} exists in Settings.proto`);
  let depth = 0;
  for (let index = start + marker.length - 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start + marker.length, index);
  }
  assert.fail(`${messageName} has a closing brace`);
}

function camelCase(value) {
  return value.replace(/_([a-z])/gu, (_, letter) => letter.toUpperCase());
}

function protoFields(source, messageName) {
  return [
    ...messageBody(source, messageName).matchAll(
      /^\s*(?:(?:optional|repeated)\s+)?[A-Za-z][A-Za-z0-9_.<>]*\s+([a-z][a-z0-9_]*)\s*=\s*\d+;/gmu,
    ),
  ].map((match) => camelCase(match[1]));
}

// An empty config home, so a real credential store's recorded release can never make help refuse.
const configHome = mkdtempSync(join(tmpdir(), "taproot-site-presentation-"));
test.after(() => rmSync(configHome, { recursive: true, force: true }));

async function helpText(arguments_) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_,
    environment: { XDG_CONFIG_HOME: configHome, HOME: configHome },
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  });
  assert.equal(exitCode, 0, stderr);
  return stdout;
}

test("help theme finds a property by a name fragment or by its description, in text and JSON (TR01485 F9)", async () => {
  const manifest = JSON.parse(readFileSync(ESPALIER_MANIFEST_PATH, "utf8")).tokens.filter((entry) => entry.settable === true);
  const limit = LIMITS.githubOutputBytes - 512;
  const capture = async (...arguments_) => {
    let stdout = "";
    let stderr = "";
    const exitCode = await runCli({
      arguments_: ["help", "theme", ...arguments_],
      environment: { XDG_CONFIG_HOME: configHome, HOME: configHome },
      stdout: { write: (chunk) => { stdout += chunk; } },
      stderr: { write: (chunk) => { stderr += chunk; } },
    });
    assert.ok(Buffer.byteLength(stdout, "utf8") <= limit, `${arguments_.join(" ")} stays inside the output limit`);
    return { exitCode, stdout, stderr };
  };
  const found = async (...arguments_) => {
    const { exitCode, stdout, stderr } = await capture(...arguments_, "--json");
    assert.equal(exitCode, 0, stderr);
    const { reference, referenceKind } = JSON.parse(stdout);
    assert.equal(referenceKind, "theme-search");
    assert.equal(reference.referenceKind, "theme-search");
    return reference;
  };

  // A name that is no group finds the properties whose name contains it, and names their owning group.
  const glow = manifest.filter(({ name }) => name.startsWith("--esp-heading-glow-")).map(({ name }) => name);
  assert.ok(glow.length > 0);
  const byName = await found("esp-heading");
  assert.equal(byName.searched, "names");
  assert.ok(byName.componentProperties.every(({ name }) => name.includes("esp-heading")));
  assert.deepEqual(byName.componentProperties.filter(({ name }) => glow.includes(name)).map(({ name }) => name).sort(), glow.toSorted());
  assert.ok(byName.componentProperties.filter(({ name }) => glow.includes(name)).every(({ group }) => group === "esp-root"));
  assert.ok(byName.groups.includes("esp-root"));
  assert.equal(byName.matchCount, byName.componentProperties.length);
  const text = await helpText(["help", "theme", "esp-heading"]);
  assert.match(text, /--esp-heading-glow-blur \(esp-root\)/u);
  assert.match(text, /help theme <group>/u);
  // A shared hook's row names the group `help theme <group>` accepts, not a prose label.
  const hook = await helpText(["help", "theme", "esp-blockquote-bar"]);
  assert.match(hook, /--esp-blockquote-bar-color \(shared-hooks\)/u);
  assert.doesNotMatch(hook, /shared hook\)/u);
  assert.equal(JSON.parse((await capture("shared-hooks", "--json")).stdout).reference.group, "shared-hooks");

  // A term that appears only in a description is found by --find and by nothing that reads names alone.
  const term = "soft text shadow";
  const described = manifest.filter(({ name, description }) =>
    description.toLowerCase().includes(term) && !name.toLowerCase().includes(term)).map(({ name }) => name);
  assert.ok(described.includes("--esp-heading-glow-color"));
  const byDescription = await found("--find", term);
  assert.equal(byDescription.searched, "names and descriptions");
  assert.deepEqual(byDescription.componentProperties.map(({ name }) => name).sort(), described.toSorted());
  assert.match(await helpText(["help", "theme", "--find", term]), /--esp-heading-glow-color \(esp-root\)\n {4}Glow color/u);
  // A padded term matches and echoes as its trimmed self: the padding adds no bytes to the title, search or usage.
  const padded = await found("--find", `${" ".repeat(2000)}${term}${" ".repeat(2000)}`);
  assert.deepEqual(padded.componentProperties, byDescription.componentProperties);
  assert.deepEqual([padded.title, padded.search, padded.usage], [byDescription.title, byDescription.search, byDescription.usage]);
  const unmatched = await capture("--find", "  zzz-no-such-property  ");
  assert.match(JSON.parse(unmatched.stdout).error.message ?? unmatched.stderr, /mentions 'zzz-no-such-property'\./u);
  const nameOnly = await capture(term);
  assert.equal(nameOnly.exitCode, 2);
  assert.equal(JSON.parse(nameOnly.stdout).error.code, "help.theme_component_unknown");
  assert.match(nameOnly.stderr, /help theme --find <text>/u);

  // The broadest search answers inside the output limit (checked by `capture`), saying when it cut the list.
  const broad = await found("--find", "e");
  assert.equal(broad.truncated === true, broad.componentProperties.length < broad.matchCount);
  assert.equal((await capture("--find", "e")).exitCode, 0);

  // An exact group name still answers with the group alone, and a property pasted as written is a search.
  for (const group of ["esp-header", "esp-root"]) {
    const exact = JSON.parse((await capture(group, "--json")).stdout);
    assert.equal(exact.referenceKind, "theme-component");
    assert.equal(exact.reference.group, group);
  }
  assert.deepEqual((await found("--esp-heading-glow-blur")).componentProperties.map(({ name }) => name), ["--esp-heading-glow-blur"]);

  // --find belongs to 'help theme' alone, takes exactly one text, and a search with no hit is the usual error.
  for (const arguments_ of [["esp-header", "--find", "glow"], ["--find"], ["--find", "--json"], ["--find", "a", "--find", "b"]]) {
    const refused = await capture(...arguments_);
    assert.equal(refused.exitCode, 2, arguments_.join(" "));
    assert.equal(JSON.parse(refused.stdout).error.code, "help.usage", arguments_.join(" "));
  }
  const otherTopic = await runCli({
    arguments_: ["help", "pages", "--find", "glow"], environment: {}, stdout: { write: () => {} }, stderr: { write: () => {} },
  });
  assert.equal(otherTopic, 2);
  const none = await capture("--find", "zzz-no-such-property");
  assert.equal(none.exitCode, 2);
  assert.equal(JSON.parse(none.stdout).error.code, "help.theme_property_unknown");
});

function csharpIntegerConstant(source, name) {
  const match = source.match(new RegExp(`public const int ${name} = ([0-9_]+);`, "u"));
  assert.ok(match, `${name} remains a public integer contract constant`);
  return Number(match[1].replaceAll("_", ""));
}

test("the presentation references expose examples accepted by their executable validators", async () => {
  await assert.doesNotReject(() => assertPresentationExamples());
  const normalizedFooter = validateFooterDocument(FOOTER_EXAMPLE);
  assert.equal(normalizedFooter.featureImage.alt, FOOTER_EXAMPLE.featureImage.alt);
  assert.equal(normalizedFooter.light.backgroundPresentation, "FOOTER_BACKGROUND_PRESENTATION_COVER");
});

test("theme help covers every installed EspalierTheme field exactly once with current vocabulary", () => {
  // contrastTargetSources is Espalier's derived provenance on a resolved theme; an author never sets it.
  const declared = declarationFields(readFileSync(THEME_DECLARATION_PATH, "utf8"), "EspalierTheme")
    .filter((name) => name !== "contrastTargetSources");
  assert.deepEqual(new Set(THEME_FIELD_NAMES), new Set(declared));

  const reference = getThemeReference();
  const documented = reference.groups.flatMap((group) => group.fields.map((field) => field.name));
  assert.deepEqual(new Set(documented), new Set(declared));
  assert.equal(documented.length, new Set(documented).size);
  assert.deepEqual(reference.vocabulary.roles, ["canvas", "ink", "accent", "action", "structure"]);
  assert.deepEqual(reference.vocabulary.dataSeries, [
    "series1",
    "series2",
    "series3",
    "series4",
    "series5",
    "series6",
    "series7",
    "series8",
  ]);
  assert.doesNotMatch(JSON.stringify(reference), /surfaceRole|foregroundRole|Espalier 3/iu);
});

test("theme help publishes the installed settable properties, including shared hooks", async () => {
  const expected = JSON.parse(readFileSync(ESPALIER_MANIFEST_PATH, "utf8")).tokens.filter((entry) => entry.settable === true);
  const stripped = expected.map(({ category: _category, settable: _settable, ...entry }) => entry);
  const help = async (...terms) => {
    let stdout = "";
    let stderr = "";
    const exitCode = await runCli({
      arguments_: ["help", "theme", ...terms, "--json"],
      environment: {},
      stdout: { write: (chunk) => { stdout += chunk; } },
      stderr: { write: (chunk) => { stderr += chunk; } },
    });
    assert.equal(exitCode, 0, stderr);
    // TR01464: keep room for the next addition, so it fails here before the output limit does.
    assert.ok(Buffer.byteLength(stdout, "utf8") <= LIMITS.githubOutputBytes - 512);
    return JSON.parse(stdout).reference;
  };
  // TR01476: the default response indexes each component; its detail answers return the full entries.
  const index = await help();
  assert.equal(index.componentProperties, undefined);
  assert.equal(index.componentPropertyGroups.reduce((total, group) => total + group.count, 0), expected.length);
  const detailed = [];
  for (const group of index.componentPropertyGroups) {
    assert.equal(group.helpCommand, `taproot-site help theme ${group.group}`);
    const detail = await help(group.group);
    assert.equal(detail.referenceKind, "theme-component");
    assert.deepEqual(detail.componentProperties.map(({ name }) => name), group.properties);
    detailed.push(...detail.componentProperties);
  }
  assert.deepEqual(
    detailed.toSorted((a, b) => a.name.localeCompare(b.name)),
    stripped.toSorted((a, b) => a.name.localeCompare(b.name)),
  );
  assert.deepEqual(
    index.componentPropertyGroups.find(({ group }) => group === "shared-hooks").properties,
    expected.filter((entry) => entry.category === "shared-hook").map(({ name }) => name),
  );
  const unknown = await runCli({
    arguments_: ["help", "theme", "esp-nope"], environment: {}, stdout: { write: () => {} }, stderr: { write: () => {} },
  });
  assert.equal(unknown, 2);
  // The public export and the text listing stay complete.
  const reference = getThemeReference();
  assert.deepEqual(reference.componentProperties, expected);
  assert.ok(reference.componentProperties.some((entry) => entry.component === undefined));
  const badgeColors = new Set(reference.componentProperties
    .filter(({ component, syntax }) => component === "esp-badge" && syntax === "color").map(({ name }) => name));
  for (const name of ["--esp-badge-background", "--esp-badge-border-color", "--esp-badge-color"]) {
    assert.ok(badgeColors.has(name), name);
  }
  const states = ["link", "link-hover", "link-focus"];
  if (expected.some(({ name }) => name === "--esp-badge-link-color")) {
    for (const state of states) assert.ok(badgeColors.has(`--esp-badge-${state}-color`), state);
  }
  if (expected.some(({ name }) => name === "--esp-badge-link-focus-ring-color")) {
    assert.ok(badgeColors.has("--esp-badge-link-focus-ring-color"));
    for (const state of states) {
      for (const property of ["background", "border-color"]) {
        const name = `--esp-badge-${state}-${property}`;
        assert.ok(badgeColors.has(name), name);
      }
    }
  }
  const breadcrumbSize = reference.componentProperties.find((entry) => entry.name === "--esp-breadcrumb-separator-size");
  assert.ok(breadcrumbSize);
  const breadcrumbStroke = reference.componentProperties.find((entry) => entry.name === "--esp-breadcrumb-separator-stroke-width");
  assert.ok(breadcrumbStroke);

  const text = formatPresentationReference(reference);
  assert.match(text, /^Elevation$/mu);
  assert.match(text, /three levels/u);
  assert.match(text, /interaction press/u);
  assert.match(text, /"--esp-shadow-2-geometry": "4px 4px 0"/u);
  assert.match(text, /^Component properties$/mu);
  assert.match(text, /componentProperties at a scheme root or within one of its contexts/u);
  assert.match(text, /semantic token name.*"source":"analogous-left","lightness":"border"/u);
  assert.match(text, /takes no hex literal.*anchors.*tones.*"source":"anchor:<name>","lightness":"tone:<name>"/u);
  assert.match(text, /Taproot paints the --esp-table-\* properties and supplies their fallbacks/u);
  assert.match(text, /same lengths and keywords in both schemes to keep layout and decoration consistent/u);
  assert.match(text, /An omitted value uses the scheme root and then the listed default/u);
  const logo = expected.find((entry) => entry.name === "--esp-header-brand-logo-max-width");
  assert.ok(text.includes(`${logo.name} (${logo.component})\n    ${logo.description}\n`));
  assert.match(text, /CSS default 12rem\. Authored syntax length\. Range 4rem to 32rem/u);
  assert.match(text, /Allowed values small, normal, medium, big, large/u);
  assert.match(text, /Pairs with --esp-breadcrumb-hover-background at APCA Lc 75/u);
  assert.match(text, /--esp-blockquote-bar-color \(shared hook\)/u);
  const wanted = ["--esp-blockquote-bar-color", "--esp-blockquote-glyph-color",
    ...[1, 2, 3, 4].map((level) => `--esp-heading-${level}-color`)];
  assert.ok(wanted.every((name) => reference.componentProperties.some((entry) => entry.name === name)));
  // Espalier 7.6.0's settable properties reach help theme from the manifest alone (TR01411, TR01414–TR01416).
  const added = [
    "--esp-menu-item-hover-indicator-color", "--esp-menu-item-active-indicator-color",
    ...[1, 2, 3].map((level) => `--esp-shadow-${level}-geometry`),
    "--esp-box-shadow", "--esp-button-shadow", "--esp-button-border-width", "--esp-button-press-offset",
    "--esp-ordered-list-marker-style", "--esp-list-marker-color",
    "--esp-blockquote-bar-width", "--esp-blockquote-shadow", "--esp-blockquote-font-family",
    ...[1, 2, 3, 4].map((level) => `--esp-heading-${level}-mark-color`), "--esp-heading-mark-height",
    "--esp-code-border-style", "--esp-code-border-color", "--esp-code-background",
    "--esp-footer-brand-hover-background", "--esp-footer-link-hover-bg", "--esp-section-decoration-repeat",
  ];
  assert.deepEqual(added.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
  // Espalier 7.7.0 adds these (TR01418–TR01421); they reach help theme from the manifest alone.
  const addedIn770 = [
    "--esp-button-hover-offset", "--esp-button-hover-shadow", "--esp-button-focus-color",
    "--esp-button-focus-width", "--esp-button-focus-offset",
    "--esp-blockquote-frame", "--esp-blockquote-glyph-size", "--esp-blockquote-surface",
    "--esp-code-border-width", "--esp-code-shadow", "--esp-ordered-list-marker-frame",
    "--esp-footer-heading-background",
  ];
  if (["7.7.0", "7.8.0", "7.9.0", "7.10.0", "7.13.0", "7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn770.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
  }
  // Espalier 7.8.0 adds these (TR01425); the rows reach help theme from the manifest, and the footer one reaches help footer.
  const addedIn780 = [
    "--esp-button-shadow-color", "--esp-button-outline-background", "--esp-button-outline-border-color",
    "--esp-footer-heading-color",
  ];
  if (["7.8.0", "7.9.0", "7.10.0", "7.13.0", "7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn780.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
    for (const name of addedIn780) assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
    assert.ok(text.includes("--esp-footer-heading-color (esp-footer)"));
    assert.match(text, /--esp-button-shadow-color recolors the theme elevation levels used for button rest and hover.*focus glow keep the theme's shadow color.*raw CSS shadow keeps its declared color.*outline button casts the theme shadow only when the theme sets --esp-button-outline-background in componentProperties/u);
    const footerHelp = await helpText(["help", "footer"]);
    assert.ok(footerHelp.includes("--esp-footer-heading-color (esp-footer)"), "help footer lists the footer heading color");
    const heroHelp = await helpText(["help", "component", "hero-section"]);
    assert.match(heroHelp, /secondary action is an outline button by default.*only when the theme sets --esp-button-outline-background.*solid style it keeps the theme shadow/u);
    assert.match(heroHelp, /fits the resting label and border to the fill.*border color sets the resting border with or without a fill.*only when the theme sets --esp-button-outline-background/u);
  }
  // Espalier 7.9.0 adds these (TR01435, jereme.net feedback); they reach help theme from the manifest alone.
  const addedIn790 = [
    "--esp-byline-color", "--esp-header-shadow", "--esp-header-border-bottom-width", "--esp-footer-bottom-size",
    "--esp-badge-shape", "--esp-button-outline-hover-background",
  ];
  if (["7.9.0", "7.10.0", "7.13.0", "7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn790.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
    for (const name of addedIn790) assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
  }
  // Espalier 7.10.0 adds the filled button border color (TR01439, jereme.net feedback).
  if (["7.10.0", "7.13.0", "7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.ok(reference.componentProperties.some((entry) => entry.name === "--esp-button-border-color"));
    assert.ok(text.includes("--esp-button-border-color ("), "help theme lists --esp-button-border-color");
  }
  // Espalier 7.13.0 adds the table frame hooks (ESP0280) and carries 7.11.0's preformatted-code hooks.
  const addedIn7130 = [
    "--esp-table-border-width", "--esp-table-shadow", "--esp-pre-background", "--esp-pre-color", "--esp-pre-shadow",
  ];
  if (["7.13.0", "7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn7130.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
    for (const name of addedIn7130) assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
  }
  // Espalier 7.14.0 adds the table frame style and color and the grid and header lines (ESP0282, TR01464).
  const addedIn7140 = [
    "--esp-table-border-style", "--esp-table-border-color",
    ...["grid", "header-divider", "header-separator"].flatMap((part) =>
      ["width", "style", "color"].map((aspect) => `--esp-table-${part}-${aspect}`)
    ),
  ];
  if (["7.14.0", "7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn7140.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
    for (const name of addedIn7140) assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
  }
  // Espalier 7.15.0 adds these (ESP0285 to ESP0287, TR01476); they reach help theme from the manifest alone.
  const addedIn7150 = [
    "--esp-breadcrumb-background", "--esp-breadcrumb-border-color", "--esp-breadcrumb-border-width", "--esp-breadcrumb-shape",
    "--esp-button-shape",
    "--esp-header-button-background", "--esp-header-button-color", "--esp-header-button-border-color",
    "--esp-header-button-border-width", "--esp-header-button-shadow", "--esp-header-button-shape",
    "--esp-heading-glow-color", "--esp-heading-glow-blur", "--esp-heading-glow-opacity",
    "--esp-image-border-color", "--esp-image-overlay-color",
    "--esp-info-background", "--esp-info-color", "--esp-info-border-color", "--esp-info-border-width",
    "--esp-info-border-style", "--esp-info-icon-color",
    ...[1, 2, 3].map((level) => `--esp-shadow-${level}-opacity`),
  ];
  if (["7.15.0", "7.16.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    assert.deepEqual(addedIn7150.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);
    for (const name of addedIn7150) {
      assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
      // The pointer paragraph names each property, so a designer finds it by component without the manifest.
      assert.ok(reference.newerProperties.some((line) => line.includes(`${name},`) || line.includes(`${name}.`)), `help theme points at ${name}`);
    }
  }
  const headerControls = ["--esp-header-button-style", "--esp-header-plain-icon-color"];
  const addedIn7160 = [
    "--esp-footer-border-width", "--esp-footer-border-style", "--esp-footer-border-color",
    "--esp-footer-bottom-border-width", "--esp-footer-bottom-border-style", "--esp-footer-bottom-border-color",
  ];
  for (const name of [...headerControls, ...addedIn7160]) {
    assert.ok(reference.componentProperties.some((entry) => entry.name === name), name);
    assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
  }
  const headerLine = reference.newerProperties.find((line) => line.startsWith("Header controls"));
  for (const name of headerControls) assert.ok(headerLine.includes(name), `help theme points at ${name}`);
  assert.match(headerLine, /theme toggle, menu and search.*3:1.*layer 2 in the header bar.*layer 1 for the full-screen drawer's close control.*both schemes.*before scroll/u);
  const { default: defaultStyle, allowedValues } = reference.componentProperties.find(({ name }) => name === headerControls[0]);
  assert.equal(defaultStyle, "button");
  assert.deepEqual(allowedValues, ["button", "plain"]);
  for (const name of ["--esp-header-theme-toggle-style", "--esp-header-menu-button-style"]) {
    assert.ok(!reference.componentProperties.some((entry) => entry.name === name), name);
  }
  const searchHelp = await helpText(["help", "theme", "--find", "search"]);
  assert.ok(searchHelp.includes("--esp-header-button-style (esp-header)"));
  if (["7.17.0", "7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    const decorationProperties = [
      "--esp-breadcrumb-padding-block", "--esp-breadcrumb-padding-inline", "--esp-breadcrumb-gap",
      "--esp-info-link-decoration", "--esp-info-link-underline-offset", "--esp-info-link-underline-thickness",
      "--esp-info-icon-display", "--esp-info-icon-position", "--esp-info-heading-size",
      "--esp-button-font-family", "--esp-button-font-size", "--esp-badge-font-family", "--esp-badge-size",
      "--esp-overline-letter-spacing", "--esp-section-band-background", "--esp-section-band-border-width",
      "--esp-section-band-border-style", "--esp-section-band-border-color",
    ];
    for (const name of decorationProperties) {
      assert.ok(reference.componentProperties.some((entry) => entry.name === name), name);
      assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
    }
  }
  if (["7.18.0", "8.0.0", "8.1.0", "8.1.1", "8.1.2"].includes(reference.espalierVersion)) {
    const compactBreadcrumbs = [
      "--esp-breadcrumb-compact-padding-block", "--esp-breadcrumb-compact-padding-inline",
      "--esp-breadcrumb-compact-gap", "--esp-breadcrumb-compact-shape",
    ];
    const compactHelp = await helpText(["help", "theme", "--find", "breadcrumb-compact"]);
    for (const name of compactBreadcrumbs) {
      assert.ok(reference.componentProperties.some((entry) => entry.name === name), name);
      assert.ok(text.includes(`${name} (`), `help theme lists ${name}`);
      assert.ok(compactHelp.includes(`${name} (`), `help theme --find lists ${name}`);
    }
    assert.match(compactHelp, /unframed.*50em/u);
  }
  const guidance = reference.headingAndQuoteColors.join(" ");
  assert.match(guidance, /native h1–h4 under esp-root.*published page title.*recipe card title/u);
  assert.match(guidance, /form block[^.]*h3 color/u);
  assert.match(guidance, /product, card, feature and post titles[^.]*--esp-color-headings/u);
  assert.match(guidance, /over an image[^.]*overlay/u);
  assert.match(guidance, /poster card title[^.]*body text[^.]*fitted heading ink/u);
  assert.match(guidance, /chrome headings[^.]*semantic headings color/u);
  assert.match(guidance, /authored h3 as h3.*normalizes it to h2.*h2 color/u);
  assert.match(guidance, /glyph follows the bar when unset.*quote fill defaults to layer 1.*--esp-blockquote-surface/u);
  assert.match(guidance, /--esp-blockquote-font-family sets the font of the quote's own paragraphs and lists/u);
  assert.match(guidance, /guidance about the per-level heading tokens.*--esp-footer-heading-color sets the footer heading ink/u);
  assert.match(guidance, /native --esp-heading-N-color overrides.*footer heading color is checked at WCAG 4\.5:1.*footer surface.*heading fill/u);
  assert.match(guidance, /background at APCA Lc 60.*recipe card paints on layer1.*lower contrast/u);
  for (const line of reference.headingAndQuoteColors) assert.ok(text.includes(line));
});

test("help tokens stays within the output limit and decodes to the released paints and role plan", async () => {
  const { tokens: manifest } = JSON.parse(readFileSync(ESPALIER_MANIFEST_PATH, "utf8"));
  const templateReachPath = MONOREPO_ONLY
    ? new URL("../src/_shared/template-token-reach.json", import.meta.url)
    : monorepoPath("shared", "template-token-reach.json");
  // The package leaves out what only Taproot Lab paints.
  const templatePaints = JSON.parse(readFileSync(templateReachPath, "utf8")).filter(({ label }) => !label.startsWith("Lab "));
  const derivations = new Map(Object.entries(ROLE_TOKEN_PLAN).flatMap(([role, slots]) =>
    Object.entries(slots).flatMap(([slot, mappings]) => mappings.map(([name, stop]) => {
      const derived = ROLE_DERIVED_INK.has(`${role}.${slot}`) || ROLE_DERIVED_SURFACE.has(`${role}.${slot}`);
      return [name, { role, slot, defaultStop: derived ? "derived per scheme" : stop }];
    }))
  ));
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: ["help", "tokens", "--json"],
    environment: {},
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  });
  assert.equal(exitCode, 0, stderr);
  assert.ok(Buffer.byteLength(stdout, "utf8") < LIMITS.githubOutputBytes);
  const { topic, tokens, paintCatalog, pinning } = JSON.parse(stdout);
  assert.equal(topic, "tokens");
  assert.deepEqual(Object.keys(tokens), SEMANTIC_COLOR_NAMES);
  for (const [name, entry] of Object.entries(tokens)) {
    const cssName = semanticToCSS(name);
    const expected = manifest.find(({ name }) => name === cssName).paints;
    assert.deepEqual(entry.derivation, derivations.get(name) ?? null, name);
    assert.deepEqual(entry.paints.map((row) => decodeTokenPaint(paintCatalog, name, row)), [
      ...expected,
      ...templatePaints.filter(({ token }) => token === cssName),
    ], name);
  }
  const expectedNotes = {
    border: [["blockquote", "--esp-blockquote-bar-color"], ["quote-mark", "--esp-blockquote-glyph-color"]],
    headings: [1, 2, 3, 4].map((level) => [`h${level}`, `--esp-heading-${level}-color`]),
  };
  for (const [name, expected] of Object.entries(expectedNotes)) {
    for (const [part, override] of expected) {
      const note = tokens[name].paintNotes.find(({ text }) => text.includes(override));
      assert.ok(note, override);
      const paint = decodeTokenPaint(paintCatalog, name, tokens[name].paints[note.paintIndex]);
      assert.equal(paint.component, "esp-root");
      assert.equal(paint.part, part);
    }
  }
  assert.equal(tokens.dangerText.derivation, null);
  assert.match(tokens.dangerText.note, /status color outside the role plan/iu);

  stdout = "";
  assert.equal(await runCli({
    arguments_: ["help", "tokens"],
    environment: {},
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  }), 0, stderr);
  assert.match(stdout, /^What each token paints$/mu);
  assert.match(stdout, /^  esp-root$/mu);
  assert.match(stdout, /^  shadow +structure\.color — shadow$/mu);
  assert.match(stdout, /^  actionBackground +action\.color — derived per scheme$/mu);
  assert.match(stdout, /^  actionText +action\.ink — derived per scheme$/mu);
  assert.match(pinning, /structure drives both border and shadow.*semanticMappings.*explicitMappingTokens.*colors it alone\./u);
  assert.ok(stdout.includes(pinning));
  for (const [name, expected] of Object.entries(expectedNotes)) {
    for (const [, override] of expected) {
      const note = tokens[name].paintNotes.find(({ text }) => text.includes(override));
      assert.ok(stdout.includes(note.text));
    }
  }
});

test("a caller can edit published breadcrumb choices without narrowing the contract", () => {
  const choices = (reference) => reference.fields.find((field) => field.path === "settings.breadcrumbSeparator").values;
  const first = choices(getAppearanceReference());
  first.splice(1, 1);
  assert.deepEqual(first, ["arrow-filled", "line-arrow", "slash", "none"]);
  assert.deepEqual(choices(getAppearanceReference()), ["arrow-filled", "chevron", "line-arrow", "slash", "none"]);
});

test("the CLI heading fields accept the canonical quarter-step grid and refuse neighboring values", () => {
  const { minimum, maximum, step, invalid } = JSON.parse(readFileSync(
    new URL("./fixtures/_shared/heading-spacing-corpus.json", import.meta.url),
    "utf8",
  ));
  const styleFields = APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const defaults = Object.fromEntries(styleFields.map(({ name, default: value }) => [name, value]));
  const name = "headingH2SpaceBefore";
  const validate = value => validateAppearanceScalarGroup(SETTINGS_TYPE_TAPROOT_STYLES, {
    ...defaults, [name]: value,
  }, new Set());
  const grid = Array.from({ length: (maximum - minimum) / step + 1 }, (_, index) => String(minimum + index * step));
  assert.equal(grid.length, 25);
  for (const value of grid) {
    assert.equal(validate(value)[name], value);
    assert.equal(normalizeHeadingSpacing(value), value);
  }
  for (const value of [...invalid, 0, 2.5, null]) {
    assert.equal(isHeadingSpacing(value), false);
    assert.equal(normalizeHeadingSpacing(value), "");
    if (value !== "") {
      assert.throws(() => validate(value), { code: "theme.setting_invalid", field: "taproot-styles.headingH2SpaceBefore" });
    }
  }
  assert.equal(validate("")[name], "");
});

test("appearance help describes heading settings, rendered levels, and boundaries", () => {
  const reference = getAppearanceReference();
  const headings = reference.fields.filter(field => field.type === "heading-spacing");
  assert.deepEqual(headings.map(({ path }) => path), HEADING_SPACING_FIELDS.map(name => `settings.${name}`));
  for (const field of headings) {
    assert.equal(field.file, "settings/taproot-styles.json");
    assert.equal(field.default, "");
    assert.equal(field.optional, undefined);
    assert.deepEqual([field.minimum, field.maximum, field.step], [0, 6, 0.25]);
    assert.match(field.renders, /spacing follows the rendered heading level/u);
  }
  const contract = reference.blockSpacingContract;
  assert.match(contract, /Page preview styles its authored levels. Published pages and staged server preview use the normalized published outline/u);
  assert.match(contract, /before value takes precedence over the previous heading’s after value, including zero/u);
  assert.match(contract, /Content edges and boundaries beside banners, spacers, layout-empty blocks or unclassified elements/u);
  assert.match(contract, /A flow with a float or an inheriting image whose effective placement is unknown/u);
  assert.match(contract, /adopted content or an integration placement keeps the preset throughout its sections and columns/u);
  assert.match(contract, /Headings outside authored flows, such as generated introductions and managed static output, keep their original geometry/u);
  assert.match(contract, /headingH1SpaceAfter also customizes the gap to the first metadata row/u);
  assert.match(headings.find(field => field.path === "settings.headingH1SpaceAfter").renders, /titles to the first metadata row/u);
  assert.ok(formatPresentationReference(reference).includes(contract));
});

test("appearance help is derived from the same ordered registries theme push executes", () => {
  const reference = getAppearanceReference();
  const expected = [
    {
      file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
      path: "settings.lightTheme",
      defaultReference: "taproot-site help settings",
      type: "complete-espalier-theme",
    },
    {
      file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
      path: "settings.darkTheme",
      defaultReference: "taproot-site help settings",
      type: "complete-espalier-theme",
    },
    ...APPEARANCE_SCALAR_FIELDS.map((field) => ({
      file: APPEARANCE_FILES[field.settingsType],
      path: `settings.${field.name}`,
      type: field.type,
      ...(field.values ? { values: field.values } : {}),
      ...(field.minimum !== undefined ? { minimum: field.minimum, maximum: field.maximum } : {}),
      ...(field.maximumLength !== undefined ? { maximumLength: field.maximumLength } : {}),
      ...(field.step !== undefined ? { step: field.step } : {}),
      ...(field.optional ? { optional: true } : {}),
      ...(field.type === "footer-artwork" ? { default: [] } : {}),
      ...(field.allowedTokens
        ? {
          allowedTokens: [...field.allowedTokens],
          customForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
          maximumLength: APPEARANCE_COLOR_CONSTRAINT.maximumLength,
        }
        : {}),
      ...(field.type === "footer-artwork" ? {} : { default: field.default ?? null }),
    })),
    ...APPEARANCE_FOOTER_FIELDS.map(field => ({
      file: field.file,
      path: field.path,
      type: field.type,
      ...(field.values ? { values: field.values } : {}),
      optional: field.optional,
      default: field.default,
    })),
  ];
  // The prose and rendering metadata are covered by the settings and styling reference tests.
  assert.deepEqual(
    reference.fields.map((field) => withSharedValues(reference, field)).map(({
      appLabel: _label,
      description: _description,
      renders: _renders,
      defaultRendering: _rendering,
      sizes: _sizes,
      viewportWidths: _widths,
      referenceRootPixels: _root,
      ...field
    }) => {
      if (field.type === "complete-espalier-theme") delete field.default;
      return field;
    }),
    expected,
  );
  assert.deepEqual(reference.readOnlyProjections.map(({ file, path }) => ({ file, path })), APPEARANCE_READ_ONLY_FIELDS);
  assert.match(reference.logoContract, /lightCompactLogoId/u);
  assert.match(reference.headerWidthContract, /'wide' moves them to the viewport edges/u);
  assert.match(reference.headerWidthContract, /headerLayout 'centered-menu'/u);
  assert.match(reference.breadcrumbContract, /^On Standard sites, published breadcrumb trails show folder ancestors only/u);
  assert.match(reference.breadcrumbContract, /at least two folder ancestors/u);
  assert.match(reference.breadcrumbContract, /--esp-breadcrumb-separator-size/u);
  assert.equal(reference.atomic, true);
  assert.equal(reference.changeSet.length, 4);
  const publishingChanges = reference.changeSet.find((step) => step.includes("settings/site-publishing-preferences.json"));
  assert.match(publishingChanges, /recipeJumpControl, recipeTagsIcon, recipeTagsContent, tag bar colors, pageTagBadges/u);
  assert.match(publishingChanges, /"listingCardLayout": "below", "listingCardImageShape": "arch"/u);
  assert.match(publishingChanges, /place review contexts, Save button style and alignment, form box, in-text image and album layout, and optional destination maps/u);
  assert.match(reference.revision, /theme\.concurrent_modification/u);
  assert.match(reference.revision, /includes recipeJumpControl, recipeTagsIcon, pageTagBadges and the form box, in-text image and album layout settings when they differ from their defaults/u);
  assert.match(reference.revision, /other publishing scalars are outside the revision/u);
  const text = formatPresentationReference(reference);
  assert.ok(text.includes(publishingChanges));
  assert.match(text, /includes recipeJumpControl, recipeTagsIcon, pageTagBadges and the form box, in-text image and album layout settings when they differ from their defaults/u);
  assert.match(reference.dryRun, /--dry-run/u);
  assert.match(reference.retry, /applied=false/u);
  assert.doesNotMatch(JSON.stringify(reference), /completedWrites|non-atomic/u);
  assert.deepEqual(reference.sharedValues.colorCustomForms, APPEARANCE_COLOR_CONSTRAINT.customForms);
  for (const field of reference.fields.filter((item) => item.type === "appearance-color")) {
    assert.ok(field.allowedTokens.length > 0, field.path);
    assert.equal(field.customForms, "sharedValues.colorCustomForms", field.path);
    assert.equal(field.maximumLength, 128, field.path);
  }
});

test("footer help field inventory stays mechanically aligned with Settings.proto", { skip: MONOREPO_ONLY }, () => {
  const proto = readFileSync(PROTO_PATH, "utf8");
  for (const [messageName, fields] of Object.entries(FOOTER_FIELD_INVENTORY)) {
    assert.deepEqual(protoFields(proto, messageName), fields, messageName);
  }

  const reference = getFooterReference();
  // The table fallback sentence belongs to help theme only (TR01464).
  assert.doesNotMatch(formatPresentationReference(reference), /Taproot paints the --esp-table/u);
  assert.equal(
    reference.workspaceFile,
    APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES],
  );
  assert.deepEqual(
    Object.fromEntries(reference.messages.map((message) => [message.name, message.fields.map((field) => field.name)])),
    FOOTER_FIELD_INVENTORY,
  );
  assert.deepEqual(reference.readOnlyProjections, FOOTER_READ_ONLY_FIELDS);
  for (
    const field of reference.messages.find((message) => message.name === "FooterSchemeSettings").fields
      .filter((item) => item.type === "appearance-color")
  ) {
    assert.ok(field.allowedTokens.length > 0, field.name);
    assert.deepEqual(field.customForms, APPEARANCE_COLOR_CONSTRAINT.customForms, field.name);
    assert.equal(field.maximumLength, 128, field.name);
  }
  for (const path of FOOTER_READ_ONLY_FIELDS) {
    const [container, field] = path.split(".");
    const messageName = container === "featureImage" ? "FooterFeatureImageSettings" : "FooterSchemeSettings";
    assert.equal(
      reference.messages.find((message) => message.name === messageName).fields
        .find((item) => item.name === field).readOnly,
      true,
      path,
    );
  }
});

test("footer limits stay aligned with the server and shared image-processing source of truth", { skip: MONOREPO_ONLY }, () => {
  const handler = readFileSync(HANDLER_PATH, "utf8");
  const constants = {
    linkColumns: "MaxLinkColumns",
    brandSpanMax: "MaxBrandSpan",
    asideSpanMax: "MaxAsideSpan",
    columnSpanMax: "MaxColumnSpan",
    linkGroups: "MaxLinkGroups",
    groupsPerColumn: "MaxGroupsPerColumn",
    linksPerGroup: "MaxLinksPerGroup",
    bottomLinks: "MaxBottomLinks",
    socialLinks: "MaxSocialLinks",
    richTextParagraphs: "MaxRichTextParagraphs",
    richTextRuns: "MaxRichTextRuns",
    groupHeadingLength: "GroupHeadingMaxLength",
    asideHeadingLength: "AsideHeadingMaxLength",
    asideBodyLength: "AsideBodyMaxLength",
    linkLabelLength: "LinkLabelMaxLength",
    bottomTextLength: "BottomTextMaxLength",
    featureImageAltLength: "FeatureImageAltMaxLength",
    externalUrlLength: "ExternalUrlMaxLength",
  };
  for (const [localName, serverName] of Object.entries(constants)) {
    assert.equal(FOOTER_LIMITS[localName], csharpIntegerConstant(handler, serverName), localName);
  }

  const repeat = JSON.parse(readFileSync(IMAGE_PROCESSING_PATH, "utf8")).onDemandDelivery.footerRepeatHeight;
  assert.deepEqual(
    {
      min: FOOTER_LIMITS.backgroundRepeatHeightMinimum,
      max: FOOTER_LIMITS.backgroundRepeatHeightMaximum,
      step: FOOTER_LIMITS.backgroundRepeatHeightStep,
      default: FOOTER_LIMITS.backgroundRepeatHeightDefault,
    },
    repeat,
  );
  assert.match(
    readFileSync(SITE_SETTINGS_PATH, "utf8"),
    new RegExp(`MaxAdditionalTopPaddingRem = ${FOOTER_LIMITS.additionalTopPaddingRemMaximum};`, "u"),
  );
});

test("footer spans validate independently as integers and have no total track cap", async (context) => {
  for (const [field, maximum] of [["brandSpan", FOOTER_LIMITS.brandSpanMax], ["asideSpan", FOOTER_LIMITS.asideSpanMax], ["span", FOOTER_LIMITS.columnSpanMax]]) {
    for (const invalid of [0, maximum + 1, -1, 1.5, null, "1"]) {
      await context.test(`${field} refuses ${JSON.stringify(invalid)}`, () => {
        const footer = structuredClone(FOOTER_EXAMPLE);
        const target = field === "span" ? footer.linkColumns[0] : footer;
        target[field] = invalid;
        const path = field === "span" ? "footerSettings.linkColumns[0].span" : `footerSettings.${field}`;
        assert.throws(() => validateFooterDocument(footer), error => error?.code === "footer.field_invalid" && error?.field === path);
      });
    }
  }
  const footer = validateFooterDocument({
    enabled: true,
    brandSpan: FOOTER_LIMITS.brandSpanMax,
    asideSpan: FOOTER_LIMITS.asideSpanMax,
    brandSize: "large",
    linkColumns: Array.from({ length: FOOTER_LIMITS.linkColumns }, (_, index) => ({
      id: `33333333-3333-4333-8333-${String(index).padStart(12, "0")}`, span: FOOTER_LIMITS.columnSpanMax,
    })),
  });
  assert.equal(footer.brandSpan + footer.asideSpan + footer.linkColumns.reduce((sum, column) => sum + column.span, 0), 17);
});

test("footer defaults, pull projection and closed brand sizes agree", () => {
  const defaults = footerDefaults();
  const old = validateFooterDocument({ linkColumns: [{ id: "33333333-3333-4333-8333-333333333333" }] });
  assert.equal(old.brandSpan, defaults.brandSpan);
  assert.equal(old.asideSpan, defaults.asideSpan);
  assert.equal(old.brandSize, defaults.brandSize);
  assert.equal(old.logoScale, "1.0");
  assert.equal(defaults.logoScale, "1.0");
  assert.equal(old.linkColumns[0].span, 1);
  assert.equal(validateFooterDocument({ brandSize: "" }).brandSize, "standard");
  for (const brandSize of [null, "Large", "full", 1]) {
    assert.throws(() => validateFooterDocument({ brandSize }), error => error?.field === "footerSettings.brandSize");
  }
  const footer = structuredClone(FOOTER_EXAMPLE);
  footer.brandSpan = 3;
  footer.asideSpan = 2;
  footer.linkColumns[0].span = 2;
  const projected = projectFooterSettingsForWorkspace(footer);
  assert.deepEqual([projected.brandSpan, projected.brandSize, projected.asideSpan, projected.linkColumns[0].span], [3, "large", 2, 2]);
  const reference = getFooterReference();
  assert.match(reference.fitCheck, /footer\.word_breaks/u);
  assert.match(reference.fitCheck, /deployment check covers Standard sites/u);
  assert.match(reference.fitCheck, /managed Docs sites use validate and the Footer tab/u);
  assert.match(reference.fitCheck, /only a footer without one is checked/u);
  assert.equal(reference.example.brandSize, "large");
});

test("footer validation and pull keep the links of an untitled group", () => {
  const footer = structuredClone(FOOTER_EXAMPLE);
  const group = footer.linkColumns[0].groups[0];
  group.heading = "  ";
  group.layout = "inline";
  const validated = validateFooterDocument(footer);
  const pulled = projectFooterSettingsForWorkspace(validated);
  assert.equal(pulled.linkColumns[0].groups[0].heading, "");
  assert.equal(pulled.linkColumns[0].groups[0].layout, "inline");
  assert.deepEqual(pulled.linkColumns[0].groups[0].links, group.links);
});

test("footer logo scale materializes legacy values and stays independent of brand text size", async context => {
  for (const [name, footer, expected] of [
    ["default", {}, "1.0"],
    ["legacy standard", { brandSize: "standard" }, "1.0"],
    ["legacy large", { brandSize: "large" }, "1.5"],
    ["legacy null large", { brandSize: "large", logoScale: null }, "1.5"],
    ["empty", { brandSize: "large", logoScale: "" }, "1.0"],
    ["whole number string", { logoScale: "1" }, "1.0"],
    ["explicit normal with large text", { brandSize: "large", logoScale: "1.0" }, "1.0"],
    ["fraction", { logoScale: "1.1" }, "1.1"],
    ["maximum", { logoScale: "5" }, "5.0"],
  ]) {
    await context.test(name, () => {
      const normalized = validateFooterDocument(footer);
      assert.equal(normalized.logoScale, expected);
      assert.equal(projectFooterSettingsForWorkspace(footer).logoScale, expected);
      assert.equal(computeFooterDraftHash(footer), computeFooterDraftHash(normalized));
      assert.equal(validateFooterDocument({ ...normalized, brandSize: "large" }).logoScale, expected);
    });
  }
  for (const logoScale of ["0", "0.9", "5.1", "1.05", "1.", ".5", " 1.0", "1.0 ", "1.0\n", "1e0", 1, 1.5, true, {}]) {
    await context.test(`refuses ${JSON.stringify(logoScale)}`, () => {
      assert.throws(
        () => validateFooterDocument({ logoScale }),
        error => error?.code === "footer.field_invalid" && error?.field === "footerSettings.logoScale",
      );
      assert.equal(projectFooterSettingsForWorkspace({ brandSize: "large", logoScale }).logoScale, "1.0");
    });
  }
});

test("footer logo ids are owned content and logo URLs are response-only metadata", async context => {
  const lightId = "11111111-1111-4111-8111-111111111111";
  const darkId = "22222222-2222-4222-8222-222222222222";
  const response = {
    logoScale: "2",
    light: { logoId: lightId, logoUrl: "https://cdn.example/light.webp" },
    dark: { logoId: darkId, logoUrl: "https://cdn.example/dark.webp" },
  };
  const projected = projectFooterSettingsForWorkspace(response);
  assert.equal(projected.logoScale, "2.0");
  assert.equal(projected.light.logoId, lightId);
  assert.equal(projected.dark.logoId, darkId);
  assert.equal("logoUrl" in projected.light, false);
  assert.equal("logoUrl" in projected.dark, false);
  assert.equal(computeFooterDraftHash(response), computeFooterDraftHash(projected));
  assert.deepEqual(footerImageIds(projected), [lightId, darkId]);
  assert.deepEqual(footerImageIds({ light: { logoId: lightId }, dark: { logoId: lightId } }), [lightId]);
  assert.equal(validateFooterDocument({ light: { logoId: "" } }).light.logoId, "");
  assert.deepEqual(validateFooterDocument(projected, { knownImageIds: new Set([lightId, darkId]) }), projected);
  for (const scheme of ["light", "dark"]) {
    await context.test(scheme, () => {
      assert.throws(
        () => validateFooterDocument({ [scheme]: response[scheme] }),
        error => error?.code === "footer.field_read_only" && error?.field === `footerSettings.${scheme}.logoUrl`,
      );
      assert.throws(
        () => validateFooterDocument({ [scheme]: { logoId: lightId } }, { knownImageIds: new Set() }),
        error => error?.code === "footer.image_reference_unknown" && error?.field === `footerSettings.${scheme}.logoId`,
      );
      assert.throws(
        () => validateFooterDocument({ [scheme]: { logoId: "unknown" } }),
        error => error?.code === "footer.id_invalid" && error?.field === `footerSettings.${scheme}.logoId`,
      );
    });
  }
  const reference = getFooterReference();
  assert.match(reference.concurrency, /After an API upgrade, pull again/u);
  const logoScale = reference.messages.find(message => message.name === "FooterSettings").fields.find(field =>
    field.name === "logoScale"
  );
  assert.deepEqual([logoScale.type, logoScale.minimum, logoScale.maximum, logoScale.step, logoScale.default], [
    "decimal-string",
    1,
    5,
    0.1,
    "1.0",
  ]);
});

test("footer profiles normalize empty layouts sparsely and retain explicit start and auto", () => {
  const footer = validateFooterDocument({
    logoBox: "natural",
    alignment: { wide: { horizontal: "start", vertical: "", textAlign: "justify" }, wrapped: null, stacked: {} },
    brandAlignment: null,
    asideAlignment: { stacked: { textAlign: "auto" } },
    bottomAlignment: { wide: { horizontal: "end" }, stacked: { textAlign: "auto" } },
    linkColumns: [{ id: "33333333-3333-4333-8333-333333333333", alignment: { wrapped: { vertical: "end" } } }],
  });
  assert.equal(footer.logoBox, "natural");
  assert.deepEqual(footer.alignment, { wide: { horizontal: "start", textAlign: "justify" } });
  assert.equal("brandAlignment" in footer, false);
  assert.deepEqual(footer.asideAlignment, { stacked: { textAlign: "auto" } });
  assert.deepEqual(footer.bottomAlignment, { wide: { horizontal: "end" }, stacked: { textAlign: "auto" } });
  assert.deepEqual(footer.linkColumns[0].alignment, { wrapped: { vertical: "end" } });
  assert.deepEqual(projectFooterSettingsForWorkspace(footer), footer);
  assert.equal(footerDefaults().logoBox, "fixed");
  for (const logoBox of [undefined, null, "", "fixed"]) assert.equal(validateFooterDocument({ logoBox }).logoBox, "fixed");
  for (const profile of [undefined, null, {}, { wide: null, wrapped: {}, stacked: { horizontal: "", textAlign: "" } }]) {
    const normalized = validateFooterDocument({ alignment: profile, bottomAlignment: profile });
    assert.equal("alignment" in normalized, false);
    assert.equal("bottomAlignment" in normalized, false);
  }
  const projected = projectFooterSettingsForWorkspace({
    logoBox: "unknown",
    alignment: { wide: { horizontal: "center", vertical: "auto", textAlign: " justify" }, stacked: null },
    brandAlignment: [],
    bottomAlignment: { stacked: { vertical: "end", textAlign: "auto" } },
  });
  assert.equal(projected.logoBox, "fixed");
  assert.deepEqual(projected.alignment, { wide: { horizontal: "center" } });
  assert.equal("brandAlignment" in projected, false);
  assert.deepEqual(projected.bottomAlignment, { stacked: { textAlign: "auto" } });
});

test("footer profile validation closes every nested object and refuses invalid choices on owning fields", async context => {
  const cases = [
    ["alignment", [], "footer.document_invalid", "footerSettings.alignment"],
    ["alignment", { compact: {} }, "footer.field_unknown", "footerSettings.alignment.compact"],
    ["brandAlignment", { wide: [] }, "footer.document_invalid", "footerSettings.brandAlignment.wide"],
    ["asideAlignment", { wrapped: { unknown: "center" } }, "footer.field_unknown", "footerSettings.asideAlignment.wrapped.unknown"],
    ["bottomAlignment", { stacked: { vertical: "start" } }, "footer.field_unknown", "footerSettings.bottomAlignment.stacked.vertical"],
  ];
  for (const [key, value, code, field] of cases) {
    await context.test(field, () => {
      assert.throws(() => validateFooterDocument({ [key]: value }), error => error?.code === code && error?.field === field);
    });
  }
  for (const axis of ["horizontal", "vertical", "textAlign"]) {
    for (const value of [" start", "end ", "unknown", 1, false, null, {}, ...(axis === "textAlign" ? [] : ["auto", "justify"])]) {
      await context.test(`${axis}: ${JSON.stringify(value)}`, () => {
        assert.throws(() => validateFooterDocument({ alignment: { stacked: { [axis]: value } } }),
          error => error?.code === "footer.field_invalid" && error?.field === `footerSettings.alignment.stacked.${axis}`);
      });
    }
  }
  for (const value of ["Fixed", " natural", "natural ", 1, true, {}]) {
    assert.throws(() => validateFooterDocument({ logoBox: value }), error => error?.field === "footerSettings.logoBox");
  }
  assert.throws(() => validateFooterDocument({ linkColumns: [{ id: "33333333-3333-4333-8333-333333333333", alignment: { wide: { horizontal: "auto" } } }] }),
    error => error?.field === "footerSettings.linkColumns[0].alignment.wide.horizontal");
  const reference = getFooterReference();
  assert.match(reference.fitCheck, /five widths.*Small phone \(320px\)/u);
  assert.match(reference.fitCheck, /Authored fonts, spacing or heading size can change the result/u);
  assert.match(formatPresentationReference(reference), /Alignment:.*sparse/u);
  assert.match(formatPresentationReference(reference), /Logo space:.*logoBox/u);
  for (const message of reference.messages) {
    for (const field of message.fields) assert.equal(typeof field.type, "string", `${message.name}.${field.name}`);
  }
});

test("footer validation rejects closed-shape, target, identity, media, text, and bound failures by field", async (context) => {
  const cases = [
    {
      name: "server projection",
      mutate: (footer) => {
        footer.light.backgroundImageUrl = "https://cdn.example/footer.webp";
      },
      code: "footer.field_read_only",
      field: "footerSettings.light.backgroundImageUrl",
    },
    {
      name: "unknown field",
      mutate: (footer) => {
        footer.unknown = true;
      },
      code: "footer.field_unknown",
      field: "footerSettings.unknown",
    },
    {
      name: "both link targets",
      mutate: (footer) => {
        footer.linkColumns[0].groups[0].links[0].externalUrl = "https://example.com";
      },
      code: "footer.target_invalid",
      field: "footerSettings.linkColumns[0].groups[0].links[0]",
    },
    {
      name: "unsafe URL",
      mutate: (footer) => {
        footer.bottomLinks[0].externalUrl = "javascript:alert(1)";
      },
      code: "footer.url_invalid",
      field: "footerSettings.bottomLinks[0].externalUrl",
    },
    {
      name: "backslash-normalized footer URL",
      mutate: (footer) => {
        footer.bottomLinks[0].externalUrl = "https:\\evil.example/path";
      },
      code: "footer.url_invalid",
      field: "footerSettings.bottomLinks[0].externalUrl",
    },
    {
      name: "backslash-normalized inline URL",
      mutate: (footer) => {
        footer.asideBodyContent.paragraphs[0].runs[0].link = { externalUrl: "https:\\evil.example/path" };
      },
      code: "footer.url_invalid",
      field: "footerSettings.asideBodyContent.paragraphs[0].runs[0].link.externalUrl",
    },
    {
      name: "noncanonical stable id",
      mutate: (footer) => {
        footer.bottomLinks[0].id = footer.bottomLinks[0].id.toUpperCase();
      },
      code: "footer.id_invalid",
      field: "footerSettings.bottomLinks[0].id",
    },
    {
      name: "thirteenth social link",
      mutate: (footer) => {
        footer.socialLinks = Array.from({ length: FOOTER_LIMITS.socialLinks + 1 }, (_, index) => ({
          id: `${index.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`,
          platform: "instagram",
          url: `https://www.instagram.com/profile${index}`,
        }));
      },
      code: "footer.collection_too_large",
      field: "footerSettings.socialLinks",
    },
    {
      name: "unknown social platform",
      mutate: (footer) => {
        footer.socialLinks[0].platform = "Instagram";
      },
      code: "footer.field_invalid",
      field: "footerSettings.socialLinks[0].platform",
    },
    {
      name: "missing social platform",
      mutate: (footer) => {
        delete footer.socialLinks[0].platform;
      },
      code: "footer.field_invalid",
      field: "footerSettings.socialLinks[0].platform",
    },
    {
      name: "http social address",
      mutate: (footer) => {
        footer.socialLinks[0].url = "http://www.instagram.com/examplestudio";
      },
      code: "footer.url_invalid",
      field: "footerSettings.socialLinks[0].url",
    },
    {
      name: "social address with credentials",
      mutate: (footer) => {
        footer.socialLinks[0].url = "https://user:pass@www.instagram.com/examplestudio";
      },
      code: "footer.url_invalid",
      field: "footerSettings.socialLinks[0].url",
    },
    {
      name: "missing social address",
      mutate: (footer) => {
        delete footer.socialLinks[0].url;
      },
      code: "footer.url_invalid",
      field: "footerSettings.socialLinks[0].url",
    },
    {
      name: "empty social address",
      mutate: (footer) => {
        footer.socialLinks[0].url = "";
      },
      code: "footer.url_invalid",
      field: "footerSettings.socialLinks[0].url",
    },
    {
      name: "social link id shared with a bottom link",
      mutate: (footer) => {
        footer.socialLinks[0].id = footer.bottomLinks[0].id;
      },
      code: "footer.id_duplicate",
      field: "footerSettings.socialLinks[0].id",
    },
    {
      name: "website social link without a label",
      mutate: (footer) => {
        footer.socialLinks[0].platform = "other";
        delete footer.socialLinks[0].label;
      },
      code: "footer.text_required",
      field: "footerSettings.socialLinks[0].label",
    },
    {
      name: "whitespace-only social label",
      mutate: (footer) => {
        footer.socialLinks[0].label = " \t ";
      },
      code: "footer.text_required",
      field: "footerSettings.socialLinks[0].label",
    },
    {
      name: "social label of only U+FEFF",
      mutate: (footer) => {
        footer.socialLinks[0].label = "\ufeff";
      },
      code: "footer.text_required",
      field: "footerSettings.socialLinks[0].label",
    },
    {
      name: "social label too long",
      mutate: (footer) => {
        footer.socialLinks[0].label = "x".repeat(FOOTER_LIMITS.linkLabelLength + 1);
      },
      code: "footer.text_invalid",
      field: "footerSettings.socialLinks[0].label",
    },
    {
      name: "unknown social link field",
      mutate: (footer) => {
        footer.socialLinks[0].externalUrl = "https://example.com";
      },
      code: "footer.field_unknown",
      field: "footerSettings.socialLinks[0].externalUrl",
    },
    {
      name: "unknown pulled page",
      mutate: () => {},
      options: { knownPageResourceIds: new Set() },
      code: "footer.page_reference_unknown",
      field: "footerSettings.linkColumns[0].groups[0].links[0].pageResourceId",
    },
    {
      name: "unknown site image",
      mutate: () => {},
      options: { knownImageIds: new Set([FOOTER_EXAMPLE.featureImage.imageId]) },
      code: "footer.image_reference_unknown",
      field: "footerSettings.light.backgroundImageId",
    },
    {
      name: "missing feature alt",
      mutate: (footer) => {
        footer.featureImage.alt = "";
      },
      code: "footer.alt_required",
      field: "footerSettings.featureImage.alt",
    },
    {
      name: "rich text too long",
      mutate: (footer) => {
        footer.asideBodyContent.paragraphs[0].runs[0].text = "x".repeat(1_001);
      },
      code: "footer.text_too_long",
      field: "footerSettings.asideBodyContent",
    },
    {
      name: "repeat height step",
      mutate: (footer) => {
        footer.light.backgroundRepeatHeightPx = 65;
      },
      code: "footer.field_invalid",
      field: "footerSettings.light.backgroundRepeatHeightPx",
    },
  ];

  for (const scenario of cases) {
    await context.test(scenario.name, () => {
      const footer = structuredClone(FOOTER_EXAMPLE);
      scenario.mutate(footer);
      assert.throws(
        () => validateFooterDocument(footer, scenario.options),
        (error) => error?.code === scenario.code && error?.field === scenario.field,
      );
    });
  }
});

test("footer external targets accept contact schemes and refuse everything else", async (context) => {
  // The value a studio types is the value that publishes: a number keeps its
  // punctuation and an address keeps its plus-tag, so no round trip through
  // URL.toString() may re-encode either.
  const accepted = [
    "tel:+15555550123",
    "tel:+1 (555) 555-0123",
    "mailto:hello@example.com",
    "mailto:desk+bookings@example.com?subject=Class%20booking",
    "mailto:desk@example.test,bookings@example.test",
    "https://example.com/contact",
  ];
  for (const externalUrl of accepted) {
    await context.test(`accepts ${externalUrl}`, () => {
      const footer = structuredClone(FOOTER_EXAMPLE);
      footer.asideCta.externalUrl = externalUrl;
      footer.bottomLinks[0].externalUrl = externalUrl;
      footer.asideBodyContent.paragraphs[0].runs[0].link = { externalUrl };
      const normalized = validateFooterDocument(footer);
      assert.equal(normalized.asideCta.externalUrl, externalUrl);
      assert.equal(normalized.bottomLinks[0].externalUrl, externalUrl);
      assert.equal(normalized.asideBodyContent.paragraphs[0].runs[0].link.externalUrl, externalUrl);
    });
  }

  const refused = [
    "javascript:alert(1)",
    "ftp://example.com/brochure.pdf",
    // A raw line break in a mailto is the header-injection vector.
    "mailto:hello@example.com\nBcc:victim@example.com",
    "tel:+155555501	23",
    // A scheme with nothing to reach is a dead anchor, not a link.
    "tel:",
    "mailto:",
    // A contact URL has no authority; "//" forms are refused everywhere.
    "tel://example.test/+15555550123",
    "tel://example.test:invalid/+15555550123",
    "https://user:secret@example.com/contact",
    "/relative/contact",
    "tel:" + "9".repeat(FOOTER_LIMITS.externalUrlLength),
  ];
  for (const externalUrl of refused) {
    await context.test(`refuses ${JSON.stringify(externalUrl).slice(0, 48)}`, () => {
      const footer = structuredClone(FOOTER_EXAMPLE);
      footer.asideCta.externalUrl = externalUrl;
      assert.throws(
        () => validateFooterDocument(footer),
        (error) =>
          error?.code === "footer.url_invalid" && error?.field === "footerSettings.asideCta.externalUrl",
      );
    });
  }
});

test("workspace projection strips server delivery URLs and preserves stable image identities", () => {
  const response = structuredClone(FOOTER_EXAMPLE);
  response.light.backgroundImageUrl = "https://cdn.example/light.webp";
  response.featureImage.imageUrl = "https://cdn.example/feature.webp";
  response.featureImage.responsiveUrls = [{ minWidth: 640, url: "https://cdn.example/feature-640.webp" }];
  const projected = projectFooterSettingsForWorkspace(response);
  assert.equal(projected.light.backgroundImageId, FOOTER_EXAMPLE.light.backgroundImageId);
  assert.equal(projected.featureImage.imageId, FOOTER_EXAMPLE.featureImage.imageId);
  assert.equal("backgroundImageUrl" in projected.light, false);
  assert.equal("imageUrl" in projected.featureImage, false);
  assert.equal("responsiveUrls" in projected.featureImage, false);
});

test("server-read projection keeps a social link whose platform left the vocabulary, which authoring refuses", () => {
  const response = structuredClone(FOOTER_EXAMPLE);
  response.socialLinks[0].platform = "myspace";

  const projected = projectFooterSettingsForWorkspace(response);
  assert.equal(projected.socialLinks[0].platform, "myspace");
  assert.equal(computeFooterDraftHash(projected), computeFooterDraftHash(response));
  assert.throws(
    () => validateFooterDocument(projected),
    (error) => error?.code === "footer.field_invalid" && error?.field === "footerSettings.socialLinks[0].platform",
  );
});

test("server-read projection preserves values stricter than authoring without changing the draft hash", () => {
  const response = structuredClone(FOOTER_EXAMPLE);
  response.bottomLinks[0].externalUrl = "https://good.example/a\\b";
  response.asideBodyContent.paragraphs[0].runs[0].text = "Stored\u0001text";

  const projected = projectFooterSettingsForWorkspace(response);
  assert.equal(projected.bottomLinks[0].externalUrl, response.bottomLinks[0].externalUrl);
  assert.equal(
    projected.asideBodyContent.paragraphs[0].runs[0].text,
    response.asideBodyContent.paragraphs[0].runs[0].text,
  );
  assert.equal(computeFooterDraftHash(projected), computeFooterDraftHash(response));

  assert.throws(
    () => validateFooterDocument(projected),
    (error) => error?.code === "footer.url_invalid"
      && error?.field === "footerSettings.bottomLinks[0].externalUrl",
  );
  projected.bottomLinks[0].externalUrl = "https://good.example/ab";
  assert.throws(
    () => validateFooterDocument(projected),
    (error) => error?.code === "footer.text_invalid"
      && error?.field === "footerSettings.asideBodyContent.paragraphs[0].runs[0].text",
  );
});

test("single-line normalization uses the server's Unicode whitespace set", () => {
  const unicodeFooter = structuredClone(FOOTER_EXAMPLE);
  unicodeFooter.bottomLinks[0].label = "\u0085Docs\uFEFF";
  const normalizedUnicode = validateFooterDocument(unicodeFooter);
  assert.equal(normalizedUnicode.bottomLinks[0].label, "Docs\uFEFF");
  assert.equal(
    computeFooterDraftHash(normalizedUnicode),
    computeFooterDraftHash(projectFooterSettingsForWorkspace(normalizedUnicode)),
  );

  const asciiFooter = structuredClone(FOOTER_EXAMPLE);
  asciiFooter.bottomLinks[0].label = "  Talk  with   us  ";
  asciiFooter.bottomLinks[0].externalUrl = "  https://example.com/contact  ";
  const normalizedAscii = validateFooterDocument(asciiFooter);
  assert.equal(normalizedAscii.bottomLinks[0].label, "Talk with us");
  assert.equal(normalizedAscii.bottomLinks[0].externalUrl, "https://example.com/contact");

  const whitespaceOnlyFooter = structuredClone(FOOTER_EXAMPLE);
  whitespaceOnlyFooter.bottomLinks[0].label = "   ";
  assert.throws(
    () => validateFooterDocument(whitespaceOnlyFooter),
    (error) => error?.code === "footer.text_required"
      && error?.field === "footerSettings.bottomLinks[0].label",
  );
});

test("theme help states the role model the resolver applies and its examples contrast in both schemes", async () => {
  const reference = getThemeReference();
  assert.deepEqual(Object.keys(reference.roleResolution.slots), [...reference.vocabulary.roles]);
  assert.deepEqual(reference.roleResolution.slots.accent, ["text", "hover"]);
  assert.deepEqual(reference.roleResolution.slots.ink, ["heading"]);
  assert.deepEqual(reference.roleResolution.slots.action, ["ink"]);
  assert.ok(reference.roleResolution.bindingForms.some((line) => /anchor:<name>\.<slot>/u.test(line)));
  assert.match(reference.roleResolution.precedence[0], /explicitMappingTokens/u);
  // The dark example must not reuse the light example's dark heading anchor.
  assert.notEqual(reference.example.darkTheme.roles.ink.heading, reference.example.lightTheme.roles.ink.heading);
  assert.equal(reference.example.darkTheme.roles.ink.heading, "anchor:paper");
  await assert.doesNotReject(() => assertPresentationExamples());
  const rendered = formatPresentationReference(reference);
  assert.match(rendered, /Role slots:/u);
  assert.match(rendered, /accent\s+color, text, hover/u);
  assert.match(rendered, /Precedence:/u);
});



test("footer context round-trips without admitting the retired five-color contract", async context => {
  assert.equal(projectFooterSettingsForWorkspace({ context: "charcoal" }).context, "charcoal");
  assert.equal(validateFooterDocument({ context: "charcoal" }).context, "charcoal");
  assert.equal("context" in projectFooterSettingsForWorkspace({ context: "" }), false);
  for (const scheme of ["light", "dark"]) {
    for (const name of ["backgroundColor", "textColor", "headingColor", "linkColor", "linkHoverColor"]) {
      await context.test(`${scheme}.${name}`, () => {
        assert.throws(
          () => validateFooterDocument({ unknown: true, [scheme]: { [name]: "" } }),
          error =>
            error?.code === "appearance.retired_footer_color" && error?.field === `footerSettings.${scheme}.${name}`
            && /help appearance/u.test(error.message),
        );
      });
    }
  }
  const appearance = getAppearanceReference();
  const { colorMigration } = getFooterReference();
  assert.match(colorMigration, /semanticMappings.layer2/u);
  assert.match(colorMigration, /ink.color/u);
  assert.match(colorMigration, /accent.hover/u);
  assert.match(formatPresentationReference(appearance), /appearance.retired_footer_color/u);
  const footer = getFooterReference();
  assert.ok(
    footer.messages.find(message => message.name === "FooterSettings").fields.some(field => field.name === "context"),
  );
});


test("footer logoVariant is strict for authoring and tolerant only for stored reads", async context => {
  for (const variant of ["", "light", "dark"]) {
    assert.equal(validateFooterDocument({ logoVariant: variant }).logoVariant, variant || undefined);
    assert.equal(projectFooterSettingsForWorkspace({ logoVariant: variant }).logoVariant, variant || undefined);
  }
  for (const variant of ["auto", "sepia", " light", "Dark", null, 1, false]) {
    await context.test(JSON.stringify(variant), () => {
      assert.throws(() => validateFooterDocument({ logoVariant: variant }), error => error?.code === "footer.field_invalid" && error?.field === "footerSettings.logoVariant");
      assert.equal("logoVariant" in projectFooterSettingsForWorkspace({ logoVariant: variant }), false);
    });
  }
  const reference = getFooterReference();
  assert.ok(reference.messages.find(message => message.name === "FooterSettings").fields.some(field => field.name === "logoVariant"));
  assert.match(formatPresentationReference(getAppearanceReference()), /Light-background logo/u);
});

test("theme help names the independent preformatted code properties and describes long lines", () => {
  const reference = getThemeReference();
  const entries = new Set(reference.componentProperties.map(property => property.name));
  const guidance = reference.workflow.find(step => step.includes("--esp-pre-background"));
  assert.ok(guidance);
  for (const name of ["--esp-pre-background", "--esp-pre-color", "--esp-pre-shadow"]) {
    assert.ok(entries.has(name), name);
    assert.ok(guidance.includes(name), name);
  }
  assert.match(guidance, /Long lines scroll inside the code block/u);
});

test("theme help explains the status-color rule, the context limit and statusWarningPaints", async () => {
  let stdout = "";
  const exitCode = await runCli({
    arguments_: ["help", "theme", "--json"],
    environment: {},
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: () => {} },
  });
  assert.equal(exitCode, 0);
  const text = JSON.stringify(JSON.parse(stdout).reference);
  assert.match(text, /closer than 0\.045 apart in OKLab/u);
  assert.match(text, /re-rendered at the action color's lightness stop/u);
  assert.match(text, /a context cannot set its own/u);
  assert.match(text, /statusWarningPaints/u);
  assert.match(text, /status-color warning in a context that renders no status UI may stay/u);
});

test("rendered theme help says where the box image paints and how to fade or remove it (TR01419)", async () => {
  let stdout = "";
  const exitCode = await runCli({
    arguments_: ["help", "theme"],
    environment: {},
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: () => {} },
  });
  assert.equal(exitCode, 0);
  const line = stdout.split("\n").find((entry) => entry.includes("boxBackgroundImage ") && entry.includes("painted"));
  assert.match(line, /painted above each box's fill/u);
  assert.match(line, /--esp-box-background\) shows that instead; no Taproot template does/u);
  assert.match(line, /Removing boxBackgroundImage removes the image/u);
  assert.match(stdout, /boxBackgroundImageOpacity\s.*fading it over each box's fill/u);
  assert.doesNotMatch(line, /settable/u);
});

test("theme help says which surfaces a root layer pin reaches", async () => {
  let stdout = "";
  await runCli({
    arguments_: ["help", "theme", "--json"],
    environment: {},
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: () => {} },
  });
  const text = JSON.stringify(JSON.parse(stdout).reference);
  assert.match(text, /A root layer pin therefore reaches the header and footer contexts and the header drawer/u);
});

test("the decoration repeat keywords are Espalier's allowed values minus no-repeat (TR01421)", () => {
  const { tokens } = JSON.parse(readFileSync(ESPALIER_MANIFEST_PATH, "utf8"));
  const property = tokens.find((token) => token.name === "--esp-section-decoration-repeat");
  const registry = JSON.parse(readFileSync(new URL("../src/_shared/free-form-section-registry.json", import.meta.url), "utf8"));
  assert.deepEqual(
    registry.section.attrs.decoration.fields.repeat.values,
    property.allowedValues.filter((value) => value !== "no-repeat"),
  );
});

test("theme help documents context chroma and the contrast targets a theme may lower (TR01476)", () => {
  const reference = getThemeReference();
  const field = reference.groups.flatMap((group) => group.fields).find(({ name }) => name === "contrastTargets");
  assert.equal(field.type, "object");
  assert.equal(field.minimum, 60);
  // The ceiling of each token is its default Lc in Espalier's pairing table; actionText and the Lc 60 tokens are not settable.
  assert.deepEqual(field.targetMaximums, {
    text: 75, typeOverline: 90, typeLabel: 75, typeLead: 75, typeCaption: 90, dangerText: 75, link: 75, linkHover: 75,
  });
  assert.deepEqual(field.keys, Object.keys(field.targetMaximums));
  assert.ok(reference.groups.flatMap((group) => group.fields).find(({ name }) => name === "chroma").description.includes("A context may set"));
  const text = formatPresentationReference(reference);
  assert.match(text, /^Context chroma and contrast targets$/mu);
  assert.match(text, /contrastTargets lowers a paired ink's APCA target.*never raises it.*WCAG AA 4\.5:1/u);
  assert.match(text, /maximum Lc per token text 75, typeOverline 90/u);
  assert.match(text, /^Newer settable properties$/mu);
});

test("no theme or appearance help prints an undefined value, and the appearance JSON stays inside the output bound", async () => {
  const groups = listThemeComponentGroups();
  const outputs = [
    ...await Promise.all(["theme", "appearance"].map((topic) => helpText(["help", topic]))),
    ...await Promise.all(groups.map((group) => helpText(["help", "theme", group]))),
  ];
  for (const output of outputs) assert.doesNotMatch(output, /undefined/u);
  const appearance = await helpText(["help", "appearance", "--json"]);
  assert.ok(Buffer.byteLength(appearance) < 65_536, `help appearance --json is ${Buffer.byteLength(appearance)} bytes`);
});

test("help footer documents group layout, navigation, the border properties and footer artwork, inside a size bound (TR01481)", async () => {
  const reference = getFooterReference();
  const fields = reference.messages.find(({ name }) => name === "FooterLinkGroup").fields;
  const layout = fields.find(({ name }) => name === "layout");
  const heading = fields.find(({ name }) => name === "heading");
  assert.deepEqual([layout.type, layout.values, layout.default], ["enum", ["stack", "inline"], "stack"]);
  assert.equal(heading.default, "");
  assert.equal(heading.requiredWhen, undefined);
  assert.deepEqual(
    reference.messages.find(({ name }) => name === "FooterLinkGroup").fields.map(({ name }) => name),
    ["id", "heading", "links", "layout"],
  );
  const borders = ["border", "bottom-border"].flatMap((part) => ["width", "style", "color"].map((axis) => `--esp-footer-${part}-${axis}`));
  assert.deepEqual(borders.filter((name) => !reference.componentProperties.some((entry) => entry.name === name)), []);

  const text = await helpText(["help", "footer"]);
  for (const rule of ["navigationRule", "groupLayoutRule", "borderRule", "artworkRule"]) {
    assert.match(reference[rule], /\S/u, rule);
    assert.ok(text.includes(reference[rule]), `${rule} reaches the text help`);
  }
  for (const name of borders) assert.ok(text.includes(`${name} (esp-footer)`), `${name} is listed in the text help`);
  const payload = await helpText(["help", "footer", "--json"]);
  const json = JSON.parse(payload);
  assert.deepEqual(json.reference.stylesExample, reference.stylesExample);
  assert.deepEqual(json.reference.stylesExample.settings.footerArtwork[1].fill, {
    from: "--esp-color-layer-1", to: "--esp-color-layer-2", direction: "to bottom",
  });
  assert.match(json.reference.artworkRule, /opaque mask that reaches the footer edge without rotation or vertical flip/u);
  assert.match(json.reference.artworkRule, /solid base color and keep the footer's top edge clear of background images/u);
  assert.match(json.reference.artworkRule, /--esp-footer-border-width to 0rem in both themes' componentProperties and in any footer context/u);
  assert.deepEqual(json.reference.borderExample, reference.borderExample);
  assert.deepEqual(Object.keys(json.reference.borderExample.componentProperties).sort(), borders.sort());
  assert.ok(text.includes(JSON.stringify(reference.borderExample, null, 2)), "the worked border example reaches the text help");
  // Both the library entries and the layers the example uses show in the text.
  for (const key of ["artworkLibrary", "footerArtwork"]) assert.ok(text.includes(`"${key}"`), `the text help shows ${key}`);
  assert.ok(text.includes('"layout": "inline"'), "the worked example shows an inline group");

  const parsed = parseFooterArtwork(reference.stylesExample.settings.footerArtwork);
  assert.equal(parsed.ok, true, parsed.message);
  const bytes = Buffer.byteLength(payload);
  assert.ok(bytes < 36_000, `help footer --json is ${bytes} bytes`);
});
