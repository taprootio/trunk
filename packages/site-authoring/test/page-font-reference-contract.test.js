import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { runCli } from "../src/cli.js";
import { CONTENT_INSET_OPTIONS, contentInsetPixels } from "../src/content-inset.js";
import { LIMITS } from "../src/constants.js";
import { BADGE_FOCUS_RING, getSettableComponentProperties, supportsBadgeFocusRing } from "../src/espalier-shared.js";
import { getFontCatalogReference } from "../src/font-catalog.js";
import { getPageTypeReference, PAGE_TYPES } from "../src/reference-help.js";
import { decodePageTokenReach } from "../src/token-reach.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

const espalierDist = new URL("../", import.meta.resolve("@taprootio/espalier/shared/theme-properties"));
const readDist = (file) => readFile(new URL(file, espalierDist), "utf8");
const readSource = (file) => readFile(monorepoPath(file), "utf8");
const readTemplate = (file) => readSource(`generator/src/templates/${file}`);

async function help(...arguments_) {
  let output = "";
  let errors = "";
  const exitCode = await runCli({
    arguments_: ["help", ...arguments_],
    stdout: { write: (chunk) => { output += chunk; } },
    stderr: { write: (chunk) => { errors += chunk; } },
  });
  assert.equal(exitCode, 0, errors || output);
  return output;
}

function assertFixedValues(text, values, names) {
  assert.deepEqual(values.map(({ name }) => name), names);
  assert.match(text, /^Fixed values$/mu);
  for (const entry of values) {
    assert.deepEqual(Object.keys(entry).sort(), ["name", "source", "value", "where"]);
    for (const field of Object.values(entry)) {
      assert.equal(typeof field, "string");
      assert.ok(field.trim());
      assert.ok(text.includes(field), `text help includes ${field}`);
    }
  }
}

test("each page help topic points to the shared content inset", async () => {
  for (const type of PAGE_TYPES) {
    const { page } = JSON.parse(await help("page", type, "--json"));
    const text = await help("page", type);
    assert.deepEqual(page.contentInset, {
      file: "settings/taproot-styles.json",
      path: "settings.contentInset",
      helpCommand: "taproot-site help appearance",
    });
    assert.match(text, /Content inset uses settings\.contentInset/u);
    assert.deepEqual(page.fixedValues, getPageTypeReference(type).fixedValues);
    if (type === "recipe") assertFixedValues(text, page.fixedValues, ["recipe.anchor"]);
    else assert.deepEqual(page.fixedValues, []);
  }
});

test("appearance help describes the five effective inset choices", async () => {
  const { reference: { fields } } = JSON.parse(await help("appearance", "--json"));
  const inset = fields.find(({ path }) => path === "settings.contentInset");
  assert.equal(inset.default, "small-to-normal");
  assert.deepEqual(inset.viewportWidths, [375, 1280]);
  assert.deepEqual(inset.values, CONTENT_INSET_OPTIONS);
  assert.deepEqual(inset.sizes, CONTENT_INSET_OPTIONS.map(value => ({
    value,
    pixels: inset.viewportWidths.map(width => Number(contentInsetPixels("", value, width).toFixed(2))),
  })));
  const text = await help("appearance");
  assert.match(text, /Default theme at 375px and 1280px/u);
  assert.match(text, /small-to-normal 10.41 \/ 20.94px/u);
});

