import assert from "node:assert/strict";
import test from "node:test";

import corpus from "./fixtures/_shared/social-link-url-corpus.json" with { type: "json" };
import { findSocialPlatform, isRenderableSocialLink, isSocialLinkUrl, SOCIAL_LINK_URL_MAX_LENGTH, trimSocialLinkInput } from "../src/_shared/social-link-url.js";

// The same corpus runs through the generator's copy, the editor's import of
// shared/social-link-url.ts and the API's own port (TR01324).
for (const { value, valid } of corpus.entries) {
  test(`judges ${JSON.stringify(value)} as ${valid} exactly as written`, () => {
    assert.equal(isSocialLinkUrl(value), valid);
  });
}

for (const { value, trimmed } of corpus.entries) {
  test(`trims ${JSON.stringify(value)} to ${JSON.stringify(trimmed)}`, () => {
    assert.equal(trimSocialLinkInput(value), trimmed);
  });
}

test("refuses values that are not text and holds the length bound", () => {
  for (const value of [undefined, null, 5, {}, ["https://example.com"]]) {
    assert.equal(isSocialLinkUrl(value), false);
  }
  assert.equal(SOCIAL_LINK_URL_MAX_LENGTH, 2048);
});

test("renders known platforms and rejects unknown platforms through the compiled vocabulary", () => {
  const url = corpus.entries.find(entry => entry.valid).value;
  assert.ok(findSocialPlatform("other"));
  assert.equal(isRenderableSocialLink({ platform: "other", url }), true);
  assert.equal(isRenderableSocialLink({ platform: "unknown", url }), false);
});
