import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { pull } from "../src/verbs/pull.js";
import {
  internalPageBaselineFile,
  MANIFEST_FILE_NAME,
  MANIFEST_VERSION,
  workspaceContentHash,
} from "../src/workspace.js";

const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";
const REVISION = `v1:${"a".repeat(64)}`;
const OLD_REVISION = `v1:${"b".repeat(64)}`;
const OLD_HASH = `sha256:${"c".repeat(64)}`;
const BODY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Remote" }] }] };
const MARKDOWN = "# Local source\n";
const DOCUMENT = `${JSON.stringify(BODY, undefined, 2)}\n`;
const NOTICE = /revision recorded for \d+ pages that had none; bodies were not compared/u;

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

// The larger verb suite's helpers are private to its test module. Keep this
// fixture limited to pull's transport boundary and a real, isolated workspace.
async function fixture(
  context,
  specifications,
  { manifestVersion = MANIFEST_VERSION, failNavigation = false, authoringCapabilities } = {},
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "taproot-pull-revisions-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const root = await realpath(directory);
  const workspace = path.join(root, "site");
  const configHome = path.join(root, "config-home");
  await mkdir(path.join(workspace, "pages"), { recursive: true });
  await mkdir(configHome);
  await writeFile(
    path.join(root, "taproot-site.json"),
    JSON.stringify({ configVersion: 1, siteId: SITE_ID, workspaceDir: "site" }),
  );
  const pages = specifications.map((specification, index) => {
    const pageId = `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`;
    return {
      pageId,
      resourceId: pageId,
      path: `page-${index + 1}`,
      title: `Page ${index + 1}`,
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      hasDraft: false,
      source: MARKDOWN,
      revision: REVISION,
      body: BODY,
      ...specification,
    };
  });
  const entries = [];
  for (const page of pages) {
    if (page.newPage) continue;
    const file = `pages/${page.path}.${page.prosemirror ? "pm.json" : "md"}`;
    if (!page.missingSource) await writeFile(path.join(workspace, file), page.source);
    entries.push({
      pageId: page.pageId,
      resourceId: page.resourceId,
      path: page.path,
      file,
      sourceFormat: page.prosemirror ? "prosemirror" : "markdown",
      workspaceMode: "editable",
      ...(page.baseline === undefined ? {} : { baseline: page.baseline }),
    });
  }
  await writeFile(
    path.join(workspace, MANIFEST_FILE_NAME),
    JSON.stringify({ manifestVersion, siteId: SITE_ID, pages: entries }),
  );
  const progress = [];
  const calls = [];
  const invocation = {
    cwd: root,
    environment: { TAPROOT_SITE_KEY: "test_site_authoring_key", XDG_CONFIG_HOME: configHome },
    onProgress: (message) => progress.push(message),
    fetch: async (url, init = {}) => {
      const target = new URL(url);
      calls.push(target.pathname);
      assert.equal(init.method ?? "GET", "GET");
      if (target.pathname.includes("/pages/by_site/")) return jsonResponse({ pages });
      if (target.pathname.endsWith("/page-block-catalog")) return jsonResponse({}, 404);
      if (target.pathname.endsWith("/authoring-capabilities")) {
        const response = authoringCapabilities?.(pages);
        return response === undefined ? jsonResponse({}, 404) : jsonResponse(response);
      }
      if (target.pathname.endsWith("/redirects")) return jsonResponse({ code: 5 }, 404);
      // A Taproot that predates site authors (TR01196): pull writes no authors.json.
      if (target.pathname.endsWith("/authors")) return jsonResponse({ code: 5 }, 404);
      // The credential can read neither the settings groups nor the presentation
      // snapshot that carries them (TR00807); pull records no baseline.
      if (target.pathname.includes("/settings/")) return jsonResponse({ code: 7 }, 403);
      if (target.pathname.endsWith("/presentation")) return jsonResponse({ code: 7 }, 403);
      if (target.pathname.endsWith("/navigation")) {
        assert.equal(target.searchParams.get("environment"), "SITE_ENVIRONMENT_DRAFT");
        return failNavigation ? jsonResponse({ code: 7 }, 403) : jsonResponse({ navItems: [] });
      }
      const page = pages.find((entry) => target.pathname.endsWith(`/pages/${entry.pageId}`));
      assert.ok(page, `Unexpected request: ${target.pathname}`);
      assert.equal(
        target.searchParams.get("status"),
        page.hasDraft ? "PAGE_STATUS_DRAFT" : "PAGE_STATUS_PUBLISHED",
      );
      return jsonResponse({
        pageId: page.pageId,
        title: page.title,
        path: page.path,
        bodyRevision: page.revision,
        template: page.templateType === "TEMPLATE_TYPE_ARTICLE"
          ? { articleData: { body: page.body } }
          : { freeFormData: { body: page.body } },
        authoredTagSnapshot: page.tagSnapshot,
      });
    },
  };
  return {
    calls,
    invocation,
    pages,
    progress,
    workspace,
    read: async (file) => await readFile(path.join(workspace, file), "utf8"),
    write: async (file, text) => await writeFile(path.join(workspace, file), text),
    readManifest: async () => JSON.parse(await readFile(path.join(workspace, MANIFEST_FILE_NAME), "utf8")),
  };
}

