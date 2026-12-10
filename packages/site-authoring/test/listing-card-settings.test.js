import { encodeTheme } from "@taprootio/espalier/shared/theme";
import assert from "node:assert/strict";
import test from "node:test";

import { APPEARANCE_SCALAR_FIELDS, buildAppearanceScalarOperations } from "../src/appearance-contract.js";
import {
  projectSettingsGroup,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
} from "../src/settings-catalog.js";
import { requireFolderCardContexts, requireSurfaceContexts } from "../src/theme-validation.js";

// TR01438: the site's listing card default is pulled, validated and written like any other presentation choice.

const GROUP = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES);
const project = sitePublishingPreferences => projectSettingsGroup(GROUP, { sitePublishingPreferences });

const operations = values => {
  const documents = Object.fromEntries(SETTINGS_GROUPS.map(group => [group.settingsType, {}]));
  for (const field of APPEARANCE_SCALAR_FIELDS) {
    if (!field.optional) documents[field.settingsType][field.name] = field.default;
  }
  Object.assign(documents[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES], values);
  return buildAppearanceScalarOperations(documents, new Set())
    .filter(operation => operation.setting.startsWith("listingCard"));
};

test("a pull keeps the stored listing card choices and answers grow for a site that never set one", () => {
  // A server that predates the setting sends none of the three, and the workspace then records none.
  assert.deepEqual(
    ["listingCardInteraction", "listingCardBorderWidth", "listingCardContext"].map(name => Object.hasOwn(project({}), name)),
    [false, false, false],
  );
  assert.equal(project({ listingCardInteraction: "grow", listingCardBorderWidth: 1 }).listingCardBorderWidth, 1);
  const stored = project({ listingCardInteraction: "press", listingCardBorderWidth: 0, listingCardContext: "band" });
  assert.equal(stored.listingCardInteraction, "press");
  assert.equal(stored.listingCardBorderWidth, 0);
  assert.equal(stored.listingCardContext, "band");
  assert.equal(project({ listingCardInteraction: "wobble" }).listingCardInteraction, "grow");
});

test("a pull keeps the stored card layout and image shape and answers overlay and theme for an unknown one (TR01483)", () => {
  assert.deepEqual(
    ["listingCardLayout", "listingCardImageShape"].map(name => Object.hasOwn(project({}), name)),
    [false, false],
  );
  const stored = project({ listingCardLayout: "below", listingCardImageShape: "arch" });
  assert.equal(stored.listingCardLayout, "below");
  assert.equal(stored.listingCardImageShape, "arch");
  const unknown = project({ listingCardLayout: "grid", listingCardImageShape: "round" });
  assert.equal(unknown.listingCardLayout, "overlay");
  assert.equal(unknown.listingCardImageShape, "theme");
});

test("a push writes the card layout and image shape, and an empty string writes their defaults (TR01483)", () => {
  assert.deepEqual(
    operations({ listingCardLayout: "below", listingCardImageShape: "arch" }).map(({ setting, value }) => [setting, value]),
    [["listingCardLayout", "below"], ["listingCardImageShape", "arch"]],
  );
  assert.deepEqual(
    operations({ listingCardLayout: "", listingCardImageShape: "" }).map(({ setting, value }) => [setting, value]),
    [["listingCardLayout", "overlay"], ["listingCardImageShape", "theme"]],
  );
});

test("a push refuses a card layout or image shape the site cannot render, naming the field and choices (TR01483)", () => {
  for (
    const [values, field, choices] of [
      [{ listingCardLayout: "grid" }, "site-publishing-preferences.listingCardLayout", ["overlay", "below"]],
      [{ listingCardImageShape: "round" }, "site-publishing-preferences.listingCardImageShape", ["theme", "square", "arch"]],
    ]
  ) {
    assert.throws(
      () => operations(values),
      error => error?.field === field && choices.every(choice => error.message.includes(choice)),
      field,
    );
  }
});

