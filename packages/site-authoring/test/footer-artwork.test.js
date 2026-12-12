import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  checkFooterArtworkReferences,
  FOOTER_ARTWORK_MAX_LAYERS,
  footerArtworkUses,
  parseFooterArtwork,
  resolveFooterLayer,
} from "../src/_shared/footer-artwork.js";

const vectors = JSON.parse(await readFile(new URL("./fixtures/_shared/footer-artwork-vectors.json", import.meta.url), "utf8"));
const textOf = vector => vector.text ?? JSON.stringify(vector.input);

test("the footer artwork limits match the shared vectors", () => {
  assert.equal(FOOTER_ARTWORK_MAX_LAYERS, vectors.limits.layers);
});

for (const vector of vectors.accepted) {
  test(`footer artwork accepts ${vector.name}`, () => {
    const parsed = parseFooterArtwork(textOf(vector));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.canonical, vector.canonical);
    // The canonical text is a fixed point, and a parsed array reads the same as its text.
    assert.equal(parseFooterArtwork(parsed.canonical).canonical, vector.canonical);
    if (vector.input !== undefined) assert.equal(parseFooterArtwork(vector.input).canonical, vector.canonical);
  });
}

for (const vector of vectors.refused) {
  test(`footer artwork refuses ${vector.name}`, () => {
    const inputs = vector.input === undefined ? [textOf(vector)] : [textOf(vector), vector.input];
    for (const input of inputs) {
      const parsed = parseFooterArtwork(input);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.code, vector.reason);
      assert.ok(parsed.message.startsWith(vector.field), `${parsed.message} should start with ${vector.field}`);
    }
  });
}

for (const vector of vectors.references) {
  test(`footer artwork references: ${vector.name}`, () => {
    const problems = checkFooterArtworkReferences(vector.library, vector.input, vector.contexts);
    assert.deepEqual(problems.map(({ field, code }) => ({ field, reason: code })), vector.problems);
  });
}

for (const vector of vectors.resolve) {
  test(`footer artwork resolves ${vector.name}`, () => {
    assert.deepEqual(resolveFooterLayer(vector.layer), vector.resolved);
  });
}

test("a layer's use is read without the footer keys", () => {
  const parsed = parseFooterArtwork([
    { art: "ornament", fill: "--esp-color-link", height: { wide: 3 }, align: "end", repeat: "none" },
  ]);
  assert.deepEqual(footerArtworkUses(parsed.layers), [
    { field: "footerArtwork[0]", use: { art: "ornament", fill: "--esp-color-link" } },
  ]);
});