test("pull reports only existing sources that adopt a first revision without comparing bodies", async (context) => {
  const site = await fixture(context, [
    {},
    { prosemirror: true, source: DOCUMENT, baseline: { sourceHash: workspaceContentHash(Buffer.from(DOCUMENT)) } },
    { baseline: { revision: REVISION } },
    { prosemirror: true, source: DOCUMENT },
    { prosemirror: true, source: JSON.stringify({ type: "doc", content: [] }) },
    { revision: undefined },
    { revision: "invalid" },
    { body: null },
    { newPage: true },
    { missingSource: true },
    { prosemirror: true, source: "{ malformed document" },
  ]);

  const first = await pull(site.invocation);

  assert.equal(first.pages.revisionsRecordedWithoutBodyComparison, 3);
  assert.deepEqual(site.progress.filter((message) => NOTICE.test(message)), [
    "revision recorded for 3 pages that had none; bodies were not compared",
  ]);
  const manifest = await site.readManifest();
  for (const index of [0, 1, 2, 3, 4, 8, 9, 10]) assert.equal(manifest.pages[index].baseline.revision, REVISION);
  for (const index of [5, 6, 7]) assert.equal(manifest.pages[index].baseline?.revision, undefined);
  assert.equal(await readFile(path.join(site.workspace, "pages/page-1.md"), "utf8"), MARKDOWN);
  assert.equal(await readFile(path.join(site.workspace, "pages/page-11.pm.json"), "utf8"), "{ malformed document");
  assert.deepEqual(
    JSON.parse(await readFile(path.join(site.workspace, "pages/page-5.pm.json"), "utf8")),
    { type: "doc", content: [] },
  );

  site.progress.length = 0;
  const second = await pull(site.invocation);
  assert.equal(second.pages.revisionsRecordedWithoutBodyComparison, 0);
  assert.deepEqual(site.progress.filter((message) => NOTICE.test(message)), []);
});

test("first revision adoption reports superseded hashes in old and current manifests", async (context) => {
  for (const manifestVersion of [4, 5, 6, MANIFEST_VERSION]) {
    await context.test(`manifest version ${manifestVersion}`, async (subtest) => {
      const site = await fixture(subtest, [{
        baseline: { remoteHash: OLD_HASH, sourceHash: workspaceContentHash(Buffer.from(MARKDOWN)) },
      }], { manifestVersion });

      const result = await pull(site.invocation);

      assert.equal(result.pages.revisionsRecordedWithoutBodyComparison, 1);
      assert.equal(site.progress.filter((message) => NOTICE.test(message)).length, 1);
      assert.equal((await site.readManifest()).pages[0].baseline.revision, REVISION);
    });
  }
});

test("a refused pull never announces planned revision adoptions", async (context) => {
  for (const failure of ["conflict", "navigation"]) {
    await context.test(failure, async (subtest) => {
      const specifications = failure === "conflict" ? [{}, { baseline: { revision: OLD_REVISION } }] : [{}];
      const site = await fixture(subtest, specifications, { failNavigation: failure === "navigation" });
      const before = await site.readManifest();

      await assert.rejects(pull(site.invocation), (error) => {
        if (failure === "conflict") assert.equal(error.code, "pages.pull_conflict");
        else assert.equal(error.httpStatus, 403);
        return true;
      });

      assert.deepEqual(site.progress.filter((message) => NOTICE.test(message)), []);
      assert.deepEqual(await site.readManifest(), before);
    });
  }
});

