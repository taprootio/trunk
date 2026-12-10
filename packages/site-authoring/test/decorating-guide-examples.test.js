import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { isPlainObject } from "../src/content/vocabulary.js";
import { shippedFixtureDirectory } from "../src/fixture-contract.js";
import { validateFixture } from "../src/verbs/validate.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

const HEADER = "settings/site-header.json";
const STYLES = "settings/taproot-styles.json";
const PUBLISHING = "settings/site-publishing-preferences.json";
const SVG_EXAMPLES = ["artwork/dot.svg", "artwork/leaf.svg", "artwork/wave.svg"];
const FOOTER_EXAMPLES = {
  row: { layout: "inline", brandSpan: 1, columnSpans: [1, 1] },
  stack: { layout: "stack", brandSpan: 3, columnSpans: [2] },
};

function extractExamples(markdown) {
  const examples = [...markdown.matchAll(/^ {0,3}(`{3,}|~{3,})([^`\n]*)\n([\s\S]*?)^ {0,3}\1[ \t]*$/gmu)]
    .map(([, , info, content]) => [info.trim(), content])
    .filter(([info]) => /^svg(?:\s|$)|^json\s/u.test(info));
  assert.deepEqual(examples.map(([info]) => info).sort(), [
    ...SVG_EXAMPLES.map(file => `svg ${file}`),
    `json ${HEADER}`,
    `json ${STYLES}`,
    `json ${PUBLISHING}`,
    ...Object.keys(FOOTER_EXAMPLES).map(variant => `json ${PUBLISHING} ${variant}`),
  ].sort());
  return new Map(examples);
}

function mergeSettings(settings, patch) {
  return {
    ...settings,
    ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [
      key,
      isPlainObject(value) && isPlainObject(settings[key]) ? mergeSettings(settings[key], value) : value,
    ])),
  };
}

async function editSettings(fixture, file, patch) {
  const destination = path.join(fixture, file);
  const document = JSON.parse(await readFile(destination, "utf8"));
  assert.ok(isPlainObject(patch), `${file} example must be a settings object`);
  document.settings = mergeSettings(document.settings, patch);
  await writeFile(destination, `${JSON.stringify(document, undefined, 2)}\n`);
  return document.settings;
}

test("the decorating guide's artwork and settings validate for both footer layouts", { skip: MONOREPO_ONLY }, async (context) => {
  const markdown = await readFile(monorepoPath("ux", "docs", "guides", "decorating-a-site.md"), "utf8");
  const examples = extractExamples(markdown);
  for (const [variant, { layout, brandSpan, columnSpans }] of Object.entries(FOOTER_EXAMPLES)) {
    await context.test(variant, async (subtest) => {
      const fixture = await mkdtemp(path.join(tmpdir(), "taproot-site-decorating-guide-"));
      subtest.after(() => rm(fixture, { recursive: true, force: true }));
      await cp(shippedFixtureDirectory(), fixture, { recursive: true });
      await mkdir(path.join(fixture, "artwork"), { recursive: true });
      for (const file of SVG_EXAMPLES) {
        await writeFile(path.join(fixture, file), examples.get(`svg ${file}`));
      }

      // Use a text-only brand so the footer example starts without Riverbend's logo-fit warning.
      await editSettings(fixture, STYLES, { lightLogoId: "", darkLogoId: "" });
      await editSettings(fixture, PUBLISHING, { footerSettings: { light: { logoId: "" } } });

      const header = await editSettings(fixture, HEADER, JSON.parse(examples.get(`json ${HEADER}`)));
      const styles = await editSettings(fixture, STYLES, JSON.parse(examples.get(`json ${STYLES}`)));
      await editSettings(fixture, PUBLISHING, JSON.parse(examples.get(`json ${PUBLISHING}`)));
      const publishing = await editSettings(fixture, PUBLISHING, JSON.parse(examples.get(`json ${PUBLISHING} ${variant}`)));

      // Offline validation resolves these files through the same SVG importer as theme push.
      assert.deepEqual(Object.values(styles.artworkLibrary).map(entry => entry.file).sort(), SVG_EXAMPLES);
      const bands = styles.pageArtwork.items.map(item => item.band ?? "margin");
      assert.ok(bands.includes("margin"));
      assert.ok(bands.includes("behind"));
      assert.ok(styles.footerArtwork.some(layer => layer.fill?.direction === "to bottom"
        && layer.fill.from === "--esp-color-layer-1" && layer.fill.to === "--esp-color-layer-2"));
      for (const scheme of ["lightTheme", "darkTheme"]) {
        assert.equal(styles[scheme].componentProperties["--esp-footer-border-width"], "0rem", `${scheme} footer top border`);
      }
      assert.ok(styles.cornerArtwork.art);
      assert.ok(styles.horizontalRuleArtwork.art);
      assert.equal(styles.horizontalRuleArrangement, "between-rules");
      assert.equal(styles.placeVerdictArtwork.items.length, 2);
      assert.equal(publishing.placeCardLayout, "summary");
      assert.equal(publishing.placeVerdictPosition, "end");
      assert.equal(publishing.listingCardLayout, "below");
      assert.ok(header.brandText.trim());
      assert.equal(header.showThemeToggle, true);
      const { enabled, showBrand, showBrandText, brandSpan: actualBrandSpan, linkColumns } = publishing.footerSettings;
      assert.equal(enabled, true);
      assert.equal(showBrand, true);
      assert.equal(showBrandText, true);
      assert.equal(actualBrandSpan, brandSpan);
      assert.deepEqual(linkColumns.map(column => column.span), columnSpans);
      const groups = linkColumns.flatMap(column => column.groups);
      assert.deepEqual(groups.map(group => [group.layout, group.links.length]), [[layout, 2], [layout, 2]]);

      const result = await validateFixture({ fixturePath: fixture });
      assert.equal(result.offline, true);
      assert.equal(result.findings.total, 0, JSON.stringify(result.findings.items));
    });
  }
});