test("page help shows the reach rows for that template in text and JSON", async () => {
  const reachPath = MONOREPO_ONLY
    ? new URL("../src/template-token-reach.json", import.meta.url)
    : monorepoPath("shared", "template-token-reach.json");
  const hasFocusRing = supportsBadgeFocusRing();
  const templateReach = JSON.parse(await readFile(reachPath, "utf8")).filter(({ token, part }) =>
    hasFocusRing || (token !== BADGE_FOCUS_RING && part !== BADGE_FOCUS_RING));
  for (const type of PAGE_TYPES) {
    const stdout = await help("page", type, "--json");
    assert.ok(Buffer.byteLength(stdout) < LIMITS.githubOutputBytes, type);
    const { page } = JSON.parse(stdout);
    const tokenReach = decodePageTokenReach(page.tokenReach);
    const text = await help("page", type);
    assert.deepEqual(tokenReach, templateReach.filter(({ topics }) => topics.includes(type)), type);
    for (const { token, file, markup, part, label } of tokenReach) {
      assert.ok(text.includes(`${label} — ${token} (${file}, ${markup}, ${part})`), `${type}: ${label}`);
    }
    const paints = (selector) => tokenReach.some(({ markup }) => markup.includes(selector));
    assert.ok(paints(".taproot-table-scroll"), `${type} rich text can render a table`);
    assert.ok(paints(".taproot-video__frame"), `${type} rich text can render video`);
    assert.equal(paints("taproot-image-banner esp-image[banner]"), type !== "generated");
    assert.equal(paints(".place-map__region"), type === "generated");
    for (const label of ["default image border", "page background", "outer page canvas fill", "social links link ink"]) {
      assert.ok(tokenReach.some((row) => row.label === label), `${type} uses ${label}`);
    }
    const hasPageTitle = tokenReach.some(({ part }) => part === "--taproot-title-color");
    assert.equal(hasPageTitle, ["article", "album", "recipe", "place-review"].includes(type));

    const recipeRows = tokenReach.filter(({ file }) => file.startsWith("generator/src/templates/recipe/"));
    if (type === "recipe") {
      assert.equal(recipeRows.filter(({ token }) => token === "intent:info").length, 2);
      assert.ok(!recipeRows.some(({ markup }) => markup === ".recipe-card-tag"));
    }
    if (["article", "album", "recipe", "place-review"].includes(type)) {
      assert.deepEqual(page.tagBadges.componentProperties,
        getSettableComponentProperties().filter(({ component, syntax }) => component === "esp-badge" && syntax === "color")
          .map(({ name }) => name));
      assert.equal(Object.hasOwn(page.tagBadges, "focusRing"), hasFocusRing);
      assert.match(page.tagBadges.renders, /page header.*folder indexes and Latest Posts/u);
      assert.match(page.tagBadges.visibility, /sorted alphabetically ignoring case/u);
      assert.match(page.tagBadges.preview, /Generator-backed authoring preview/u);
      assert.match(page.tagBadges.destinations, /settings\.tagDestinations.*page resource ID/u);
      assert.ok(!(page.fixedValues ?? []).some(({ name }) => name === "recipe.tagPills"));
      assert.deepEqual(tokenReach.filter(({ markup, part }) => markup === "esp-badge" && part === "property")
        .map(({ token }) => token).sort(), ["--esp-badge-background", "--esp-badge-border-color", "--esp-badge-color"]);
      assert.deepEqual(tokenReach.filter(({ markup, part }) => markup === 'a[class="tag-badge-link"] > esp-badge' && part === "property")
        .map(({ token }) => token).sort(), [
          ...(hasFocusRing ? [BADGE_FOCUS_RING] : []),
          ...["link", "link-hover", "link-focus"].flatMap(state =>
            ["background", "border-color", "color"].map(property => `--esp-badge-${state}-${property}`)
          ),
        ].sort());
    }
    if (type === "article") {
      assert.deepEqual(recipeRows, []);
      assert.doesNotMatch(text, /generator\/src\/templates\/recipe\//u);
    }
  }
});

test("both font help shapes show only the requested upright and weight axes", async () => {
  for (const category of [undefined, "serif"]) {
    const topic = category ? ["fonts", category] : ["fonts"];
    const { fonts } = JSON.parse(await help(...topic, "--json"));
    const text = await help(...topic);
    assert.deepEqual(fonts.fixedValues, getFontCatalogReference(category).fixedValues);
    assertFixedValues(text, fonts.fixedValues, ["fonts.requestedAxes"]);
    assert.match(text, /only ital \(at 0, the upright face\) and wght \(at the font field's configured weight\)/u);
    assert.match(text, /never requests opsz, SOFT or WONK/u);
    // Espalier 7.7.0 adds the body family's bold face to every publish (TR01421).
    assert.match(text, /bold\s+companion\s+for\s+the\s+body\s+family\s+when\s+the\s+family\s+has\s+a\s+heavier\s+upright\s+face/u);
    assert.match(text, /ABeeZee,\s+still\s+renders\s+synthesized\s+bold/u);
    assert.match(text, /adds\s+no\s+preload\s+of\s+its\s+own/u);
  }
});

function fixedValue(type, name) {
  const entry = getPageTypeReference(type).fixedValues.find((value) => value.name === name);
  assert.ok(entry, `${type} documents ${name}`);
  return entry;
}

function capture(source, pattern, label) {
  const match = source.match(pattern);
  assert.ok(match, label);
  return match.slice(1);
}

test("recipe help matches the card's markup, Espalier's esp-info default and the tag styles", {
  skip: MONOREPO_ONLY,
}, async () => {
  const [body, recipe, infoDist] = await Promise.all([
    readTemplate("recipe/recipe-body.vto"),
    readTemplate("recipe/recipe.vto"),
    readDist("info/esp-info.js"),
  ]);
  const boxes = [...body.matchAll(/<esp-info\b([^>]*)>([\s\S]*?)<\/esp-info>/gu)];
  for (const labels of [
    ["Prep:", "Cook:", "Total:"], ["Servings:"],
  ]) {
    const box = boxes.find(([, , content]) => labels.every((label) => content.includes(label)));
    assert.ok(box, `the card groups ${labels.join(", ")} in esp-info`);
    assert.doesNotMatch(box[1], /(?:^|\s)intent\b/u, "esp-info supplies the intent");
  }
  const [intent] = capture(infoDist, /this\.intentBacker\s*=\s*"([\w-]+)"/u, "installed esp-info default intent");
  const { tokenReach } = getPageTypeReference("recipe");
  assert.equal(tokenReach.filter(({ token, file }) => token === `intent:${intent}`
    && file === "generator/src/templates/recipe/recipe-body.vto").length, 2);

  const [recipeId] = capture(body, /<esp-box class="recipe-card" id="([^"]+)">/u, "recipe card id");
  assert.equal(fixedValue("recipe", "recipe.anchor").value, `#${recipeId}`);
  assert.match(body, /\{\{ recipeTagsHtml \|> safe \}\}/u);
  assert.doesNotMatch(body, /class="recipe-card-tag"/u);
  assert.doesNotMatch(recipe, /\.recipe-card-tag\s*\{/u);
  assert.match(body, /<div class="recipe-tags-bar">/u);
  assert.match(recipe, /border-block-start: .* dotted /u);
  assert.equal(tokenReach.find(({ label }) => label === "recipe tag badge border")?.token, "--esp-color-border");
  assert.ok(!tokenReach.some(({ label }) => /tag pill/u.test(label)));
});