test("a plain pull keeps the forms baseline that forms pull recorded", async (context) => {
  const site = await fixture(context, [{}]);
  const manifestPath = path.join(site.workspace, MANIFEST_FILE_NAME);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const forms = {
    items: {
      contact: {
        id: "bbbb2222-cccc-4222-8222-dddd22222222",
        version: 3,
        settings: { name: "Contact", sink: "none", retention_days: 365 },
      },
    },
  };
  await writeFile(manifestPath, JSON.stringify({ ...manifest, forms }));

  await pull(site.invocation);

  assert.deepEqual((await site.readManifest()).forms, forms);
});

const TAG_REVISION = `v1:${"1".repeat(64)}`;
const NEW_TAG_REVISION = `v1:${"2".repeat(64)}`;
const ROLLOUT_PAUSED = { authoredTagWritesEnabled: false, authoredTagWritesPermitted: true };
const ARTICLE = { templateType: "TEMPLATE_TYPE_ARTICLE" };
const DRAFT_ARTICLE = { ...ARTICLE, hasDraft: true };
const REVISED_BODY = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Updated" }] }] };
const BIRDS = { id: "22221111-1111-4111-8111-111111111111", name: "Birding", slug: "birding" };
const TRAILS = { id: "33331111-1111-4111-8111-111111111111", name: "Trails", slug: "trails" };
const CAFE = { id: "44441111-1111-4111-8111-111111111111", name: "Café", slug: "cafe" };
const TAG_FILE = "pages/page-1.pm.json";

function tagFields(baseline) {
  const { authoredTagRevision, authoredTagSlugs } = baseline ?? {};
  return { authoredTagRevision, authoredTagSlugs };
}

function tagBaseline(revision, slugs) {
  return { authoredTagRevision: revision, authoredTagSlugs: slugs };
}

function tagSnapshot(entries, revision = TAG_REVISION) {
  return { revision, entries };
}

function articleMarkdown(tags, body = "Remote") {
  return `---\ntitle: Page 1\npath: page-1\ntemplate: article\n${tags === undefined ? "" : `tags: ${JSON.stringify(tags)}\n`}---\n\n${body}\n`;
}

function articleJson(tags, body = BODY) {
  return `${JSON.stringify({ template: "article", data: { body }, ...(tags === undefined ? {} : { tags }) }, undefined, 2)}\n`;
}

test("pull uses the selected version's snapshot after one capability read, even with tagged writes paused", async (context) => {
  const site = await fixture(context, [
    { ...DRAFT_ARTICLE, newPage: true, tagSnapshot: tagSnapshot([TRAILS]) },
    { ...ARTICLE, newPage: true, tagSnapshot: tagSnapshot(undefined) },
  ], {
    authoringCapabilities(pages) {
      pages[0].tagSnapshot = tagSnapshot([CAFE, { ...TRAILS, name: "Backcountry", slug: "backcountry" }], NEW_TAG_REVISION);
      return ROLLOUT_PAUSED;
    },
  });

  await pull(site.invocation);

  assert.deepEqual(JSON.parse(await site.read(TAG_FILE)).tags, ["Backcountry", "Café"]);
  assert.equal(Object.hasOwn(JSON.parse(await site.read("pages/page-2.pm.json")), "tags"), false);
  const manifest = await site.readManifest();
  assert.deepEqual(manifest.pages.map(({ baseline }) => tagFields(baseline)), [
    tagBaseline(NEW_TAG_REVISION, ["backcountry", "cafe"]),
    tagBaseline(TAG_REVISION, null),
  ]);
  const capabilityCalls = site.calls.filter((call) => call.endsWith("/authoring-capabilities"));
  assert.equal(capabilityCalls.length, 1);
  assert.ok(site.calls.indexOf(capabilityCalls[0]) < site.calls.findIndex((call) =>
    call.endsWith(`/pages/${site.pages[0].pageId}`)
  ));
});

