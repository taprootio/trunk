import assert from "node:assert/strict";
import test from "node:test";

import {
  formPlacementPresentationIssues,
  isSafeFormPlacementLink,
  readFormPlacementPresentation,
} from "../src/_shared/form-placement-presentation.js";
import { formPresentationHash } from "../src/form-references.js";

test("form presentation text counts scalars and refuses unstorable values", () => {
  const fields = [
    ["heading", 200, text => ({ heading: text })],
    ["introduction", 1000, text => ({ introduction: text })],
    ["finePrint.text", 400, text => ({ finePrint: { text } })],
    ["finePrint.linkLabel", 120, linkLabel => ({ finePrint: { linkLabel, linkUrl: "/privacy" } })],
  ];
  for (const [field, boundary, presentation] of fields) {
    assert.deepEqual(formPlacementPresentationIssues(presentation("🌱".repeat(boundary))), []);
    assert.deepEqual(formPlacementPresentationIssues(presentation("🌱".repeat(boundary + 1))).map(issue => issue.field), [field]);
  }
  assert.deepEqual(
    formPlacementPresentationIssues({ heading: "News\0", introduction: "\uD800", finePrint: { linkLabel: "Privacy" } })
      .map(issue => issue.field),
    ["heading", "introduction", "finePrint.linkUrl"],
  );
  assert.deepEqual(formPlacementPresentationIssues({ finePrint: { linkUrl: "/privacy" } }).map(issue => issue.field), ["finePrint.linkLabel"]);
  assert.deepEqual(formPlacementPresentationIssues({ finePrint: {} }).map(issue => issue.field), ["finePrint"]);
});

test("fine print admits complete root-relative or HTTPS links and keeps usable text", () => {
  for (const url of ["/privacy?site=home#cookies", "HTTPS://example.test/privacy", 'https://example.test/a"b']) {
    assert.equal(isSafeFormPlacementLink(url), true, url);
    assert.deepEqual(readFormPlacementPresentation({ finePrint: { linkLabel: "Privacy", linkUrl: url } }), {
      finePrint: { linkLabel: "Privacy", linkUrl: url },
    });
  }
  for (const url of [
    "//example.test/privacy", "https:///example.test", "https://author@example.test", "https://@example.test",
    "http://example.test", "https://example.test\\privacy", "/privacy\u0085", "javascript:alert(1)",
  ]) {
    assert.equal(isSafeFormPlacementLink(url), false, url);
    assert.deepEqual(readFormPlacementPresentation({
      context: "newsletter", finePrint: { text: "Read our policy", linkLabel: "Privacy", linkUrl: url },
    }), { context: "newsletter", finePrint: { text: "Read our policy" } });
  }
  assert.deepEqual(readFormPlacementPresentation({ finePrint: {} }), {});
  assert.deepEqual(formPlacementPresentationIssues({ context: "newsletter" }, new Set(["newsletter"])), []);
  assert.deepEqual(formPlacementPresentationIssues({ context: "newsletter\n" }).map(issue => issue.field), ["context"]);
});

test("the saved form presentation follows each form's identity rather than the order of the blocks", () => {
  const placed = (data) => ({ type: "componentBlock", attrs: { componentType: "form", componentData: JSON.stringify(data) } });
  const body = (...content) => ({ type: "doc", content });
  assert.equal(formPresentationHash(body(placed({ reusableKey: "mail" }))), undefined);

  const previous = formPresentationHash(body(placed({ formKey: "mail", width: "47.50" }), placed({ reusableKey: "mail", width: "content" })));
  const reordered = body(placed({ reusableKey: "mail", width: "content" }), placed({ formKey: "mail", width: "47.5" }));
  const swapped = body(placed({ formKey: "mail", width: "content" }), placed({ reusableKey: "mail", width: "47.5" }));
  assert.equal(formPresentationHash(reordered), previous);
  assert.notEqual(formPresentationHash(swapped), previous);
});
