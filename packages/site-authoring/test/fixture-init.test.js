import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { CHROME_REPORT_NAME_RULE } from "../src/chrome-input.js";
import { runCli } from "../src/cli.js";
import { shippedFixtureDirectory } from "../src/fixture-contract.js";
import { appearanceManifestEntry, footerManifestEntry } from "../src/footer-workspace.js";
import { validateFixture } from "../src/verbs/validate.js";

async function sourceWorkspace(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "fixture-init-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  await cp(shippedFixtureDirectory(), source, { recursive: true });
  const manifest = JSON.parse(await readFile(path.join(source, "manifest.fixture.json"), "utf8"));
  delete manifest.fixture;
  manifest.deployments = {
    staging: { id: "11111111-1111-4111-8111-111111111111", url: "https://live.test/?secret=token" },
  };
  for (const entry of manifest.settings) {
    const file = path.join(source, entry.file);
    const doc = JSON.parse(await readFile(file, "utf8"));
    doc.entityId = manifest.siteId;
    doc.credential = "never-copy-this-token";
    doc.settings.credential = "never-copy-this-token";
    entry.entityId = manifest.siteId;
    await writeFile(file, JSON.stringify(doc));
  }
  await writeFile(path.join(source, ".taproot-site-manifest.json"), JSON.stringify(manifest));
  await writeFile(
    path.join(source, "taproot-site.json"),
    JSON.stringify({ configVersion: 1, siteId: manifest.siteId, workspaceDir: "." }),
  );
  await writeFile(path.join(source, "credentials.json"), "never-copy-this-token");
  // Live delivery URLs and a signature in the media record the home page's
  // image resolves through: none of it may reach the export.
  const media = path.join(source, ".taproot-site-media.json");
  await writeFile(
    media,
    (await readFile(media, "utf8"))
      .replaceAll("https://static.example.test", "https://delivery.live.invalid")
      .replaceAll("riverbend-studio-1280.webp", "riverbend-studio-1280.webp?signature=never-copy-this-token#private"),
  );
  return { root, source, manifest };
}

async function invoke(cwd, args) {
  let stdout = "";
  let stderr = "";
  const exit = await runCli({
    cwd,
    arguments_: args,
    environment: {},
    stdout: {
      write: (value) => {
        stdout += value;
      },
    },
    stderr: {
      write: (value) => {
        stderr += value;
      },
    },
    fetch: () => assert.fail("fixture initialization must remain offline"),
  });
  return { exit, result: JSON.parse(stdout), stderr };
}

test("validate reports reading width, covered page types and incomplete pulled inventory offline", async t => {
  const { source, manifest } = await sourceWorkspace(t);
  const documents = {};
  for (const entry of manifest.settings) {
    const file = path.join(source, entry.file);
    const document = JSON.parse(await readFile(file, "utf8"));
    delete document.credential;
    delete document.settings.credential;
    if (entry.file === "settings/taproot-styles.json") document.settings.readingWidth = "47.5";
    documents[entry.settingsType] = document.settings;
    await writeFile(file, JSON.stringify(document));
  }
  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const fixture = await invoke(source, ["validate", initialized.result.initialized.directory]);
  assert.equal(fixture.exit, 0, fixture.stderr);
  const complete = fixture.result.validated.readingLayout;
  assert.equal(complete.widthRem, 47.5);
  assert.equal(complete.inventoryComplete, true);
  assert.ok(complete.readingTemplates.includes("free-form pages"));
  assert.ok(complete.readingTemplates.some(label => label.includes("folder listings")));
  assert.ok(complete.usualWellTemplates.includes("recipes"));
  assert.match(fixture.stderr, /Reading width 47.5rem applies/u);

  manifest.footer = footerManifestEntry(documents.SETTING_TYPE_SITE_PUBLISHING_PREFERENCES.footerSettings);
  manifest.appearance = appearanceManifestEntry(documents);
  await rm(path.join(source, "manifest.fixture.json"));
  for (const inventory of [{ pagesTruncated: true }, { settingsOnly: true, pagesTruncated: true, pages: [] }]) {
    await writeFile(path.join(source, ".taproot-site-manifest.json"), JSON.stringify({ ...manifest, ...inventory }));
    const pulled = await invoke(source, ["validate", source]);
    assert.equal(pulled.exit, 0, pulled.stderr);
    assert.deepEqual(pulled.result.validated.readingLayout, { ...complete, inventoryComplete: false });
    assert.match(pulled.stderr, /Page inventory is incomplete/u);
  }
});

