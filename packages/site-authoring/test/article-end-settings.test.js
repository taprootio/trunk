import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { getDeploySelection, saveSitePresentation } from "../src/api.js";
import {
  ARTICLE_END_FILE,
  articleEndChanges,
  articleEndImageIds,
  readArticleEndPresentation,
  readArticleEndWorkspace,
  reportArticleEndChanges,
  requireSavedArticleEndBands,
  resolveArticleEndWorkspace,
} from "../src/article-end-settings.js";
import { getSettingsReference } from "../src/setting-reference.js";

const TAG = { id: "0b5c6f7e-0000-4000-8000-000000000001", name: "Tea garden", slug: "tea-garden" };
const SITE_ID = "0b5c6f7e-0000-4000-8000-000000000002";
const definitions = [{ key: "read", name: "Read more", cta: { data: {} } }, { key: "events", name: "See events", cta: { data: {} } }];

test("article-end pull and workspace validation keep the exact tag ID and warn when rule order shadows a tag", async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-article-end-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const file = join(workspace, ARTICLE_END_FILE);
  await mkdir(join(workspace, "settings"));
  assert.equal(await readArticleEndWorkspace(workspace), undefined);
  const current = readArticleEndPresentation({
    articleEnd: { defaultCtaKey: "read", rules: [{ template: "article", ctaKey: "events", tagId: TAG.id, tagSlug: TAG.slug }] },
    tagDestinationCatalog: { authoredTags: [TAG] },
  });
  assert.deepEqual(current.document.rules, [{ template: "article", ctaKey: "events", tag: TAG.slug, tagId: TAG.id }]);
  const save = (value) => writeFile(file, JSON.stringify(value));
  const notices = [];
  const onProgress = (message) => notices.push(message);
  await save({ ...current.document, rules: [{ template: "article", ctaKey: "read" }, { ...current.document.rules[0], tagId: undefined }] });
  const source = await readArticleEndWorkspace(workspace);
  const resolved = resolveArticleEndWorkspace(source, { definitions, tags: current.tags, onProgress });
  assert.deepEqual(resolved.rules[1], { template: "article", ctaKey: "events", tagSlug: TAG.slug, tagId: TAG.id });
  assert.match(notices.join("\n"), /rule 2 is shadowed/u);
  const previous = resolveArticleEndWorkspace(current.document);
  const diff = articleEndChanges(previous, resolved, definitions, definitions, current.tags);
  assert.deepEqual(diff.proposed.rules, [
    { template: "Article", cta: "Read more", tag: "Any tag" },
    { template: "Article", cta: "See events", tag: "Tea garden" },
  ]);
  assert.throws(() => resolveArticleEndWorkspace(source, { definitions, tags: [{ ...TAG, slug: "renamed" }] }),
    (error) => error.code === "theme.article_end_invalid" && error.field.endsWith("/rules/1/tag"));
  assert.throws(() => resolveArticleEndWorkspace(source, { definitions: definitions.slice(0, 1) }),
    (error) => error.code === "theme.article_end_invalid" && error.field.endsWith("/rules/1/ctaKey"));
  await save({ rules: [source.rules[0], source.rules[0]] });
  await assert.rejects(() => readArticleEndWorkspace(workspace), /one rule for each template and tag combination/u);
});

test("the example in help settings is a file the CLI accepts beside the reusable blocks example", async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-article-end-help-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const { articleEnd: { file, document }, reusableBlocks } = getSettingsReference();
  await writeFile(join(workspace, file), JSON.stringify(document));
  const authored = await readArticleEndWorkspace(workspace);
  assert.deepEqual(authored, document);
  resolveArticleEndWorkspace(authored, { definitions: reusableBlocks.document.blocks });
});

