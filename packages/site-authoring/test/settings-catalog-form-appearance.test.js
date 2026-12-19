import assert from "node:assert/strict";
import test from "node:test";

import { checkTagDestinationTargets, normalizeTagDestinations } from "../src/appearance-contract.js";
import { projectSettingsGroup, SETTINGS_GROUPS } from "../src/settings-catalog.js";

const publishingPreferences = SETTINGS_GROUPS.find((group) => group.file === "site-publishing-preferences.json");
const project = (sitePublishingPreferences) =>
  projectSettingsGroup(publishingPreferences, { sitePublishingPreferences });

test("sparse settings preserve default-on form background and shadow", () => {
  for (const source of [undefined, {}]) {
    const settings = project(source);
    assert.equal(settings.formBoxBackground, true);
    assert.equal(settings.formBoxBorder, false);
    assert.equal(settings.formBoxShadow, true);
  }
});

test("publishing settings preserve an omitted form width and explicit content as different values", () => {
  assert.equal(Object.hasOwn(project({}), "formBoxWidth"), false);
  for (const [authored, canonical] of [["reading", "reading"], ["content", "content"], ["47.50", "47.5"]]) {
    assert.equal(project({ formBoxWidth: authored }).formBoxWidth, canonical);
  }
});

for (const setting of ["codeCopyEnabled", "codeHighlightingEnabled"]) {
  test(`projects ${setting} as an off-by-default boolean`, () => {
    assert.equal(project({})[setting], false);
    assert.equal(project({ [setting]: false })[setting], false);
    assert.equal(project({ [setting]: true })[setting], true);
  });
}

test("explicit form appearance booleans survive a settings snapshot round trip", () => {
  const settings = project({ formBoxBackground: false, formBoxBorder: true, formBoxShadow: false });
  assert.equal(settings.formBoxBackground, false);
  assert.equal(settings.formBoxBorder, true);
  assert.equal(settings.formBoxShadow, false);
  assert.deepEqual(project(JSON.parse(JSON.stringify(settings))), settings);
});

test("tag destinations use one case-insensitive identity and round-trip the pulled resource", () => {
  const resourceId = "11111111-1111-4111-8111-111111111111";
  const destinations = normalizeTagDestinations({ "Small Soups": resourceId });
  assert.deepEqual(destinations, { "small-soups": resourceId });
  assert.deepEqual(project({ tagDestinations: destinations }).tagDestinations, destinations);
  assert.throws(() => normalizeTagDestinations({ Soups: resourceId, soups: resourceId }),
    { code: "theme.tag_destinations_invalid" });
  assert.throws(() => normalizeTagDestinations({ Soups: "/soups" }),
    { code: "theme.tag_destination_page_invalid" });
  assert.throws(() => checkTagDestinationTargets(destinations, {}, { pages: [] }),
    { code: "theme.tag_destination_tag_unknown" });
  assert.throws(() => checkTagDestinationTargets(destinations, {}, {
    pages: [{ baseline: { authoredTagSlugs: ["small-soups"] } }],
  }), { code: "theme.tag_destination_page_unknown" });
  checkTagDestinationTargets(destinations, {}, {
    pages: [{ resourceId, baseline: { authoredTagSlugs: ["small-soups"] } }],
  });
  const unassignedTag = {
    presentation: { authoredTagSlugs: ["small-soups"] },
    pages: [{ resourceId }],
  };
  checkTagDestinationTargets(destinations, {}, unassignedTag);
  assert.throws(() => checkTagDestinationTargets(destinations, {}, unassignedTag, undefined, []),
    { code: "theme.tag_destination_tag_unknown" });

  const notices = [];
  checkTagDestinationTargets(destinations, destinations, { pages: [] }, (notice) => notices.push(notice));
  assert.match(notices[0], /small-soups.*stay plain/u);
});
