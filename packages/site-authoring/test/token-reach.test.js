import assert from "node:assert/strict";
import test from "node:test";

import { buildTokenPaintCatalog, decodeTokenPaint } from "../src/token-reach.js";

test("a form field's layer is explained on every layer a field can paint", () => {
  const { tokens, paintCatalog } = buildTokenPaintCatalog(["layer2", "layer3", "layer4"]);
  for (const name of Object.keys(tokens)) {
    const { paintNotes, paints } = tokens[name];
    const [note] = paintNotes.filter(({ text }) => text.startsWith("A form field paints one layer above"));
    const row = decodeTokenPaint(paintCatalog, name, paints[note.paintIndex]);
    assert.deepEqual([row.component, row.label], ["esp-input", "field surface layer fill"], name);
  }
});

test("help tokens names the one layer each chrome surface paints (Espalier 7.6.0)", () => {
  const layers = ["layer1", "layer2", "layer3", "layer4"];
  const { tokens, paintCatalog } = buildTokenPaintCatalog(layers);
  const paintedBy = (component, label) => layers.filter((name) =>
    tokens[name].paints.some((paint) => {
      const row = decodeTokenPaint(paintCatalog, name, paint);
      return row.component === component && row.label === label;
    })
  );
  // TR01417: the footer base and header bar paint layer2, the menu drawer layer1.
  assert.deepEqual(paintedBy("esp-footer", "surface layer fill"), ["layer2"]);
  assert.deepEqual(paintedBy("esp-header", "surface layer fill"), ["layer2"]);
  assert.deepEqual(paintedBy("esp-menu", "drawer background"), ["layer1"]);
});