test("init exports a self-contained version-7 fixture, remaps identities and origins, and preserves its source", async (t) => {
  const { source, manifest } = await sourceWorkspace(t);
  const headerFile = path.join(source, "settings", "site-header.json");
  const header = JSON.parse(await readFile(headerFile, "utf8"));
  Object.assign(header.settings, { lightBrandColor: "#0000", brandText: "Taproot", showBrandText: true });
  await writeFile(headerFile, JSON.stringify(header));
  const before = await readFile(path.join(source, ".taproot-site-manifest.json"), "utf8");
  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  assert.doesNotMatch(initialized.stderr, /never-copy-this-token/u);
  const output = initialized.result.initialized.directory;
  const result = await invoke(source, ["validate", output]);
  assert.equal(result.exit, 0, result.stderr);
  assert.equal(result.result.validated.pages.total, 6);
  assert.ok(!initialized.result.siteChecks.ranOffline.includes(CHROME_REPORT_NAME_RULE));
  assert.ok(!initialized.result.siteChecks.skipped?.includes(CHROME_REPORT_NAME_RULE));
  assert.ok(initialized.result.warnings.items.every((warning) => !warning.startsWith("chrome:")));
  assert.ok(result.result.warnings.items.some((warning) => warning.startsWith("chrome:")));
  assert.equal(result.result.siteChecks.ranOffline.filter((id) => id === CHROME_REPORT_NAME_RULE).length, 1);
  assert.equal(result.result.siteChecks.skipped.filter((id) => id === CHROME_REPORT_NAME_RULE).length, 1);
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  assert.equal(fixture.manifestVersion, 8);
  assert.ok(fixture.appearance && fixture.footer);
  assert.notEqual(fixture.siteId, manifest.siteId);
  assert.ok(fixture.fixture.deliveryOrigins.every((origin) => new URL(origin).hostname.endsWith(".example.test")));
  const names = await readdir(output, { recursive: true });
  assert.ok(
    !names.some((name) => name.includes("credentials") || name.includes(".taproot") || name === "taproot-site.json"),
  );
  for (const name of names.filter((name) => name.endsWith(".json"))) {
    const contents = await readFile(path.join(output, name), "utf8");
    assert.ok(!contents.includes(manifest.siteId));
    assert.ok(
      !contents.includes("delivery.live.invalid") && !contents.includes("a0000000-")
        && !contents.includes("never-copy-this-token") && !contents.includes("?secret="),
    );
  }
  assert.equal(await readFile(path.join(source, ".taproot-site-manifest.json"), "utf8"), before);
});

test("init exports a pulled raster library entry as its image id and validates offline (TR01479)", async (t) => {
  const { source } = await sourceWorkspace(t);
  // Pull writes `{ file }` when the local file is the uploaded one.
  const bytes = Buffer.from("raster-bytes-of-the-uploaded-file");
  const imageId = "a0000000-0000-4000-8000-0000000000b9";
  await mkdir(path.join(source, "artwork"));
  await writeFile(path.join(source, "artwork", "paper.png"), bytes);
  const mediaFile = path.join(source, ".taproot-site-media.json");
  const media = JSON.parse(await readFile(mediaFile, "utf8"));
  media.media["artwork/paper.png"] = {
    imageId,
    contentType: "image/png",
    contentHash: createHash("sha256").update(bytes).digest("hex"),
  };
  await writeFile(mediaFile, JSON.stringify(media));
  const stylesFile = path.join(source, "settings", "taproot-styles.json");
  const styles = JSON.parse(await readFile(stylesFile, "utf8"));
  styles.settings.artworkLibrary = { paper: { file: "artwork/paper.png" } };
  await writeFile(stylesFile, JSON.stringify(styles));

  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  const exported = JSON.parse(await readFile(path.join(output, "settings", "taproot-styles.json"), "utf8"));
  const entry = exported.settings.artworkLibrary.paper;
  assert.deepEqual(Object.keys(entry), ["imageId"]);
  assert.notEqual(entry.imageId, imageId);
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  assert.ok(fixture.fixture.imageIds.includes(entry.imageId));
  assert.equal((await invoke(source, ["validate", output])).exit, 0);
});

