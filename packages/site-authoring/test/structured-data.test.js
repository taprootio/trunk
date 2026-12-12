import assert from "node:assert/strict";
import test from "node:test";

import { parseAuthoredPageJson, parseStructuredData } from "../src/structured-data.js";
import corpus from "../src/_shared/structured-data-corpus.json" with { type: "json" };

for (const { name, target, json, valid } of corpus.cases) {
  test(`structured data corpus: ${name}`, () => {
    const validate = () => parseStructuredData(json, target);
    if (valid) {
      assert.equal(JSON.stringify(validate()), JSON.stringify(JSON.parse(json)));
    } else {
      assert.throws(validate, (error) => error.code.startsWith("structured_data.") && error.field.startsWith("structuredData"));
    }
  });
}

test("the ProseMirror source rejects duplicate keys before losing the first value", () => {
  const text = '{"type":"doc","structuredData":{"page":{"description":"first","description":"second"}}}';
  assert.throws(
    () => parseAuthoredPageJson(text, () => new Error("Invalid page")),
    { code: "structured_data.duplicate_key", field: "structuredData.page.description" },
  );
});
