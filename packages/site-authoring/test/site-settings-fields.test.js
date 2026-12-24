import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { encodeTheme } from "@taprootio/espalier/shared/theme";

import { ARTICLE_APPEARANCE_CONTRACT } from "../src/_shared/article-appearance.js";
import { importBreadcrumbSvg } from "../src/_shared/breadcrumb-artwork.js";
import { settingFromResponse, settingToSaved, SITE_SETTING_FIELDS } from "../src/_shared/site-settings-fields.js";
import {
  APPEARANCE_SCALAR_FIELDS,
  buildAppearanceScalarOperations,
  footerPresentationOverlay,
} from "../src/appearance-contract.js";
import { FOOTER_EXAMPLE, projectFooterSettingsForWorkspace } from "../src/footer-contract.js";
import { projectSettingsGroup, SETTINGS_GROUPS } from "../src/settings-catalog.js";
import { projectPulledTheme } from "../src/theme-projection.js";
import { validateAndEncodeThemePair } from "../src/theme-validation.js";

// The shared list must convert each value the way `theme push` and `pull` do today (TR01580).

const ID = "11111111-1111-4111-8111-111111111111";
const KNOWN_IMAGES = new Set([ID]);
const fixture = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
const THEMES = {
  lightTheme: projectPulledTheme(fixture.light.theme, "light"),
  darkTheme: projectPulledTheme(fixture.dark.theme, "dark"),
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>';

const TYPE_SAMPLES = {
  "enum": (writer) => writer.values.at(-1),
  "boolean": (writer) => !writer.default,
  "number": (writer) => writer.minimum,
  "article-appearance": (writer) => {
    const rule = ARTICLE_APPEARANCE_CONTRACT[writer.name];
    return rule.values?.at(-1) ?? String(rule.max);
  },
  "heading-spacing": () => "1.5",
  "theme-context": () => "accent",
  "plain-text": () => "Wintergreen Studio",
  "site-owned-image-id": () => ID,
  "header-height-multiplier": () => "1.5",
  "appearance-color": () => "--esp-color-link",
  "form-width": () => "47.25",
  "breadcrumb-artwork": () => importBreadcrumbSvg(SVG, true).artwork,
  "artwork-library": () => ({ ornament: { imageId: ID } }),
  "artwork-use": () => ({ art: "ornament" }),
  "verdict-artwork": () => ({ items: [{ art: "ornament" }], size: 2 }),
  "page-artwork": () => ({ items: [{ art: "ornament", anchor: "left", width: 12 }] }),
  "footer-artwork": () => [{ art: "paper", height: { wide: 3 } }],
  "surface-styles": () => ({ styles: { plain: { radius: 4 } }, defaults: { section: "plain" } }),
  "tag-destinations": () => ({ Recipes: ID }),
  "place-taxonomy": () => ({ restaurant: { hideCategory: true } }),
};

function scalarValue(field, value) {
  const documents = Object.fromEntries(SETTINGS_GROUPS.map((group) => [group.settingsType, {}]));
  for (const definition of APPEARANCE_SCALAR_FIELDS) {
    if (!definition.onlyIfPresent) documents[definition.settingsType][definition.name] = definition.default;
  }
  documents[field.settingsType][field.name] = value;
  return buildAppearanceScalarOperations(documents, KNOWN_IMAGES)
    .find((operation) => operation.settingsType === field.settingsType && operation.setting === field.name).value;
}

/** What `theme push` sends for one workspace value. */
function pushed(field, value) {
  if (field.savedAs === "footerContext" || field.savedAs === "footerLogoVariant") {
    const name = field.name.split(".")[1];
    return footerPresentationOverlay({ light: {}, dark: {}, [name]: value })[name];
  }
  if (field.savedType !== "theme") return scalarValue(field, value);
  const pair = { ...THEMES, [field.name]: value };
  return validateAndEncodeThemePair(pair.lightTheme, pair.darkTheme)[field.name === "lightTheme" ? "light" : "dark"];
}

/** A saved value as `GetSettings` returns it. */
function wireValue(field, saved) {
  if (field.savedType === "boolean") return saved === "true";
  if (field.savedType === "integer" || field.savedType === "number") return Number(saved);
  return saved;
}

/** Reads one wire value through both the shared list and `pull`. */
function assertReadsAsPull(field, wire) {
  const group = SETTINGS_GROUPS.find((candidate) => candidate.settingsType === field.settingsType);
  const [name, footerField] = field.name.split(".");
  const response = {
    [field.responseProperty]: wire === undefined ? {} : { [name]: footerField ? { [footerField]: wire } : wire },
  };
  const pulled = projectSettingsGroup(group, response);
  const read = settingFromResponse(field, response, { projectFooter: projectFooterSettingsForWorkspace });
  if (footerField) {
    assert.equal(read.value, pulled[name][footerField] ?? "");
    return;
  }
  assert.equal(read.present, Object.hasOwn(pulled, name));
  assert.deepEqual(read.value, pulled[name]);
}

function sample(field) {
  return field.savedType === "theme" ? THEMES[field.name] : TYPE_SAMPLES[field.writer.type](field.writer);
}

/** `footer push` writes these with the footer document, and `theme push` never sends them. */
const isFooterDesign = (field) => field.name.startsWith("footerSettings.") && field.savedAs === "setting";

for (const field of SITE_SETTING_FIELDS.filter((candidate) => candidate.writable && !isFooterDesign(candidate))) {
  const label = `${field.file} ${field.name}`;

  test(`${label} converts both ways as theme push and pull do`, () => {
    const value = sample(field);
    const expected = pushed(field, value);
    assert.deepEqual(settingToSaved(field, value), { ok: true, saved: expected });
    assertReadsAsPull(field, wireValue(field, expected));
  });

  test(`${label} treats an empty value as theme push does`, () => {
    if (field.empty.kind === "refused") {
      assert.deepEqual(settingToSaved(field, ""), { ok: false, field: field.name, reason: "empty_refused" });
      assert.throws(() => pushed(field, ""));
      return;
    }
    const empty = field.empty.kind === "clears" ? field.empty.value : "";
    const expected = pushed(field, empty);
    if (field.empty.kind === "resets") assert.equal(expected, String(field.empty.to));
    assert.deepEqual(settingToSaved(field, empty), { ok: true, saved: expected });
  });
}

for (const field of SITE_SETTING_FIELDS.filter((candidate) => !candidate.writable)) {
  test(`${field.file} ${field.name} is read only and reads as pull does`, () => {
    assert.deepEqual(settingToSaved(field, ""), { ok: false, field: field.name, reason: "read_only" });
    assertReadsAsPull(field, undefined);
  });
}

test("the footer's design reads and saves with the workspace's own names and values", () => {
  const response = { sitePublishingPreferences: { footerSettings: FOOTER_EXAMPLE } };
  const pulled = projectFooterSettingsForWorkspace(FOOTER_EXAMPLE);
  const design = SITE_SETTING_FIELDS.filter(isFooterDesign);
  assert.equal(design.length, 14);
  for (const field of design) {
    const { value } = settingFromResponse(field, response);
    const stored = pulled[field.name.split(".")[1]];
    if (["light", "dark"].includes(field.name.split(".")[1])) {
      for (const [name, part] of Object.entries(value)) assert.deepEqual(part, stored[name]);
    } else if (field.workspaceType === "array") {
      assert.deepEqual(value, stored.map(({ id, span, alignment }) => ({ id, span, alignment })));
    } else {
      assert.deepEqual(value, stored);
    }
    assert.deepEqual(settingToSaved(field, value), { ok: true, saved: JSON.stringify(value) });
    assert.deepEqual(settingToSaved(field, null), { ok: false, field: field.name, reason: "wrong_type" });
    assert.notEqual(settingFromResponse(field, {}).value, undefined);
  }
});

test("the writable settings are the ones theme push sends", () => {
  const writable = SITE_SETTING_FIELDS.filter((field) => field.writable && !isFooterDesign(field))
    .map((field) => field.name).toSorted();
  const sent = [
    ...APPEARANCE_SCALAR_FIELDS.map((field) => field.name),
    ...Object.keys(THEMES),
    "footerSettings.context",
    "footerSettings.logoVariant",
  ].toSorted();
  assert.deepEqual(writable, sent);
  assert.equal(encodeTheme(THEMES.lightTheme), pushed(
    SITE_SETTING_FIELDS.find((field) => field.name === "lightTheme"),
    THEMES.lightTheme,
  ));
});