test("init collects the raster id of a serialized artwork library (TR01479)", async (t) => {
  const { source } = await sourceWorkspace(t);
  const imageId = "a0000000-0000-4000-8000-0000000000b8";
  const stylesFile = path.join(source, "settings", "taproot-styles.json");
  const styles = JSON.parse(await readFile(stylesFile, "utf8"));
  styles.settings.artworkLibrary = JSON.stringify({ paper: { imageId } });
  await writeFile(stylesFile, JSON.stringify(styles));
  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  const exported = JSON.parse(await readFile(path.join(output, "settings", "taproot-styles.json"), "utf8"));
  const mapped = exported.settings.artworkLibrary.paper.imageId;
  assert.notEqual(mapped, imageId);
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  assert.ok(fixture.fixture.imageIds.includes(mapped));
  assert.equal((await invoke(source, ["validate", output])).exit, 0);
});

test("init redacts unparseable URL-shaped prose without aborting the export", async (t) => {
  const { source } = await sourceWorkspace(t);
  const page = path.join(source, "pages/index.md");
  const before = await readFile(page, "utf8");
  const authored = `${before}\n\nExamples: https://example.com:port/ and https://[\n`;
  await writeFile(page, authored);
  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  const contents = await Promise.all(
    (await readdir(path.join(output, "pages"))).map((name) => readFile(path.join(output, "pages", name), "utf8")),
  );
  assert.ok(
    contents.some((content) =>
      content.includes("Examples: https://origin.example.test/ and https://origin.example.test/")
    ),
  );
  assert.equal((await invoke(source, ["validate", output])).exit, 0);
  assert.equal(await readFile(page, "utf8"), authored);
});

test("init refuses existing destinations and linked source files without overwriting or leaving a partial fixture", async (t) => {
  const { root, source } = await sourceWorkspace(t);
  await mkdir(path.join(root, "existing"));
  await writeFile(path.join(root, "existing", "sentinel"), "keep");
  const nested = await invoke(source, ["validate", "--init", "fixture"]);
  assert.equal(nested.result.error.code, "fixture.init_invalid");
  const collision = await invoke(source, ["validate", "--init", "../existing"]);
  assert.equal(collision.result.error.code, "fixture.init_invalid");
  assert.equal(await readFile(path.join(root, "existing", "sentinel"), "utf8"), "keep");
  const page = path.join(source, "pages", "index.md");
  await rm(page);
  await symlink(path.join(source, "pages", "visit.md"), page);
  const linked = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(linked.exit, 1);
  assert.ok(!(await readdir(root)).includes("output"));
});

