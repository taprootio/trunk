import assert from "node:assert/strict";
import test from "node:test";

import {
  createPage,
  getSiteAuthoringCapabilities,
  requireAuthoredTagSnapshot,
  updatePage,
  wireAuthoredTagFields,
} from "../src/api.js";
import { authoredTagSlug, validateAuthoredTagNames } from "../src/_shared/authored-tag-names.js";
import { outcomeUnknown } from "../src/errors.js";
import { isSystemPageTypeTag } from "../src/_shared/page-type-tags.js";
import { ApiError } from "../src/transport.js";
import { projectAuthoredTagSnapshot } from "../src/typed-pages.js";
import { pageSourceRegistry } from "../src/workspace.js";
import aliases from "./fixtures/_shared/authored-tag-alias-corpus.json" with { type: "json" };

const TAG_REVISION = `v1:${"a".repeat(64)}`;
const BODY_REVISION = `v2:${"b".repeat(64)}`;
const EXPECTED = { expectedAuthoredTagRevision: TAG_REVISION, expectedBodyRevision: BODY_REVISION };
const ENTRY = { id: "710c45d9-e69a-4a8b-bb24-fd9dc93ad615", name: "Trails", slug: "trails" };
const PAGE_ID = "forest";

test("tag slug normalization follows the server alias corpus", () => {
  for (const { name, slug, reserved } of aliases) {
    assert.equal(authoredTagSlug(name), slug, name);
    assert.equal(isSystemPageTypeTag(name, slug), reserved, name);
    if (reserved || slug === "") assert.equal(validateAuthoredTagNames([name]).field, "tags[0]", name);
  }
  assert.equal(isSystemPageTypeTag("rECIPE", "legacy-other-slug"), true);
  assert.equal(isSystemPageTypeTag("Legacy label", "RECIPE"), true);
});

test("tag validation trims server whitespace and checks list size, Unicode scalars and duplicate slugs", () => {
  const long = `A${"📖".repeat(99)}`;
  assert.deepEqual(validateAuthoredTagNames(["\u2007Trails\u2007", long]), {
    names: ["Trails", long],
    slugs: ["a", "trails"],
  });
  for (const [list, field] of [
    [Array.from({ length: 101 }, (_, i) => `Tag ${i}`), "tags"],
    [[`${long}📖`], "tags[0]"],
    [["Trail\u0085running"], "tags[0]"],
    [["Trail\uD800"], "tags[0]"],
    [["Café", "CAFE"], "tags[1]"],
  ]) {
    assert.equal(validateAuthoredTagNames(list).field, field);
  }
});

test("an explicit false capability is distinct from an older route and a malformed response", async () => {
  const flags = { authoredTagWritesEnabled: false, authoredTagWritesPermitted: true };
  const siteId = "site";
  const client = { request: async (path) => {
    assert.equal(path, "v1/sites/site/authoring-capabilities");
    return flags;
  } };
  assert.deepEqual(await getSiteAuthoringCapabilities(client, siteId), flags);
  await assert.rejects(
    getSiteAuthoringCapabilities({ request: async () => ({ authoredTagWritesEnabled: true }) }, siteId),
    { code: "api.authoring_capabilities_contract", field: "authoredTagWritesPermitted" },
  );
  const refusing = (error) => ({ request: async () => { throw error; } });
  assert.equal(await getSiteAuthoringCapabilities(refusing(new ApiError(404, {}, {})), siteId), undefined);
  for (const refusal of [new ApiError(404, { code: 5 }, {}), new ApiError(403, { code: 7 }, {})]) {
    await assert.rejects(getSiteAuthoringCapabilities(refusing(refusal), siteId), (error) => error === refusal);
  }
});

test("a snapshot wrapper with no repeated entries is empty, and malformed wire entries fail closed", () => {
  assert.deepEqual(requireAuthoredTagSnapshot({ authoredTagSnapshot: { revision: TAG_REVISION } }), {
    revision: TAG_REVISION,
    entries: [],
  });
  for (const [snapshot, field] of [
    [undefined, "authoredTagSnapshot"],
    [{ entries: [] }, "authoredTagSnapshot.revision"],
    [{ revision: TAG_REVISION, entries: null }, "authoredTagSnapshot.entries"],
    [{ revision: TAG_REVISION, entries: [{ ...ENTRY, id: undefined }] }, "authoredTagSnapshot.entries[0]"],
    [{ revision: TAG_REVISION, entries: [ENTRY, ENTRY] }, "authoredTagSnapshot.entries[1]"],
  ]) {
    assert.throws(() => requireAuthoredTagSnapshot({ authoredTagSnapshot: snapshot }), {
      code: "api.authored_tag_snapshot_contract",
      field,
    });
  }
});

