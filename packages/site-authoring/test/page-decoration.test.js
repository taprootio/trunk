import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { APPEARANCE_SCALAR_FIELDS, buildAppearanceScalarOperations, validateAppearanceScalarGroup } from "../src/appearance-contract.js";
import { effectiveFooterArtwork, inertFooterArtwork, reportInertFooterArtwork } from "../src/footer-artwork-warnings.js";
import { inertPageSheetFields, reportInertPageSheetFields } from "../src/page-sheet-warnings.js";
import { inertRuleArrangementFields, reportInertRuleArrangement } from "../src/rule-arrangement-warnings.js";
import { SETTINGS_GROUPS, SETTINGS_TYPE_TAPROOT_STYLES, projectSettingsGroup } from "../src/settings-catalog.js";

const STYLE_DEFAULTS = Object.fromEntries(
  APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === SETTINGS_TYPE_TAPROOT_STYLES)
    .map(({ name, default: value }) => [name, value]),
);
const validate = (name, value) => validateAppearanceScalarGroup(
  SETTINGS_TYPE_TAPROOT_STYLES, { ...STYLE_DEFAULTS, [name]: value }, new Set(),
);

test("page decoration fields take their ranges and refuse neighbors", () => {
  const cases = [
    ["pageSheetMaxWidth", ["30", "64", "100"], ["29", "101", "64.5", "wide"]],
    ["pageSheetRadius", ["0", "0.5", "4"], ["4.1", "-1", "0.555"]],
    ["pageSheetBlockInset", ["0", "2.25", "6"], ["6.1", "-0.5"]],
    ["pageSheetElevation", ["none", "1", "2", "3"], ["4", "heavy"]],
    ["cornerArtworkSize", ["1", "4", "12"], ["0.5", "12.5", "1.25"]],
    ["featuredImageShape", ["theme", "square", "arch"], ["round", "Arch"]],
  ];
  for (const [name, valid, invalid] of cases) {
    for (const value of valid) assert.equal(validate(name, value)[name], value, `${name} ${value}`);
    for (const value of invalid) {
      assert.throws(() => validate(name, value), { code: "theme.setting_invalid", field: `taproot-styles.${name}` }, `${name} ${value}`);
    }
  }
  assert.equal(validate("pageSheetMaxWidth", "").pageSheetMaxWidth, "");
});

test("sheet shape fields without a width are named in a warning and never block", () => {
  assert.deepEqual(inertPageSheetFields({ pageSheetRadius: "1", pageSheetElevation: "2", pageSheetBlockInset: "" }), [
    "pageSheetRadius", "pageSheetElevation",
  ]);
  assert.deepEqual(inertPageSheetFields({ pageSheetMaxWidth: "64", pageSheetRadius: "1" }), []);
  assert.deepEqual(inertPageSheetFields({}), []);
  const lines = [];
  assert.deepEqual(reportInertPageSheetFields({ pageSheetBlockInset: "2" }, line => lines.push(line)), ["pageSheetBlockInset"]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /appearance\.page_sheet_inert.*pageSheetBlockInset/u);
});

const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/_shared/article-appearance-vectors.json", import.meta.url), "utf8"));

test("page and reading layout fields follow the shared vectors", () => {
  for (const { field, value, valid } of FIXTURE.cases) {
    if (valid) assert.equal(validate(field, value)[field], value, `${field} ${JSON.stringify(value)}`);
    else {
      assert.throws(() => validate(field, value), { code: "theme.setting_invalid", field: `taproot-styles.${field}` }, `${field} ${JSON.stringify(value)}`);
    }
  }
});

test("a refused number names its range and decimals, and the nearest spelling that works", () => {
  const message = (name, value) => {
    try {
      validate(name, value);
    } catch (error) {
      return error.message;
    }
    return "";
  };
  assert.match(message("cornerArtworkInset", "-0"), /from -4 to 4 with at most two decimals\. Use "0" in place of "-0"\./u);
  assert.match(message("horizontalRuleArtworkSize", "1."), /Use "1" in place of "1\."/u);
  assert.match(message("horizontalRuleLength", "40.1"), /from 1 to 40 with at most one decimal\. Use "40" in place of "40\.1"/u);
  assert.doesNotMatch(message("horizontalRuleArrangement", "wave"), /in place of/u);
  assert.match(message("readingWidth", "47.2"), /20 to 72 in 0.25 rem steps\. Use "47.25"/u);
});