test("a workspace without the listing card fields writes none of them, so an older pull still pushes", () => {
  assert.deepEqual(operations({}), []);
});

test("a push writes the listing card choices as strings in registry order", () => {
  assert.deepEqual(
    operations({ listingCardInteraction: "lift", listingCardBorderWidth: 3, listingCardContext: "band" })
      .map(({ setting, value }) => [setting, value]),
    [["listingCardInteraction", "lift"], ["listingCardBorderWidth", "3"], ["listingCardContext", "band"]],
  );
  assert.deepEqual(
    operations({ listingCardInteraction: "", listingCardBorderWidth: "" }).map(({ setting, value }) => [setting, value]),
    [["listingCardInteraction", "grow"], ["listingCardBorderWidth", "1"]],
  );
});

test("a push refuses a listing card choice the site cannot render", () => {
  for (
    const [values, field] of [
      [{ listingCardInteraction: "wobble" }, "site-publishing-preferences.listingCardInteraction"],
      [{ listingCardBorderWidth: 21 }, "site-publishing-preferences.listingCardBorderWidth"],
      [{ listingCardBorderWidth: 2.5 }, "site-publishing-preferences.listingCardBorderWidth"],
      [{ listingCardBorderWidth: "wide" }, "site-publishing-preferences.listingCardBorderWidth"],
      [{ listingCardContext: 7 }, "site-publishing-preferences.listingCardContext"],
    ]
  ) {
    assert.throws(() => operations(values), error => error?.field === field, field);
  }
});

test("the listing card context must be declared by both themes, and one still in use cannot be dropped", () => {
  const both = { contexts: { band: {} } };
  const other = { contexts: { other: {} } };
  requireSurfaceContexts({ lightTheme: both, darkTheme: both, listingCardContext: "band" });
  requireSurfaceContexts({ lightTheme: both, darkTheme: both, listingCardContext: "" });
  assert.throws(
    () => requireSurfaceContexts({ lightTheme: both, darkTheme: other, listingCardContext: "band" }),
    error => error?.code === "settings.context_unknown" && error?.field === "site-publishing-preferences.listingCardContext",
  );
  const current = {
    styleSettings: { lightTheme: encodeTheme(both), darkTheme: encodeTheme(both) },
    sitePublishingPreferences: { listingCardContext: "band" },
  };
  assert.throws(
    () => requireSurfaceContexts({ lightTheme: both, darkTheme: other, listingCardContext: "band" }, current),
    error => error?.code === "theme.context_in_use" && /listing card still uses context 'band'/u.test(error.message),
  );
});

test("a theme cannot drop a context a folder in the workspace still names as its card colors (TR01474)", () => {
  const both = { contexts: { band: {} } };
  const other = { contexts: { other: {} } };
  const current = { styleSettings: { lightTheme: encodeTheme(both), darkTheme: encodeTheme(both) } };
  const folders = [{ path: "/recipes", file: "pages/recipes.pm.json", context: "band" }];

  requireFolderCardContexts({ lightTheme: both, darkTheme: both }, current, folders);
  // Dropped from one scheme is dropped: the pair must both declare it.
  assert.throws(
    () => requireFolderCardContexts({ lightTheme: both, darkTheme: other }, current, folders),
    error => error?.code === "theme.context_in_use" && error.field === "pages/recipes.pm.json"
      && /'\/recipes'/u.test(error.message) && /--card-context ""/u.test(error.message),
  );
  // A name the site's themes never declared is the page push's to refuse, not this push's.
  requireFolderCardContexts(
    { lightTheme: other, darkTheme: other },
    current,
    [{ path: "/news", file: "pages/news.pm.json", context: "never-declared" }],
  );
  // No folder, or nothing to compare with, refuses nothing.
  requireFolderCardContexts({ lightTheme: other, darkTheme: other }, current, []);
  requireFolderCardContexts({ lightTheme: other, darkTheme: other }, undefined, folders);
});