test("a structurally complete legacy snapshot is projected only when every name round-trips", () => {
  assert.deepEqual(projectAuthoredTagSnapshot({ entries: [ENTRY, { name: "Birds", slug: "birds" }] }), {
    names: ["Birds", "Trails"],
    slugs: ["birds", "trails"],
  });
  for (const entry of [
    { ...ENTRY, name: "a".repeat(101) },
    { ...ENTRY, name: "\tTrails" },
    { ...ENTRY, slug: "old-trails" },
    { ...ENTRY, name: "Recipe", slug: "legacy-recipe" },
  ]) {
    assert.equal(projectAuthoredTagSnapshot({ entries: [entry] }).field, "tags[0]");
  }
});

test("the workspace tag baseline preserves omission separately from an explicit clear", () => {
  const manifest = (baseline) => ({ pages: [{ pageId: PAGE_ID, file: "pages/forest.md", baseline }] });
  for (const slugs of [null, [], ["zebra", "a-b"]]) {
    const baseline = { revision: BODY_REVISION, authoredTagRevision: TAG_REVISION, authoredTagSlugs: slugs };
    assert.deepEqual(pageSourceRegistry(manifest(baseline)).get(PAGE_ID).baseline, {
      ...baseline,
      authoredTagSlugs: slugs === null ? null : [...slugs].sort(),
    });
  }
  for (const incomplete of [
    { authoredTagRevision: TAG_REVISION },
    { authoredTagSlugs: [] },
    { authoredTagSlugs: ["recipe"], authoredTagRevision: TAG_REVISION },
  ]) {
    assert.deepEqual(
      pageSourceRegistry(manifest({ ...incomplete, revision: BODY_REVISION })).get(PAGE_ID).baseline,
      { revision: BODY_REVISION },
    );
  }
});

test("typed page mutations send distinct omitted, cleared and named lists and require a tagged receipt", async () => {
  const posted = [];
  let receipt = { pageId: PAGE_ID, bodyRevision: BODY_REVISION, authoredTagRevision: TAG_REVISION };
  const client = { request: async (path, options) => {
    posted.push([path, options.method, options.body]);
    return receipt;
  } };
  const ordinary = await updatePage(client, PAGE_ID, { pageId: PAGE_ID, ...wireAuthoredTagFields(undefined, EXPECTED) });
  assert.equal(Object.hasOwn(ordinary, "authoredTagRevision"), false);
  assert.equal(
    (await updatePage(client, PAGE_ID, { pageId: PAGE_ID, ...wireAuthoredTagFields([], EXPECTED) })).authoredTagRevision,
    TAG_REVISION,
  );
  assert.equal(
    (await createPage(client, { ...wireAuthoredTagFields(["  Trails  "]) })).authoredTagRevision,
    TAG_REVISION,
  );
  assert.equal(
    (await updatePage(client, PAGE_ID, { authoredTags: {}, ...EXPECTED })).authoredTagRevision,
    TAG_REVISION,
  );
  assert.deepEqual(posted, [
    [`v1/pages/${PAGE_ID}`, "PATCH", { pageId: PAGE_ID }],
    [`v1/pages/${PAGE_ID}`, "PATCH", { pageId: PAGE_ID, authoredTags: { names: [] }, ...EXPECTED }],
    ["v1/pages", "POST", { authoredTags: { names: ["Trails"] } }],
    [`v1/pages/${PAGE_ID}`, "PATCH", { authoredTags: {}, ...EXPECTED }],
  ]);

  for (const field of Object.keys(EXPECTED)) {
    await assert.rejects(
      updatePage(client, PAGE_ID, { authoredTags: { names: [] }, ...EXPECTED, [field]: undefined }),
      { code: "pages.tag_revision_required", field },
    );
  }
  assert.equal(posted.length, 4);

  for (const authoredTagRevision of [undefined, "invalid"]) {
    receipt = { ...receipt, authoredTagRevision };
    await assert.rejects(
      updatePage(client, PAGE_ID, wireAuthoredTagFields([], EXPECTED)),
      (error) => error.code === "api.page_contract" && error.field === "authoredTagRevision" && outcomeUnknown(error),
    );
  }
});