test("rule arrangement fields that cannot show are named in a warning and never block", () => {
  const field = list => list.map(({ field: name }) => name);
  assert.deepEqual(field(inertRuleArrangementFields({ horizontalRuleArrangement: "repeat", horizontalRuleLength: "8" })), [
    "horizontalRuleArrangement", "horizontalRuleLength",
  ]);
  assert.deepEqual(field(inertRuleArrangementFields({ horizontalRuleArtwork: { art: "ornament" }, horizontalRuleLength: "8" })), ["horizontalRuleLength"]);
  assert.deepEqual(inertRuleArrangementFields({
    horizontalRuleArtwork: { art: "ornament" }, horizontalRuleArrangement: "between-rules", horizontalRuleLength: "8",
  }), []);
  assert.deepEqual(inertRuleArrangementFields({}), []);
  // A push judges the site's value for a field the workspace leaves out.
  assert.deepEqual(inertRuleArrangementFields({ horizontalRuleLength: "8" }, { horizontalRuleArtwork: '{"art":"ornament"}' }).map(item => item.field), ["horizontalRuleLength"]);
  const lines = [];
  assert.deepEqual(reportInertRuleArrangement({ horizontalRuleArtworkSize: "3" }, line => lines.push(line)), ["horizontalRuleArtworkSize"]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /appearance\.horizontal_rule_arrangement_inert.*horizontalRuleArtworkSize/u);
});

test("reading layout sends only present settings and writes wide as the empty default", () => {
  const documents = Object.fromEntries(SETTINGS_GROUPS.map(group => [
    group.settingsType,
    Object.fromEntries(APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === group.settingsType)
      .filter(field => !field.onlyIfPresent).map(({ name, default: value }) => [name, value])),
  ]));
  const style = documents[SETTINGS_TYPE_TAPROOT_STYLES];
  const readingWrites = () => buildAppearanceScalarOperations(documents, new Set())
    .filter(({ setting }) => setting === "readingWidth" || setting === "readingMediaWidth")
    .map(({ setting, value }) => [setting, value]);
  assert.deepEqual(readingWrites(), []);
  Object.assign(style, { readingWidth: "47.50", readingMediaWidth: "wide" });
  assert.deepEqual(readingWrites(), [["readingWidth", "47.5"], ["readingMediaWidth", ""]]);

  const group = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const projected = projectSettingsGroup(group, { styleSettings: { readingWidth: "47.50", readingMediaWidth: "wide" } });
  assert.equal(projected.readingWidth, "47.5");
  assert.equal(Object.hasOwn(projected, "readingMediaWidth"), false);
});

test("footerArtwork above a disabled footer is named in a warning and never blocks (TR01481)", () => {
  const layers = [{ art: "ornament", height: { wide: 3 } }];
  assert.equal(inertFooterArtwork(layers, { enabled: false }), true);
  assert.equal(inertFooterArtwork(JSON.stringify(layers), {}), true);
  assert.equal(inertFooterArtwork(layers, { enabled: true }), false);
  assert.equal(inertFooterArtwork([], { enabled: false }), false);
  assert.equal(inertFooterArtwork("", { enabled: false }), false);
  assert.equal(inertFooterArtwork(undefined, { enabled: false }), false);
  // No footer document to judge, and a value validate refuses on its own, stay quiet here.
  assert.equal(inertFooterArtwork(layers, undefined), false);
  assert.equal(inertFooterArtwork([{ art: "ornament" }], { enabled: false }), false);
  const lines = [];
  assert.equal(reportInertFooterArtwork(layers, { enabled: false }, line => lines.push(line)), true);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /appearance\.footer_artwork_inert.*footerArtwork.*footerSettings\.enabled/u);
});

test("the effective footerArtwork is the workspace's, else the site's", () => {
  const saved = { styleSettings: { footerArtwork: "[saved]" } };
  assert.equal(effectiveFooterArtwork({ footerArtwork: [] }, saved).length, 0);
  assert.equal(effectiveFooterArtwork({}, saved), "[saved]");
  assert.equal(effectiveFooterArtwork(undefined, undefined), undefined);
});

test("footerArtwork validates as a scalar: [] and an empty string are no value, a bad layer names its path", () => {
  const field = "footerArtwork";
  for (const value of ["", [], [{ art: "ornament", height: { wide: 3, compact: 3 }, align: "start" }]]) {
    assert.doesNotThrow(() => validate(field, value), JSON.stringify(value));
  }
  assert.throws(
    () => validate(field, [{ art: "ornament", height: { wide: 21 } }]),
    error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.footerArtwork[0].height.wide",
  );
  assert.throws(
    () => validate(field, "{"),
    error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.footerArtwork",
  );
});