test("init keeps a generated page navigation points at, so a real workspace validates offline (TR01198)", async (t) => {
  const { source } = await sourceWorkspace(t);
  const manifestFile = path.join(source, ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const section = {
    pageId: "a0000000-0000-4000-8000-0000000000f1",
    resourceId: "a0000000-0000-4000-8000-0000000000f2",
    path: "hike",
    title: "Hike",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_GENERATED",
    hasDraft: false,
    isGenerated: true,
    workspaceMode: "metadata-only",
  };
  // A generated page nothing links to stays out of the fixture.
  const unlinked = { ...section, pageId: "a0000000-0000-4000-8000-0000000000f3", resourceId: "a0000000-0000-4000-8000-0000000000f4", path: "code" };
  manifest.pages.push(section, unlinked);
  manifest.navigation.items += 1;
  await writeFile(manifestFile, JSON.stringify(manifest));
  const nav = path.join(source, "nav.json");
  const doc = JSON.parse(await readFile(nav, "utf8"));
  doc.navItems.push({
    id: "a0000000-0000-4000-8000-0000000000f5",
    kind: "NAV_ITEM_KIND_PAGE",
    title: "Hike",
    resourceId: section.resourceId,
    children: [],
  });
  await writeFile(nav, JSON.stringify(doc));

  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  assert.equal(initialized.result.initialized.linkedPages, 1);
  const output = initialized.result.initialized.directory;
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  const linked = fixture.pages.filter((entry) => entry.workspaceMode === "metadata-only");
  assert.equal(linked.length, 1);
  assert.equal(linked[0].path, "hike");
  assert.equal(Object.hasOwn(linked[0], "file"), false);
  const exported = JSON.parse(await readFile(path.join(output, "nav.json"), "utf8"));
  assert.equal(exported.navItems.at(-1).resourceId, linked[0].resourceId);
  const result = await invoke(source, ["validate", output]);
  assert.equal(result.exit, 0, result.stderr);
});

test("init remaps tag and recipe metadata destinations to linked fixture pages", async (t) => {
  const { source, manifest } = await sourceWorkspace(t);
  const destinations = ["tagDestinations", "recipeMetadataDestinations"].map((setting, index) => {
    const page = {
      pageId: "a0000000-0000-4000-8000-0000000000b" + index,
      resourceId: "a0000000-0000-4000-8000-0000000000c" + index,
      path: index === 0 ? "soups" : "soup-methods",
      title: "Soups",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_GENERATED",
      hasDraft: false,
      isGenerated: true,
      workspaceMode: "metadata-only",
    };
    manifest.pages.push(page);
    return { setting, page };
  });
  const removedId = "a0000000-0000-4000-8000-0000000000cc";
  manifest.presentation = { revision: "a".repeat(64) };
  for (const { setting } of destinations) manifest.presentation[setting] = { retired: removedId };
  await writeFile(path.join(source, ".taproot-site-manifest.json"), JSON.stringify(manifest));
  const publishingFile = path.join("settings", "site-publishing-preferences.json");
  const doc = JSON.parse(await readFile(path.join(source, publishingFile), "utf8"));
  for (const { setting, page } of destinations) doc.settings[setting] = { soup: page.resourceId, Retired: removedId };
  await writeFile(path.join(source, publishingFile), JSON.stringify(doc));

  const initialized = await invoke(source, ["validate", "--init", "../output"]);

  assert.equal(initialized.exit, 0, initialized.stderr);
  assert.equal(initialized.result.initialized.linkedPages, 2);
  assert.match(initialized.stderr, /Fixture export omitted 2 saved badge destination/u);
  const output = initialized.result.initialized.directory;
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  const exported = JSON.parse(await readFile(path.join(output, publishingFile), "utf8"));
  for (const { setting, page } of destinations) {
    const target = fixture.pages.find((entry) => entry.path === page.path);
    assert.ok(target);
    assert.equal(target.workspaceMode, "metadata-only");
    assert.notEqual(target.resourceId, page.resourceId);
    assert.deepEqual(exported.settings[setting], { soup: target.resourceId });
  }
  const result = await invoke(source, ["validate", output]);
  assert.equal(result.exit, 0, result.stderr);
});

test("init exports a pulled generated page as an editable source that validates offline (TR01195)", async (t) => {
  const { source } = await sourceWorkspace(t);
  const manifestFile = path.join(source, ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const identity = { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX" };
  manifest.pages.push({
    pageId: "a0000000-0000-4000-8000-0000000000e1",
    resourceId: "a0000000-0000-4000-8000-0000000000e2",
    path: "trails",
    title: "Trails",
    description: "Pages in Trails.",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_GENERATED",
    hasDraft: false,
    isGenerated: true,
    file: "pages/trails.pm.json",
    sourceFormat: "prosemirror",
    workspaceMode: "editable",
    generated: identity,
  });
  await writeFile(manifestFile, JSON.stringify(manifest));
  await mkdir(path.join(source, "pages"), { recursive: true });
  await writeFile(
    path.join(source, "pages", "trails.pm.json"),
    JSON.stringify({
      template: "generated",
      data: { ...identity, customTitle: "", breadcrumbTitle: "", customDescription: "Field notes." },
    }),
  );

  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  const exported = fixture.pages.find((entry) => entry.templateType === "TEMPLATE_TYPE_GENERATED");
  assert.equal(exported.workspaceMode, "editable");
  assert.equal(exported.isGenerated, true);
  const document_ = JSON.parse(await readFile(path.join(output, exported.file), "utf8"));
  assert.equal(document_.template, "generated");
  assert.equal(document_.data.customDescription, "Field notes.");
  // The identity record travels with the page, so the exported workspace can still check it.
  assert.equal(exported.generated.kind, "GENERATED_PAGE_KIND_FOLDER_INDEX");
  const result = await invoke(source, ["validate", output]);
  assert.equal(result.exit, 0, result.stderr);
});

test("init removes its incomplete destination when exported content fails fixture validation", async (t) => {
  const { root, source } = await sourceWorkspace(t);
  const nav = path.join(source, "nav.json");
  const doc = JSON.parse(await readFile(nav, "utf8"));
  doc.navItems[0].pageResourceId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await writeFile(nav, JSON.stringify(doc));
  await assert.rejects(validateFixture({ cwd: source, fixturePath: "../output", init: true }));
  assert.ok(!(await readdir(root)).includes("output"));
});

test("init reports all missing settings through JSON and the human channel before creating output", async (t) => {
  const { root, source } = await sourceWorkspace(t);
  const styleFile = path.join(source, "settings/taproot-styles.json");
  const style = JSON.parse(await readFile(styleFile, "utf8"));
  delete style.settings.lightTheme.fontMenu;
  delete style.settings.darkTheme.fontMenu;
  await writeFile(styleFile, JSON.stringify(style));
  const headerFile = path.join(source, "settings/site-header.json");
  const header = JSON.parse(await readFile(headerFile, "utf8"));
  delete header.settings.headerWidth;
  await writeFile(headerFile, JSON.stringify(header));
  const result = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(result.exit, 1);
  assert.equal(result.result.error.code, "theme.settings_missing");
  assert.deepEqual(result.result.error.details.map((item) => item.field), [
    "lightTheme.fontMenu",
    "darkTheme.fontMenu",
    "site-header.headerWidth",
  ]);
  for (const detail of result.result.error.details) assert.ok(result.stderr.includes(`${detail.field}: is required and absent`));
  assert.ok(!(await readdir(root)).includes("output"));
});

test("init discovers an explicit source configuration without reading credentials", async (t) => {
  const { root, manifest } = await sourceWorkspace(t);
  await writeFile(
    path.join(root, "selected.json"),
    JSON.stringify({ configVersion: 1, siteId: manifest.siteId, workspaceDir: "source" }),
  );
  const result = await invoke(root, ["--config", "selected.json", "validate", "--init", "output"]);
  assert.equal(result.exit, 0, result.stderr);
  assert.equal(result.result.initialized.pages, 6);
});

test("init carries recorded forms through the sanitizer and binds them in the fixture manifest", async (t) => {
  const { source } = await sourceWorkspace(t);
  const formId = "bbbb2222-cccc-4222-8222-dddd22222222";
  const form = {
    key: "contact",
    name: "Contact",
    sink: "none",
    retention_days: 365,
    definition: {
      fields: [
        { id: "email", type: "email", label: "Email", required: true },
        { id: "agree", type: "consent", label: "I agree. Terms at https://live.invalid/terms?token=never-copy-this-token" },
      ],
      contact_field: "email",
    },
  };
  await mkdir(path.join(source, "forms"));
  await writeFile(path.join(source, "forms", "contact.json"), `${JSON.stringify(form)}\n`);
  const manifestPath = path.join(source, ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.forms = { items: { contact: { id: formId, version: 4 } } };
  await writeFile(manifestPath, JSON.stringify(manifest));

  const initialized = await invoke(source, ["validate", "--init", "../output"]);
  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  assert.deepEqual(initialized.result.validated.forms, { count: 1 });
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  assert.match(fixture.forms.items.contact.id, /^f0000000-0000-4000-8000-/u);
  assert.equal(fixture.forms.items.contact.version, 4);
  const copied = await readFile(path.join(output, "forms", "contact.json"), "utf8");
  assert.ok(!copied.includes("live.invalid") && !copied.includes("never-copy-this-token"));
});

test("init declares the videos its pages place as fixture videos under fixture identities", async (t) => {
  const { source } = await sourceWorkspace(t);
  const page = path.join(source, "pages/index.md");
  const realVideoId = "7c5e2b1a-9d3f-4a68-b0c4-1e2f3a4b5c6d";
  await writeFile(
    page,
    `${await readFile(page, "utf8")}\n\n\`\`\`component:video\n${JSON.stringify({ videoId: realVideoId })}\n\`\`\`\n`,
  );

  const initialized = await invoke(source, ["validate", "--init", "../output"]);

  assert.equal(initialized.exit, 0, initialized.stderr);
  const output = initialized.result.initialized.directory;
  const fixture = JSON.parse(await readFile(path.join(output, "manifest.fixture.json"), "utf8"));
  assert.equal(fixture.fixture.videoIds.length, 1);
  assert.match(fixture.fixture.videoIds[0], /^f0000000-0000-4000-8000-[0-9a-f]{12}$/u);
  const names = await readdir(output, { recursive: true });
  for (const name of names.filter((name) => name.endsWith(".json") || name.endsWith(".md"))) {
    assert.ok(!(await readFile(path.join(output, name), "utf8")).includes(realVideoId));
  }
  const validated = await invoke(source, ["validate", output]);
  assert.equal(validated.exit, 0, validated.stderr);
  assert.equal(validated.result.fixture.videoIds, 1);
});

test("init leaves the video list out for a workspace that places no video", async (t) => {
  const { source } = await sourceWorkspace(t);

  const initialized = await invoke(source, ["validate", "--init", "../output"]);

  const fixture = JSON.parse(
    await readFile(path.join(initialized.result.initialized.directory, "manifest.fixture.json"), "utf8"),
  );
  assert.equal(Object.hasOwn(fixture.fixture, "videoIds"), false);
});