test("pull leaves sources, internal baselines and manifest alone when a typed snapshot is missing or malformed", async (context) => {
  for (const malformedTracked of [true, false]) {
    await context.test(malformedTracked ? "tracked" : "untracked after a valid projection", async (subtest) => {
      const source = articleMarkdown(undefined);
      const site = await fixture(subtest, [
        { ...ARTICLE, source, tagSnapshot: malformedTracked ? undefined : tagSnapshot([TRAILS]) },
        { ...ARTICLE, newPage: true, tagSnapshot: tagSnapshot([TRAILS]) },
        { ...ARTICLE, newPage: true, tagSnapshot: tagSnapshot(null) },
      ], { authoringCapabilities: () => ROLLOUT_PAUSED });
      const manifest = await site.read(MANIFEST_FILE_NAME);

      await assert.rejects(pull(site.invocation), {
        code: "api.authored_tag_snapshot_contract",
        field: malformedTracked ? "authoredTagSnapshot" : "authoredTagSnapshot.entries",
      });

      assert.equal(await site.read(MANIFEST_FILE_NAME), manifest);
      assert.equal(await site.read("pages/page-1.md"), source);
      await assert.rejects(site.read(internalPageBaselineFile(site.pages[0].pageId)), { code: "ENOENT" });
      await assert.rejects(site.read("pages/page-2.pm.json"), { code: "ENOENT" });
      await assert.rejects(site.read("pages/page-3.pm.json"), { code: "ENOENT" });
      if (!malformedTracked) {
        assert.equal(site.calls.filter((call) => call.endsWith(`/pages/${site.pages[1].pageId}`)).length, 1);
      }
    });
  }
});

test("clean JSON refreshes its body while retaining local labels for a paused, older or unrepresentable server", async (context) => {
  for (const scenario of ["paused, same slugs", "absent route", "unrepresentable"]) {
    await context.test(scenario, async (subtest) => {
      let capabilities = ROLLOUT_PAUSED;
      const site = await fixture(subtest, [
        { ...ARTICLE, newPage: true, tagSnapshot: tagSnapshot([TRAILS, CAFE]) },
      ], { authoringCapabilities: () => capabilities });
      await pull(site.invocation);
      const preserve = scenario === "paused, same slugs" ? ["TRAILS", " Café  "] : ["Trails", " RÉSUMÉ  "];
      await site.write(TAG_FILE, articleJson(preserve));
      site.pages[0].body = REVISED_BODY;
      site.pages[0].revision = OLD_REVISION;
      if (scenario === "absent route") {
        capabilities = undefined;
        site.pages[0].tagSnapshot = undefined;
      } else if (scenario === "unrepresentable") {
        const name = "L".repeat(101);
        const longTag = { ...TRAILS, name, slug: name.toLowerCase() };
        site.pages[0].tagSnapshot = tagSnapshot([longTag], NEW_TAG_REVISION);
        site.pages.push({ ...site.pages[0], pageId: "55551111-1111-4111-8111-111111111111", path: "fresh" });
      }

      await pull(site.invocation);

      const actual = JSON.parse(await site.read(TAG_FILE));
      assert.deepEqual(actual.tags, preserve);
      assert.deepEqual(actual.data.body, REVISED_BODY);
      const manifest = await site.readManifest();
      assert.equal(manifest.pages[0].baseline.revision, OLD_REVISION);
      if (scenario === "unrepresentable") {
        assert.ok(site.progress.some((line) => line.includes("Omit tags") && line.includes("100 characters")));
        for (const { baseline } of manifest.pages) {
          assert.equal(Object.hasOwn(baseline, "authoredTagRevision"), false);
          assert.equal(Object.hasOwn(baseline, "authoredTagSlugs"), false);
        }
        assert.equal(Object.hasOwn(JSON.parse(await site.read("pages/fresh.pm.json")), "tags"), false);
      } else {
        assert.deepEqual(tagFields(manifest.pages[0].baseline), tagBaseline(TAG_REVISION, ["cafe", "trails"]));
      }
    });
  }
});

test("a tracked source keeps omitted tags as the live set becomes empty", async (context) => {
  for (const prosemirror of [false, true]) {
    await context.test(prosemirror ? "JSON" : "Markdown", async (subtest) => {
      const source = prosemirror ? articleJson(undefined) : articleMarkdown(undefined);
      const file = prosemirror ? TAG_FILE : "pages/page-1.md";
      const site = await fixture(subtest, [
        { ...ARTICLE, prosemirror, source, tagSnapshot: tagSnapshot([TRAILS]) },
      ], { authoringCapabilities: () => ROLLOUT_PAUSED });

      for (const revision of [TAG_REVISION, NEW_TAG_REVISION]) {
        await pull(site.invocation);
        assert.deepEqual(tagFields((await site.readManifest()).pages[0].baseline), tagBaseline(revision, null));
        assert.equal(await site.read(file), source);
        site.pages[0].tagSnapshot = tagSnapshot(undefined, NEW_TAG_REVISION);
      }
    });
  }
});

