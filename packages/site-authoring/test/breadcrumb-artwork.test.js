import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { readBreadcrumbArtworkSettings } from "../src/appearance-contract.js";
import { decodeBreadcrumbArtwork, importBreadcrumbSvg, renderBreadcrumbArtwork } from "../src/_shared/breadcrumb-artwork.js";

const SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1L4 8" fill="none" stroke="#8c4" stroke-width="3"/></svg>';

test("breadcrumb artwork keeps original paint or follows the separator color", () => {
  for (const [themed, paint] of [[true, "currentColor"], [false, "#8c4"]]) {
    const { artwork } = importBreadcrumbSvg(SVG, themed);
    assert.ok(artwork);
    assert.equal(artwork.paths[0].fill, "none");
    assert.equal(artwork.paths[0].stroke, paint);
    const stored = JSON.stringify(artwork);
    assert.deepEqual(decodeBreadcrumbArtwork(stored), artwork);
    assert.match(renderBreadcrumbArtwork(stored, themed), /aria-hidden="true" focusable="false"/u);
    assert.equal(renderBreadcrumbArtwork(stored, themed).includes("data-mirror-rtl"), themed);
  }
});

test("breadcrumb artwork rejects content outside its geometry and paint contract", () => {
  for (const input of [
    SVG.replace("<path", '<path onload="x"'),
    SVG.replace("<path", '<path style="fill:red"'),
    SVG.replace("<path", '<path transform="scale(2)"'),
    SVG.replace("#8c4", "url(#paint)"),
    SVG.replace("M1 1L4 8", "not path data"),
    SVG.replace("M1 1L4 8", "M1Z"),
    SVG.replace("M1 1L4 8", "M1 1A4 4 45 2 1 8 8"),
    SVG.replace("0 0 24 24", "0 0 0 24"),
    SVG.replace("</svg>", '<use href="/asset.svg#mark"/></svg>'),
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///tmp/local.xml">]>' + SVG,
    SVG.repeat(70),
  ]) {
    assert.ok("reason" in importBreadcrumbSvg(input, true));
  }
  const { artwork } = importBreadcrumbSvg(SVG, false);
  artwork.paths[0].fill = 'none" onload="x';
  assert.equal(renderBreadcrumbArtwork(JSON.stringify(artwork), true), undefined);
});

test("the workspace imports separate marks and names a refused file", async context => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-breadcrumbs-"));
  context.after(() => rm(workspace, { recursive: true, force: true }));
  await writeFile(join(workspace, "sprig.svg"), SVG);
  await writeFile(join(workspace, "bubbles.svg"), SVG.replace("#8c4", "#def"));
  const style = {
    breadcrumbSeparatorArtwork: { file: "sprig.svg" },
    breadcrumbTrailEndArtwork: { file: "bubbles.svg", color: "original" },
  };
  const converted = await readBreadcrumbArtworkSettings(workspace, style);
  assert.equal(converted.breadcrumbSeparatorArtwork.paths[0].stroke, "currentColor");
  assert.equal(converted.breadcrumbTrailEndArtwork.paths[0].stroke, "#def");
  assert.equal(style.breadcrumbSeparatorArtwork.file, "sprig.svg");

  for (const [svg, reason] of [
    [SVG.replace("<path", '<path onclick="doSomething()"'), "unsupported 'onclick' attribute"],
    [SVG.replace("<path", "<g><path").replace("</svg>", "</g></svg>"), "contains a <g> element"],
    [SVG.replace(' viewBox="0 0 24 24"', ""), "missing its viewBox"],
    [SVG.replace("#8c4", "red"), "named color 'red'"],
    [SVG.replace(/<path[^>]*\/>/u, path => path.repeat(17)), "17 paths, limit 16"],
  ]) {
    await writeFile(join(workspace, "bubbles.svg"), svg);
    await assert.rejects(readBreadcrumbArtworkSettings(workspace, style), error =>
      error.code === "theme.breadcrumb_artwork_invalid"
        && error.field === "taproot-styles.breadcrumbTrailEndArtwork"
        && error.message.includes("bubbles.svg")
        && error.message.includes(reason)
    );
  }
  style.breadcrumbTrailEndArtwork.fit = "cover";
  await assert.rejects(readBreadcrumbArtworkSettings(workspace, style), error =>
    error.code === "theme.breadcrumb_artwork_invalid" && error.message.includes("unknown 'fit' field")
  );
});
