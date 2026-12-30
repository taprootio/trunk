import assert from "node:assert/strict";
import test from "node:test";
import { formPlacementPresentationIssues } from "../src/_shared/form-placement-presentation.js";
import { formPresentationHash } from "../src/form-references.js";
import { getSitePageBlockCatalog } from "../src/page-block-catalog.js";
import { preflightFolderCardContexts, preflightFormPresentationWrites } from "../src/page-form-presentation.js";

const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";
const CAPABILITIES = { formPlacementPresentationWritesEnabled: true };
const block = (data) => ({ type: "componentBlock", attrs: { componentType: "form", componentData: JSON.stringify(data) } });

function page(file, contexts, { changingPresentation = false, unchanged = false } = {}) {
  const document = {
    type: "doc",
    content: contexts.map(context => block({ formKey: "signup", context })),
  };
  return {
    file,
    document,
    unchanged,
    formPresentationHash: formPresentationHash(document),
    ...(changingPresentation ? { formPresentationWrite: { formPlacementPresentationEdit: true } } : {}),
  };
}

function catalogClient(catalog) {
  const reads = [];
  return { reads, client: { request: async pathname => {
    reads.push(pathname);
    assert.equal(pathname, `v1/sites/${SITE_ID}/page-block-catalog`);
    return catalog;
  } } };
}

test("blocks an online Form context until both saved themes declare it, even when workspace validation passes", async () => {
  assert.deepEqual(formPlacementPresentationIssues({ context: "newsletter" }, new Set(["newsletter"])), []);
  const named = page("pages/signup.md", ["newsletter", "newsletter", "quiet"], { changingPresentation: true });
  named.document.content.push(block({ reusableKey: "contact", context: "ignored" }));
  const unchanged = page("pages/unchanged.md", ["other"], { unchanged: true });
  const plan = { planned: [unchanged, named], problems: [] };
  const current = catalogClient({ formPlacementPresentationWritesEnabled: true, formPlacementContextNames: ["quiet"] });
  const capabilities = await preflightFormPresentationWrites(current.client, SITE_ID, plan, CAPABILITIES);
  assert.equal(capabilities, CAPABILITIES);
  assert.equal(current.reads.length, 1);
  assert.equal(plan.problems.length, 1);
  assert.equal(plan.problems[0].file, "pages/signup.md");
  assert.equal(plan.problems[0].code, "pages.form_context_not_saved");
  assert.match(plan.problems[0].message, /newsletter.+taproot-site theme push/u);

  const afterThemePush = catalogClient({ formPlacementPresentationWritesEnabled: true, formPlacementContextNames: ["quiet", "newsletter"] });
  const subsequent = { planned: plan.planned, problems: [] };
  await preflightFormPresentationWrites(afterThemePush.client, SITE_ID, subsequent, CAPABILITIES);
  assert.deepEqual(subsequent.problems, []);
});

test("preserves unchanged Form presentation on an earlier catalog and distinguishes a current catalog with no names", async () => {
  const untouched = page("pages/existing.md", ["newsletter"], { unchanged: true });
  const onlyUnchanged = { planned: [untouched], problems: [] };
  const current = catalogClient({ formPlacementPresentationWritesEnabled: false });
  await preflightFormPresentationWrites(current.client, SITE_ID, onlyUnchanged);
  assert.equal(current.reads.length, 0);
  assert.deepEqual(onlyUnchanged.problems, []);

  const unrelatedBodyEdit = { planned: [{ ...untouched, unchanged: false }], problems: [] };
  const older = catalogClient({ placementWritesEnabled: true });
  await preflightFormPresentationWrites(older.client, SITE_ID, unrelatedBodyEdit);
  assert.equal(older.reads.length, 1);
  assert.deepEqual(unrelatedBodyEdit.problems, []);

  await preflightFormPresentationWrites(current.client, SITE_ID, unrelatedBodyEdit);
  assert.equal(unrelatedBodyEdit.problems[0].code, "pages.form_context_not_saved");
});

test("the Content catalog rejects malformed availability and ambiguous or unsafe context names", async () => {
  for (const catalog of [
    { formPlacementPresentationWritesEnabled: "true" },
    { formPlacementContextNames: "newsletter" },
    { formPlacementContextNames: ["newsletter", "newsletter"] },
    { formPlacementContextNames: ["__proto__"] },
    { formPlacementContextNames: ["riso-pink\n"] },
    { formPlacementContextNames: [null] },
  ]) {
    await assert.rejects(() => getSitePageBlockCatalog(catalogClient(catalog).client, SITE_ID), { code: "api.page_block_catalog" });
  }
});

test("a folder's card context must be in the saved themes before its page is sent, and only a sending folder is read (TR01474)", async () => {
  const folder = (file, cardContext, unchanged = false) => ({
    file, unchanged, document: { template: "generated", data: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", cardContext } },
  });
  const plan = () => ({
    planned: [folder("pages/recipes.pm.json", "band"), folder("pages/news.pm.json", ""), folder("pages/old.pm.json", "gone", true)],
    problems: [],
  });

  const missing = plan();
  const refused = catalogClient({ formPlacementContextNames: ["quiet"] });
  await preflightFolderCardContexts(refused.client, SITE_ID, missing);
  assert.equal(missing.problems.length, 1);
  assert.equal(missing.problems[0].code, "settings.context_unknown");
  assert.equal(missing.problems[0].file, "pages/recipes.pm.json");
  assert.match(missing.problems[0].message, /band.+taproot-site theme push/u);

  const saved = plan();
  await preflightFolderCardContexts(catalogClient({ formPlacementContextNames: ["band"] }).client, SITE_ID, saved);
  assert.deepEqual(saved.problems, []);

  // A site that is not Standard reports no names; the site's own refusal still guards the write.
  const unnamed = plan();
  await preflightFolderCardContexts(catalogClient({}).client, SITE_ID, unnamed);
  assert.deepEqual(unnamed.problems, []);

  const none = { planned: [folder("pages/news.pm.json", "")], problems: [] };
  const quiet = catalogClient({ formPlacementContextNames: [] });
  await preflightFolderCardContexts(quiet.client, SITE_ID, none);
  assert.equal(quiet.reads.length, 0);
});