test("remote tag drift retains dirty JSON and Markdown, but refreshes an unchanged JSON body", async (context) => {
  for (const scenario of ["dirty JSON", "Markdown", "clean JSON"]) {
    await context.test(scenario, async (subtest) => {
      const markdown = scenario === "Markdown";
      const markdownSource = articleMarkdown(["Trails"]);
      const file = markdown ? "pages/page-1.md" : TAG_FILE;
      const site = await fixture(subtest, [{
        ...ARTICLE,
        newPage: !markdown,
        source: markdownSource,
        tagSnapshot: tagSnapshot([TRAILS]),
      }], { authoringCapabilities: () => ROLLOUT_PAUSED });
      await pull(site.invocation);
      const before = (await site.readManifest()).pages[0].baseline;
      const edited = markdown
        ? articleMarkdown(["TRAILS"], "Local Markdown body")
        : scenario === "dirty JSON" ? articleJson(["Trails"], REVISED_BODY) : articleJson(["TRAILS"]);
      await site.write(file, edited);
      site.pages[0].tagSnapshot = tagSnapshot([BIRDS], NEW_TAG_REVISION);

      await pull(site.invocation);

      const after = (await site.readManifest()).pages[0].baseline;
      if (scenario === "clean JSON") {
        assert.deepEqual(JSON.parse(await site.read(file)).tags, ["Birding"]);
        assert.deepEqual(tagFields(after), tagBaseline(NEW_TAG_REVISION, ["birding"]));
      } else {
        assert.equal(await site.read(file), edited);
        assert.equal(after.sourceHash, before.sourceHash);
        assert.equal(after.sourceBodyHash, before.sourceBodyHash);
        assert.deepEqual(tagFields(after), tagBaseline(TAG_REVISION, ["trails"]));
      }
    });
  }
});

test("paused pull preserves a pending list, then refuses drift until Markdown is aligned in the same file", async (context) => {
  const file = "pages/page-1.md";
  const site = await fixture(context, [{
    ...ARTICLE,
    source: articleMarkdown(["Trails"]),
    tagSnapshot: tagSnapshot([TRAILS]),
  }], { authoringCapabilities: () => ROLLOUT_PAUSED });
  await pull(site.invocation);
  const edited = articleMarkdown(["Café"]);
  await site.write(file, edited);

  await pull(site.invocation);
  assert.equal(await site.read(file), edited);
  assert.deepEqual(tagFields((await site.readManifest()).pages[0].baseline), tagBaseline(TAG_REVISION, ["trails"]));

  const manifest = await site.read(MANIFEST_FILE_NAME);
  site.pages[0].tagSnapshot = tagSnapshot([BIRDS], NEW_TAG_REVISION);
  await assert.rejects(pull(site.invocation), {
    code: "pages.tag_pull_conflict",
    field: file,
    alternatives: ["Birding"],
  });
  assert.equal(await site.read(file), edited);
  assert.equal(await site.read(MANIFEST_FILE_NAME), manifest);

  const aligned = articleMarkdown(["BIRDING"]);
  await site.write(file, aligned);
  await pull(site.invocation);
  assert.equal(await site.read(file), aligned);
  assert.deepEqual(
    tagFields((await site.readManifest()).pages[0].baseline),
    tagBaseline(NEW_TAG_REVISION, ["birding"]),
  );
});

test("a clean JSON body cannot overwrite an authored list with no tag baseline", async (context) => {
  const source = articleJson(["Café"]);
  const site = await fixture(context, [{
    ...ARTICLE,
    prosemirror: true,
    source,
    baseline: { sourceHash: workspaceContentHash(Buffer.from(source)) },
    tagSnapshot: tagSnapshot([TRAILS]),
  }], { authoringCapabilities: () => ROLLOUT_PAUSED });

  await assert.rejects(pull(site.invocation), { code: "pages.tag_pull_conflict", field: TAG_FILE });
  assert.equal(await site.read(TAG_FILE), source);
  assert.equal((await site.readManifest()).pages[0].baseline.authoredTagRevision, undefined);
});