test("article-end bands round-trip without inheriting the default or adding missing fields", async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-article-end-band-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const imageId = "0b5c6f7e-0000-4000-8000-000000000004";
  const defaultBand = {
    context: "feature",
    borderBlockStartWidth: 0,
    decoration: { imageId, repeat: "repeat-x", sizeMode: "natural", opacity: 0 },
  };
  const articleEnd = {
    defaultCtaKey: "read",
    defaultBand,
    rules: [{ template: "article", ctaKey: "read" }, { template: "recipe", ctaKey: "read", band: {} }],
  };
  const fromSite = readArticleEndPresentation({ articleEnd });
  assert.deepEqual(articleEndImageIds(fromSite.document), [imageId]);
  assert.deepEqual(fromSite.document.defaultBand.decoration.image, { imageId });
  assert.equal(Object.hasOwn(fromSite.document.rules[0], "band"), false);
  const authored = structuredClone(fromSite.document);
  authored.defaultBand.decoration.image = "./media/graph-paper.png";
  const write = (document) => writeFile(join(workspace, ARTICLE_END_FILE), JSON.stringify(document));
  await write(authored);
  const evidence = {
    knownImageIds: new Set([imageId]),
    mediaManifest: { media: { "media/graph-paper.png": { imageId } } },
    style: { lightTheme: { contexts: { feature: {} } }, darkTheme: { contexts: { feature: {} } } },
  };
  const local = await readArticleEndWorkspace(workspace, undefined, evidence);
  const submitted = resolveArticleEndWorkspace(local, { definitions });
  assert.deepEqual(submitted, articleEnd);
  requireSavedArticleEndBands(submitted, fromSite.document);
  assert.throws(() => requireSavedArticleEndBands(submitted, { ...fromSite.document, defaultBand: undefined }),
    (error) => error.code === "api.article_end_contract");

  const edit = { ...submitted, defaultBand: { ...submitted.defaultBand, decoration: { ...defaultBand.decoration, opacity: 0.25 } } };
  const notices = [];
  const change = articleEndChanges(submitted, edit, definitions, definitions, []);
  const report = reportArticleEndChanges({}, change, (line) => notices.push(line));
  assert.equal(report.articleEndChanges.proposed.defaultBandChanged, true);
  assert.equal(report.articleEndChanges.proposed.defaultBand, report.articleEndChanges.current.defaultBand);
  assert.match(notices.join("\n"), /default section band changes.*decorative artwork/u);
  assert.equal(Object.hasOwn(report.articleEndChanges.proposed.rules[0], "band"), false);
  assert.match(report.articleEndChanges.proposed.rules[1].band, /full-width section band/iu);

  const invalid = async (document, options, field) => {
    await write(document);
    await assert.rejects(() => readArticleEndWorkspace(workspace, undefined, options),
      (error) => error.code === "theme.article_end_invalid" && error.field === `${ARTICLE_END_FILE}:${field}`);
  };
  await invalid({ defaultBand: {} }, evidence, "/defaultCtaKey");
  await invalid(authored, { ...evidence, knownImageIds: new Set() }, "/defaultBand/decoration/image");
  await invalid(authored, { ...evidence, style: { ...evidence.style, darkTheme: {} } }, "/defaultBand/context");
  for (const [patch, field] of [
    [{ sizeMode: "natural", repeat: undefined }, "sizeMode"],
    [{ inlineSizePercent: 40 }, "inlineSizePercent"],
  ]) {
    await invalid({ ...authored, defaultBand: {
      ...authored.defaultBand, decoration: { ...authored.defaultBand.decoration, ...patch },
    } }, evidence, `/defaultBand/decoration/${field}`);
  }
  await invalid({ ...authored, defaultBand: { ...authored.defaultBand, decoration: { image: { imageId, src: "https://example.test/map" } } } },
    evidence, "/defaultBand/decoration/image");
});

test("explicit Off uses the structured save while omission keeps the ordinary route", async () => {
  const posted = [];
  const client = { replaceablePost: async (path, { body }) => {
    posted.push([path, body]);
    return { applied: true, presentation: { siteId: SITE_ID, revision: "a".repeat(64) } };
  } };
  await saveSitePresentation(client, SITE_ID, { articleEnd: { rules: [] } });
  await saveSitePresentation(client, SITE_ID, {});
  assert.deepEqual(posted, [
    ["v1/sites/" + SITE_ID + "/structured-presentation", { siteId: SITE_ID, articleEnd: { rules: [] } }],
    ["v1/sites/" + SITE_ID + "/presentation", { siteId: SITE_ID }],
  ]);
});

test("a missing tag and a new tag at its fallback slug keep their distinct rule IDs", () => {
  const currentTag = { ...TAG, id: "0b5c6f7e-0000-4000-8000-000000000003" };
  const response = readArticleEndPresentation({
    articleEnd: { rules: [TAG, currentTag].map(({ id, slug }) => ({
      template: "article", ctaKey: "read", tagId: id, tagSlug: slug,
    })) },
    tagDestinationCatalog: { authoredTags: [currentTag] },
  });
  assert.deepEqual(response.document.rules.map(rule => rule.tagId), [TAG.id, currentTag.id]);
  const current = { rules: response.document.rules.slice(1) };
  assert.equal(resolveArticleEndWorkspace(current, { definitions, tags: response.tags }).rules[0].tagId, currentTag.id);
});

test("the candidate selector keeps a publishing-preferences group that contains only article-end labels", async () => {
  const client = { request: async () => ({ settingsChanges: [{
    settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
    articleEndChange: { draft: { defaultCtaName: "Read more" }, production: {} },
  }] }) };
  const result = await getDeploySelection(client, SITE_ID);
  assert.deepEqual(result.selectedSettingsTypes, ["SETTING_TYPE_SITE_PUBLISHING_PREFERENCES"]);
});


test("article end selects a form or a section and refuses an extra band around a section", () => {
  const blocks = [
    ...definitions,
    { key: "signup", name: "Signup form", form: { formId: SITE_ID } },
    { key: "offer", name: "Offer section", section: { data: { type: "section" } } },
  ];
  const data = {
    defaultCtaKey: "signup",
    defaultBand: { borderBlockStartWidth: 6 },
    rules: [{ template: "article", ctaKey: "offer" }],
  };
  assert.deepEqual(resolveArticleEndWorkspace(data, { definitions: blocks }), data);
  assert.throws(() => resolveArticleEndWorkspace({ ...data, defaultCtaKey: "offer" }, { definitions: blocks }),
    error => error.code === "theme.article_end_invalid" && error.field.endsWith("/defaultBand"));
  assert.throws(() => resolveArticleEndWorkspace({
    ...data, rules: [{ ...data.rules[0], band: {} }],
  }, { definitions: blocks }), error => error.code === "theme.article_end_invalid" && error.field.endsWith("/rules/0/band"));
});
